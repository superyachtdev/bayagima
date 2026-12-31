import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, rooms, roomTypes } from "@/db/schema";
import { addDays, monthAt, nightsBetween, type Day } from "./dates";
import { HOTEL } from "./hotel";

/** With fewer nights last year, one large group would decide everything. */
const ENOUGH = 20;

const yearBefore = (day: Day): Day => {
  const before = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return before.endsWith("-02-29") ? `${before.slice(0, 5)}02-28` : before;
};

/**
 * The coming months: what is booked now, what was booked for the same month at this time last
 * year, and what that month became. If last year has enough stays, the month is expected to grow as
 * much from here as it did then. Otherwise there is no guess, only what is booked.
 */
export async function readForecast(db: Db, today: Day, count = 12) {
  const first = `${today.slice(0, 7)}-01`;
  const months = Array.from({ length: count }, (_, n) => monthAt(first, n));
  const last = addDays(months.at(-1)!.days.at(-1)!, 1);
  const [stays, [{ rooms: roomCount }]] = await Promise.all([
    db
      .select({
        startsOn: bookings.startsOn,
        endsOn: bookings.endsOn,
        cents: bookings.totalCents,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .where(
        and(eq(bookings.status, "confirmed"), lt(bookings.startsOn, last), gt(bookings.endsOn, yearBefore(first))),
      ),
    db
      .select({ rooms: sql<number>`count(*)` })
      .from(rooms)
      .innerJoin(roomTypes, and(eq(roomTypes.id, rooms.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .where(eq(rooms.active, true)),
  ]);
  const add = (start: Day, end: Day, bookedBefore?: Day) => {
    let nights = 0;
    let cents = 0;
    for (const s of stays) {
      const from = s.startsOn > start ? s.startsOn : start;
      const to = s.endsOn < end ? s.endsOn : end;
      if (from >= to) continue;
      const booked = new Date(s.createdAt.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
      if (bookedBefore && booked > bookedBefore) continue;
      const here = nightsBetween(from, to);
      nights += here;
      cents += Math.round((s.cents * here) / nightsBetween(s.startsOn, s.endsOn));
    }
    return { nights, cents };
  };
  return months.map(({ name, days }) => {
    const [start, end] = [days[0], addDays(days.at(-1)!, 1)];
    const space = roomCount * days.length;
    const now = add(start, end);
    const then = add(yearBefore(start), yearBefore(end), yearBefore(today));
    const became = add(yearBefore(start), yearBefore(end));
    const share = (nights: number) => (space > 0 ? Math.min(Math.round((nights / space) * 100), 100) : 0);
    const knows = became.nights >= ENOUGH && then.nights > 0;
    // Never more than there is room for, and never less than what is booked already.
    const nights = knows
      ? Math.max(Math.min(Math.round((now.nights * became.nights) / then.nights), space), now.nights)
      : null;
    return {
      name,
      start,
      now: { ...now, full: share(now.nights) },
      lastYear: became.nights > 0 ? { then: then.nights, ...became } : null,
      expected:
        nights === null || now.nights === 0
          ? null
          : { nights, full: share(nights), cents: Math.round((now.cents / now.nights) * nights) },
    };
  });
}
