import "server-only";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { bookings, guests, partners, rooms, roomTypes } from "@/db/schema";
import { addDays, monthAt, nightsBetween, type Day } from "./dates";
import { HOTEL } from "./hotel";
import { sourceOf } from "./sources";

/** Reports that people put together themselves: what the rows are, and what the columns count. */
export const ROWS = {
  day: "Day",
  week: "Week",
  month: "Month",
  weekday: "Day of the week",
  room: "Kind of room",
  source: "Where they booked",
  partner: "Agent or company",
  rate: "Rate",
  country: "Country",
  length: "Length of stay",
} as const;
export const COLUMNS = {
  stays: "Stays",
  nights: "Nights",
  guests: "Guests",
  full: "Rooms sold",
  room: "Room income",
  extras: "Extras",
  total: "Total",
  night: "Room price a night",
  ahead: "Days booked ahead",
} as const;
export type RowKind = keyof typeof ROWS;
export type Column = keyof typeof COLUMNS;
export const MONEY = new Set<Column>(["room", "extras", "total", "night"]);

const keys = <T extends object>(of: T) => Object.keys(of) as [keyof T & string, ...(keyof T & string)[]];
const list = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(",")))
  .pipe(z.array(z.enum(keys(COLUMNS))).min(1));
export const OwnReport = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    by: z.enum(keys(ROWS)),
    show: list,
  })
  .refine((r) => r.from <= r.to && nightsBetween(r.from, r.to) <= 800);
export type OwnReport = z.infer<typeof OwnReport>;

export const defaults = (today: Day): OwnReport => ({
  from: `${today.slice(0, 4)}-01-01`,
  to: monthAt(`${today.slice(0, 7)}-01`, 0).days.at(-1)!,
  by: "month",
  show: ["stays", "nights", "full", "room", "extras", "total"],
});

export const reportQuery = (r: OwnReport) =>
  new URLSearchParams({ from: r.from, to: r.to, by: r.by, show: r.show.join(",") }).toString();

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day: Day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const monday = (day: Day) => addDays(day, -((weekday(day) + 6) % 7));
const BY_NIGHT = new Set<RowKind>(["day", "week", "month", "weekday"]);

type Sum = { stays: Set<string>; nights: number; guests: number; room: number; extras: number; ahead: number };
export type ReportRow = { key: string; name: string; values: Record<Column, number> };

/**
 * Confirmed hotel stays with a night in the period. A stay is spread over its nights, so one that
 * crosses a month counts in both, and only its nights in the period count. Extras are spread too.
 */
export async function runReport(db: Db, r: OwnReport): Promise<{ rows: ReportRow[]; total: ReportRow }> {
  const [found, [{ count: roomCount }]] = await Promise.all([
    db
      .select({
        b: bookings,
        type: roomTypes.name,
        partner: partners.name,
        country: guests.country,
      })
      .from(bookings)
      .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .leftJoin(partners, eq(partners.id, bookings.partnerId))
      .leftJoin(guests, eq(guests.id, bookings.guestId))
      .where(and(eq(bookings.status, "confirmed"), lte(bookings.startsOn, r.to), gt(bookings.endsOn, r.from))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(rooms)
      .innerJoin(roomTypes, and(eq(roomTypes.id, rooms.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .where(eq(rooms.active, true)),
  ]);
  const sums = new Map<string, Sum>();
  const all: Sum = { stays: new Set(), nights: 0, guests: 0, room: 0, extras: 0, ahead: 0 };
  const names = new Map<string, string>();
  const nightsIn = new Map<string, number>();
  const groupOf = (day: Day): [string, string] => {
    if (r.by === "week") return [monday(day), `Week of ${monday(day)}`];
    if (r.by === "month") return [day.slice(0, 7), monthAt(`${day.slice(0, 7)}-01`, 0).name];
    if (r.by === "weekday") return [String((weekday(day) + 6) % 7), WEEKDAYS[weekday(day)]];
    return [day, day];
  };
  const days = nightsBetween(r.from, r.to) + 1;
  if (BY_NIGHT.has(r.by)) {
    // Every day has its row, also one without guests.
    for (let n = 0; n < days; n++) {
      const [key, name] = groupOf(addDays(r.from, n));
      names.set(key, name);
      nightsIn.set(key, (nightsIn.get(key) ?? 0) + 1);
    }
  }
  for (const { b, type, partner, country } of found) {
    const nights = nightsBetween(b.startsOn, b.endsOn);
    // Months are not divided evenly, so the cents that are left over go to the last nights.
    const part = (cents: number, n: number) =>
      Math.round((cents * (n + 1)) / nights) - Math.round((cents * n) / nights);
    const fixed: Partial<Record<RowKind, string>> = {
      room: type,
      source: sourceOf(b),
      partner: partner ?? "None",
      rate: b.planName || "Usual price",
      country: country || "Not known",
      length: nights === 1 ? "1 night" : nights <= 3 ? "2 to 3 nights" : nights <= 6 ? "4 to 6 nights" : "7 nights or more",
    };
    const booked = new Date(b.createdAt.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const ahead = Math.max(nightsBetween(booked, b.startsOn), 0);
    for (let n = 0; n < nights; n++) {
      const day = addDays(b.startsOn, n);
      if (day < r.from || day > r.to) continue;
      const [key, name] = BY_NIGHT.has(r.by) ? groupOf(day) : [fixed[r.by]!, fixed[r.by]!];
      names.set(key, name);
      const sum = sums.get(key) ?? { stays: new Set(), nights: 0, guests: 0, room: 0, extras: 0, ahead: 0 };
      sums.set(key, sum);
      for (const s of [sum, all]) {
        if (!s.stays.has(b.id)) {
          s.stays.add(b.id);
          s.guests += b.adults + b.children;
          s.ahead += ahead;
        }
        s.nights++;
        s.room += part(b.totalCents, n);
        s.extras += part(b.extrasCents, n);
      }
    }
  }
  const row = (key: string, name: string, s: Sum | undefined, nights: number): ReportRow => ({
    key,
    name,
    values: {
      stays: s?.stays.size ?? 0,
      nights: s?.nights ?? 0,
      guests: s?.guests ?? 0,
      // Of all the rooms on these nights, in percent.
      full: roomCount > 0 ? Math.round(((s?.nights ?? 0) / (roomCount * nights)) * 100) : 0,
      room: s?.room ?? 0,
      extras: s?.extras ?? 0,
      total: (s?.room ?? 0) + (s?.extras ?? 0),
      night: s?.nights ? Math.round(s.room / s.nights) : 0,
      ahead: s?.stays.size ? Math.round(s.ahead / s.stays.size) : 0,
    },
  });
  const rows = [...names].map(([key, name]) => row(key, name, sums.get(key), nightsIn.get(key) ?? days));
  rows.sort((a, b) =>
    BY_NIGHT.has(r.by) ? (a.key < b.key ? -1 : 1) : b.values.total - a.values.total || (a.name < b.name ? -1 : 1),
  );
  return { rows, total: row("total", "Total", all, days) };
}
