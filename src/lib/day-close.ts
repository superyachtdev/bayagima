import "server-only";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import {
  bookingNights,
  bookings,
  charges,
  dayCloses,
  payments,
  properties,
  roomIncome,
  rooms,
  roomTypes,
} from "@/db/schema";
import { owedOf, type Charge, type Method } from "./bills";
import { nameOf } from "./bookings";
import { addDays, nightsBetween, type Day } from "./dates";
import { HOTEL } from "./hotel";
import type { HotelSettings } from "./hotel-settings";
import { money, sumOf } from "./rates";
import { openTables, openVillaTabs, titleOf } from "./tables";
import { taxesInside, type TaxParts } from "./taxes";

/** How some days went. Money is in cents, and `end` is the last day, not the morning after. */
export type Report = {
  start: Day;
  end: Day;
  nights: { sold: number; available: number };
  roomCents: number;
  extras: Partial<Record<Charge["kind"], number>>;
  /** What is inside the income above. */
  taxes: TaxParts;
  payments: Partial<Record<Method, { in: number; back: number }>>;
  /** Cash that was counted, or null if nobody counted it. */
  countedCents: number | null;
  /** What did not add up when the days were closed. */
  problems: string[];
};

export const incomeOf = (r: Pick<Report, "roomCents" | "extras">) =>
  Object.values(r.extras).reduce((sum, cents) => sum + cents, r.roomCents);
export const cashIn = (r: Report) => (r.payments.cash ? r.payments.cash.in - r.payments.cash.back : 0);

export const hotelTypes = sql`(select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`;
/** The price of a stay is earned night by night. What we keep of a cancelled one is earned at once. */
export const toEarn = sql<number>`(case when ${bookings.status} = 'cancelled'
  then ${bookings.paidCents} - ${bookings.refundedCents} - ${bookings.extrasCents}
  else ${bookings.totalCents} end)`;
/** What closed days have counted of it. */
export const counted = sql<number>`(select coalesce(sum(${roomIncome.cents}), 0) from ${roomIncome}
  where ${roomIncome.bookingId} = ${bookings.id})`;
const lastOfMonth = (day: Day) => {
  const next = addDays(`${day.slice(0, 7)}-28`, 4);
  return addDays(`${next.slice(0, 7)}-01`, -1);
};

// ---------------------------------------------------------------- which days are open

/**
 * The days that can be closed next, from the first one nobody has closed. They stay inside one
 * month, so that reports by month are exact. Null when everything up to today is closed.
 */
export async function readOpenDays(db: Db, today: Day): Promise<{ start: Day; end: Day } | null> {
  const [row] = await db.all<{ last: Day | null; first: Day | null }>(sql`select
    (select max(${dayCloses.day}) from ${dayCloses}) as last,
    (select min(day) from (
      select min(${payments.day}) as day from ${payments}
      union all select min(${charges.day}) from ${charges}
      union all select min(${bookings.startsOn}) from ${bookings}
        where ${bookings.status} = 'confirmed' and ${bookings.roomTypeId} in ${hotelTypes})) as first`);
  const start = row.last ? addDays(row.last, 1) : row.first && row.first < today ? row.first : today;
  if (start > today) return null;
  const month = lastOfMonth(start);
  return { start, end: month < today ? month : today };
}

// ---------------------------------------------------------------- adding up

type Income = { bookingId: string; cents: number };

/** Adds up the days from `start` to `end`, which nobody has closed yet. */
export async function readReport(
  db: Db,
  { start, end }: { start: Day; end: Day },
  settings: HotelSettings,
): Promise<{ report: Report; income: Income[]; rows: number }> {
  const during = <T extends typeof charges.day | typeof payments.day>(day: T) =>
    and(gte(day, start), lte(day, end));
  const [stays, lines, money, nights, [inUse], [hotel]] = await db.batch([
    db
      .select({
        id: bookings.id,
        status: bookings.status,
        startsOn: bookings.startsOn,
        endsOn: bookings.endsOn,
        target: toEarn,
        counted,
      })
      .from(bookings)
      .where(
        and(
          sql`${bookings.roomTypeId} in ${hotelTypes}`,
          sql`(${bookings.status} = 'cancelled' or (${bookings.status} = 'confirmed' and ${bookings.startsOn} <= ${end}))`,
          sql`${toEarn} <> ${counted}`,
        ),
      ),
    db
      .select({ kind: charges.kind, cents: sql<number>`sum(${charges.cents})`, rows: sql<number>`count(*)` })
      .from(charges)
      .where(during(charges.day))
      .groupBy(charges.kind),
    db
      .select({
        method: payments.method,
        in: sql<number>`sum(max(${payments.cents}, 0))`,
        back: sql<number>`-sum(min(${payments.cents}, 0))`,
        rows: sql<number>`count(*)`,
      })
      .from(payments)
      .where(during(payments.day))
      .groupBy(payments.method),
    db
      .select({ status: bookings.status, count: sql<number>`count(*)` })
      .from(bookingNights)
      .innerJoin(bookings, eq(bookings.id, bookingNights.bookingId))
      .where(
        and(
          gte(bookingNights.night, start),
          lte(bookingNights.night, end),
          sql`${bookingNights.roomTypeId} in ${hotelTypes}`,
          inArray(bookings.status, ["confirmed", "closed"]),
        ),
      )
      .groupBy(bookings.status),
    db
      .select({ count: sql<number>`count(*)` })
      .from(rooms)
      .where(and(eq(rooms.active, true), sql`${rooms.roomTypeId} in ${hotelTypes}`)),
    db.select().from(properties).where(eq(properties.id, HOTEL)),
  ]);

  const income = stays.flatMap(({ id, status, startsOn, endsOn, target, counted }) => {
    const all = nightsBetween(startsOn, endsOn);
    const slept = Math.min(nightsBetween(startsOn, end) + 1, all);
    const earned = status === "cancelled" ? target : Math.round((target * slept) / all);
    return earned === counted ? [] : [{ bookingId: id, cents: earned - counted }];
  });
  const roomCents = income.reduce((sum, i) => sum + i.cents, 0);
  const extras = Object.fromEntries(
    lines.filter((l) => l.kind !== "share").map((l) => [l.kind, l.cents]),
  );
  const countOf = (status: string) => nights.find((n) => n.status === status)?.count ?? 0;
  const from = hotel?.opensOn && hotel.opensOn > start ? hotel.opensOn : start;
  const open = Math.max(nightsBetween(from, end) + 1, 0);
  const report: Report = {
    start,
    end,
    nights: {
      sold: countOf("confirmed"),
      available: Math.max(inUse.count * open - countOf("closed"), countOf("confirmed")),
    },
    roomCents,
    extras,
    taxes: { net: 0, service: 0, otherTax: 0, vat: 0 },
    payments: Object.fromEntries(money.map((m) => [m.method, { in: m.in, back: m.back }])),
    countedCents: null,
    problems: [],
  };
  report.taxes = taxesInside(incomeOf(report), settings);
  return { report, income, rows: [...lines, ...money].reduce((sum, r) => sum + r.rows, 0) };
}

/** Several reports as one, such as the days of a month. */
export function addReports(reports: Report[]): Report | null {
  if (reports.length === 0) return null;
  const add = <T extends object>(parts: T[]) => {
    const sum: Record<string, number> = {};
    for (const part of parts) {
      for (const [key, value] of Object.entries(part)) sum[key] = (sum[key] ?? 0) + value;
    }
    return sum as T;
  };
  const methods = [...new Set(reports.flatMap((r) => Object.keys(r.payments) as Method[]))];
  return {
    start: reports[0].start,
    end: reports[reports.length - 1].end,
    nights: add(reports.map((r) => r.nights)),
    roomCents: reports.reduce((sum, r) => sum + r.roomCents, 0),
    extras: add(reports.map((r) => r.extras)),
    taxes: add(reports.map((r) => r.taxes)),
    payments: Object.fromEntries(
      methods.map((m) => [m, add(reports.map((r) => r.payments[m] ?? { in: 0, back: 0 }))]),
    ),
    countedCents: null,
    problems: reports.flatMap((r) => r.problems),
  };
}

// ---------------------------------------------------------------- what does not add up

/** Guests whose arrival or departure nobody wrote down. */
export async function readLooseEnds(db: Db, end: Day) {
  return db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.status, "confirmed"),
        sql`${bookings.roomTypeId} in ${hotelTypes}`,
        sql`((${bookings.arrivedAt} is null and ${bookings.startsOn} <= ${end})
          or (${bookings.arrivedAt} is not null and ${bookings.leftAt} is null
            and iif(${bookings.sameDay}, ${bookings.startsOn}, ${bookings.endsOn}) <= ${end}))`,
      ),
    )
    .orderBy(asc(bookings.startsOn));
}

export type Mismatch = { reference: string; bookingId: string; oursCents: number; stripeCents: number };

/** Stripe answers at most this many at once, and we ask for this many pages. */
const PAGE = 100;
const PAGES = 5;
const LOOK_UPS = 20;

/**
 * Compares every hotel payment that moved in these days with Stripe, by what is left of it after
 * refunds. Money for the villa goes through the same Stripe account and is passed over. Throws if
 * Stripe cannot be read in full, because half a comparison would look like a good one.
 */
export async function compareWithStripe(
  db: Db,
  stripe: Stripe,
  { start, end }: { start: Day; end: Day },
): Promise<Mismatch[]> {
  const midnight = (day: Day) => Math.floor(Date.parse(`${day}T00:00:00+05:30`) / 1000);
  // Cards are charged a moment after Stripe creates the payment, so look a day around.
  const created = { gte: midnight(addDays(start, -1)), lt: midnight(addDays(end, 2)) };
  const readAll = async <T extends { id: string }>(
    list: (page: { limit: number; starting_after?: string }) => Promise<{ data: T[]; has_more: boolean }>,
  ) => {
    const all: T[] = [];
    for (let page = 0; page < PAGES; page++) {
      const { data, has_more } = await list({ limit: PAGE, starting_after: all.at(-1)?.id });
      all.push(...data);
      if (!has_more) return all;
    }
    throw new Error("Too many payments to compare at once");
  };
  const [taken, refunds, ours] = await Promise.all([
    readAll((page) => stripe.charges.list({ ...page, created })),
    readAll((page) => stripe.refunds.list({ ...page, created })),
    db
      .selectDistinct({ id: payments.stripePayment })
      .from(payments)
      .where(and(eq(payments.method, "stripe"), gte(payments.day, start), lte(payments.day, end))),
  ]);

  const idOf = (value: string | { id: string } | null) =>
    typeof value === "string" ? value : (value?.id ?? null);
  const left = new Map<string, number>();
  const bookingOf = new Map<string, string>();
  for (const charge of taken) {
    const id = idOf(charge.payment_intent);
    if (!id || !charge.captured) continue;
    left.set(id, charge.amount_captured - charge.amount_refunded);
    if (charge.metadata.booking) bookingOf.set(id, charge.metadata.booking);
  }
  const touched = [
    ...new Set([...left.keys(), ...refunds.map((r) => idOf(r.payment_intent)), ...ours.map((o) => o.id)]),
  ].filter((id) => id !== null);
  if (touched.length === 0) return [];

  // Our side, for the hotel only. A payment that Stripe has and we do not is found by its booking.
  const [known, named] = await db.batch([
    db
      .select({
        id: payments.stripePayment,
        cents: sql<number>`sum(${payments.cents})`,
        bookingId: bookings.id,
        reference: bookings.reference,
      })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(sql`${payments.stripePayment} in (select value from json_each(${JSON.stringify(touched)}))`)
      .groupBy(payments.stripePayment, bookings.id),
    db
      .select({ bookingId: bookings.id, reference: bookings.reference })
      .from(bookings)
      .where(
        and(
          sql`${bookings.id} in (select value from json_each(${JSON.stringify([...bookingOf.values()])}))`,
          sql`${bookings.roomTypeId} in ${hotelTypes}`,
        ),
      ),
  ]);

  // Older payments with a new refund were not in the list.
  const old = known.filter((k) => k.id && !left.has(k.id));
  if (old.length > LOOK_UPS) throw new Error("Too many payments to compare at once");
  for (const { id } of old) {
    const payment = await stripe.paymentIntents.retrieve(id!, { expand: ["latest_charge"] });
    const charge = payment.latest_charge as Stripe.Charge | null;
    left.set(id!, payment.amount_received - (charge?.amount_refunded ?? 0));
  }

  return touched.flatMap((id) => {
    // One payment can be for several rooms.
    const mine = known.filter((k) => k.id === id);
    const booking = mine[0] ?? named.find((n) => n.bookingId === bookingOf.get(id));
    if (!booking) return [];
    const { bookingId, reference } = booking;
    const [oursCents, stripeCents] = [sumOf(mine), left.get(id) ?? 0];
    return oursCents === stripeCents ? [] : [{ bookingId, reference, oursCents, stripeCents }];
  });
}

// ---------------------------------------------------------------- closing

/**
 * Closes the books of the given days. Returns false, and changes nothing, if they were closed
 * already or if a line or a payment came in while the report was added up.
 */
export async function closeDays(
  db: Db,
  days: { start: Day; end: Day },
  closing: { who: string; note: string; countedCents: number | null; problems: string[] },
  settings: HotelSettings,
  today: Day,
  now = new Date(),
): Promise<boolean> {
  const open = await readOpenDays(db, today);
  if (open?.start !== days.start || days.end < open.start || days.end > open.end) return false;
  const { report, income, rows } = await readReport(db, days, settings);
  const { who, note, countedCents, problems } = closing;
  const content = JSON.stringify({ ...report, countedCents, problems });
  const between = (day: typeof charges.day | typeof payments.day) =>
    sql`${day} between ${days.start} and ${days.end}`;
  const [closed] = await db.batch([
    db
      .insert(dayCloses)
      .select(
        sql`select ${days.end}, ${days.start}, ${now.getTime()}, ${who}, ${note}, ${content}
          where not exists (select 1 from ${dayCloses} where ${dayCloses.day} >= ${days.start})
          and (select count(*) from ${charges} where ${between(charges.day)})
            + (select count(*) from ${payments} where ${between(payments.day)}) = ${rows}`,
      )
      .returning({ day: dayCloses.day }),
    db
      .insert(roomIncome)
      .select(
        sql`select ${days.end}, value ->> 'bookingId', value ->> 'cents' from json_each(${JSON.stringify(income)})
          where exists (select 1 from ${dayCloses}
            where ${dayCloses.day} = ${days.end} and ${dayCloses.at} = ${now.getTime()})`,
      )
      .onConflictDoNothing(),
  ]);
  return closed.length > 0;
}

/** The closed days of a month, and what is still open in it. `month` is like "2027-01". */
export async function readMonth(db: Db, month: string, settings: HotelSettings, today: Day) {
  const [closes, open] = await Promise.all([
    db
      .select()
      .from(dayCloses)
      .where(sql`substr(${dayCloses.day}, 1, 7) = ${month}`)
      .orderBy(asc(dayCloses.day)),
    readOpenDays(db, today),
  ]);
  const live = open?.start.startsWith(month) ? (await readReport(db, open, settings)).report : null;
  const reports = closes.map((c) => c.report as Report);
  return { closes, live, open, total: addReports(live ? [...reports, live] : reports) };
}

/** Everything that a manager should look at before closing these days. */
export async function readClosing(
  db: Db,
  stripe: Stripe | null,
  days: { start: Day; end: Day },
  settings: HotelSettings,
) {
  const [{ report }, looseEnds, open, villa, mismatches, [type]] = await Promise.all([
    readReport(db, days, settings),
    readLooseEnds(db, days.end),
    openTables(db, days.end),
    openVillaTabs(db),
    stripe
      ? compareWithStripe(db, stripe, days).catch((error: unknown) => {
          console.error("Could not compare with Stripe:", nameOf(error));
          return null;
        })
      : [],
    db.select().from(roomTypes).where(eq(roomTypes.propertyId, HOTEL)).limit(1),
  ]);
  // The villa pays when its guests leave, so its tab may run until then.
  const tables = [...open, ...villa.filter((t) => t.endsOn <= days.end)].map((t) => ({
    ...t,
    name: titleOf(t),
  }));
  const currency = type?.currency ?? "usd";
  const say = (cents: number) => money(cents, currency);
  const problems = looseEnds.map((b) =>
    b.arrivedAt ? `${b.reference} has not checked out` : `${b.reference} never checked in`,
  );
  for (const t of tables) {
    problems.push(`${t.name} (${t.reference}) ${owedOf(t) > 0 ? "has not paid" : "gets money back"}`);
  }
  if (mismatches === null) problems.push("Stripe could not be read, so nothing was compared");
  else if (!stripe && report.payments.stripe) problems.push("Stripe is not set up, so nothing was compared");
  for (const m of mismatches ?? []) {
    problems.push(`${m.reference}: we have ${say(m.oursCents)}, and Stripe has ${say(m.stripeCents)}`);
  }
  return { report, looseEnds, tables, mismatches, problems, currency };
}
