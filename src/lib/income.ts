import "server-only";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, charges, dayCloses, payments } from "@/db/schema";
import { VILLA } from "./availability";
import { addDays, nightsBetween, type Day } from "./dates";
import { counted, hotelTypes, incomeOf, readOpenDays, toEarn, type Report } from "./day-close";
import type { HotelSettings } from "./hotel-settings";
import { taxesInside } from "./taxes";

/** The income of a day, or of a few days that were closed together. */
export type IncomeRow = Pick<Report, "start" | "end" | "roomCents" | "extras" | "taxes"> & {
  /** With its cleaning and service fee. Airbnb's bookings are not in our books. */
  villaCents: number;
};

type Stay = {
  status: string;
  startsOn: Day;
  endsOn: Day;
  /** The day a cancelled stay counts for. */
  over: Day;
  target: number;
  counted: number;
};

/**
 * Spreads what is still to be earned of a stay over its nights, like the reports do: `from` is the
 * first day that is not closed, and takes in what earlier days have missed.
 */
function spread(s: Stay, from: Day, add: (day: Day, cents: number) => void) {
  const later = (day: Day) => (day > from ? day : from);
  if (s.status === "cancelled") return add(later(s.over), s.target - s.counted);
  const all = nightsBetween(s.startsOn, s.endsOn);
  let before = s.counted;
  for (let day = later(s.startsOn); ; day = addDays(day, 1)) {
    const slept = Math.min(nightsBetween(s.startsOn, day) + 1, all);
    const earned = Math.round((s.target * slept) / all);
    add(day, earned - before);
    before = earned;
    if (slept === all) return;
  }
}

/**
 * All income between two days, up to today. Closed days come from their stored reports, so the
 * hotel's part is the same as on the Reports page. Days that were closed together stay one row,
 * and belong to the range that has their last day.
 */
export async function readIncome(
  db: Db,
  range: { start: Day; end: Day },
  settings: HotelSettings,
  today: Day,
): Promise<IncomeRow[]> {
  const end = range.end < today ? range.end : today;
  const open = await readOpenDays(db, today);
  const stay = {
    status: bookings.status,
    startsOn: bookings.startsOn,
    endsOn: bookings.endsOn,
    target: toEarn,
  };
  const counts = and(
    inArray(bookings.status, ["confirmed", "cancelled"]),
    sql`(${bookings.status} = 'cancelled' or ${bookings.startsOn} <= ${end})`,
  );
  // Nobody closes the villa's days, so its stays are spread from their first night.
  const [closes, hotel, villa, lines] = await db.batch([
    db
      .select()
      .from(dayCloses)
      .where(and(gte(dayCloses.day, range.start), lte(dayCloses.day, end)))
      .orderBy(asc(dayCloses.day)),
    db
      .select({
        ...stay,
        // Written out, because Drizzle would only say "id", which payments have too.
        over: sql<Day>`coalesce((select max(${payments.day}) from ${payments}
          where ${payments.bookingId} = "bookings"."id"), ${bookings.startsOn})`,
        counted,
      })
      .from(bookings)
      .where(
        and(counts, sql`${bookings.roomTypeId} in ${hotelTypes}`, sql`${toEarn} <> ${counted}`),
      ),
    db
      .select(stay)
      .from(bookings)
      .where(
        and(
          counts,
          eq(bookings.roomTypeId, VILLA),
          gte(bookings.endsOn, addDays(range.start, -62)),
        ),
      ),
    db
      .select({ day: charges.day, kind: charges.kind, cents: sql<number>`sum(${charges.cents})` })
      .from(charges)
      .where(and(gte(charges.day, open?.start ?? "9999"), lte(charges.day, end)))
      .groupBy(charges.day, charges.kind),
  ]);

  const villaOn = new Map<Day, number>();
  for (const s of villa) {
    // Nobody wrote down when a villa stay was cancelled, so it counts on the day of arrival.
    const whole = { ...s, over: s.startsOn, counted: 0 };
    spread(whole, s.startsOn, (day, cents) => villaOn.set(day, (villaOn.get(day) ?? 0) + cents));
  }
  const villaBetween = (from: Day, to: Day) => {
    let cents = 0;
    for (let day = from; day <= to; day = addDays(day, 1)) cents += villaOn.get(day) ?? 0;
    return cents;
  };

  const rows: IncomeRow[] = closes.map((c) => {
    const { start, end, roomCents, extras, taxes } = c.report as Report;
    return { start, end, roomCents, extras, taxes, villaCents: villaBetween(start, end) };
  });

  const roomsOn = new Map<Day, number>();
  if (open) {
    for (const s of hotel) {
      spread(s, open.start, (day, cents) => roomsOn.set(day, (roomsOn.get(day) ?? 0) + cents));
    }
  }
  // Taxes are worked out on the running total, so that rounding never makes the sum differ.
  let total = 0;
  let sofar = taxesInside(0, settings);
  const first = open && open.start < range.start ? open.start : range.start;
  for (let day = first; day <= end; day = addDays(day, 1)) {
    if (closes.some((c) => c.startsOn <= day && day <= c.day)) continue;
    const roomCents = roomsOn.get(day) ?? 0;
    const extras = Object.fromEntries(
      lines.filter((l) => l.day === day && l.kind !== "share").map((l) => [l.kind, l.cents]),
    );
    total += incomeOf({ roomCents, extras });
    const now = taxesInside(total, settings);
    const taxes = {
      net: now.net - sofar.net,
      service: now.service - sofar.service,
      otherTax: now.otherTax - sofar.otherTax,
      vat: now.vat - sofar.vat,
    };
    sofar = now;
    if (day < range.start) continue;
    rows.push({
      start: day,
      end: day,
      roomCents,
      extras,
      taxes,
      villaCents: villaBetween(day, day),
    });
  }
  return rows.sort((a, b) => (a.end < b.end ? -1 : 1));
}
