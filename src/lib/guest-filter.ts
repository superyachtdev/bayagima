import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { bookings, guests } from "@/db/schema";
import { aheadOfUtc } from "./dates";

/** Some of the guests, for the list and for writing to them. From the address of a page. */
const optional = <T extends z.ZodType>(of: T) => of.optional().catch(undefined);
export const GuestFilter = z.object({
  tag: optional(z.string().min(1).max(30)),
  country: optional(z.string().min(1).max(80)),
  /** How often they stayed, at least. */
  stays: optional(z.coerce.number().int().min(1).max(99)),
  /** Their last stay is at least this many months ago. */
  away: optional(z.coerce.number().int().min(1).max(120)),
  /** Born in this month, from 1. */
  born: optional(z.coerce.number().int().min(1).max(12)),
});
export type GuestFilter = z.infer<typeof GuestFilter>;

const stayed = sql`${bookings.guestId} = "guests"."id" and ${bookings.leftAt} is not null`;

/** For the guests table. Undefined when nothing is chosen. */
export function matches(f: GuestFilter): SQL | undefined {
  const parts = [
    f.tag && sql`exists (select 1 from json_each("guests"."tags") where value = ${f.tag})`,
    f.country && sql`lower(${guests.country}) = ${f.country.toLowerCase()}`,
    f.stays && sql`(select count(*) from ${bookings} where ${stayed}) >= ${f.stays}`,
    f.away &&
      sql`(select max(${bookings.endsOn}) from ${bookings} where ${stayed}) <= date('now', ${`${aheadOfUtc(new Date()) / 60_000} minutes`}, ${`-${f.away} months`})
        and not exists (select 1 from ${bookings} where ${bookings.guestId} = "guests"."id"
          and ${eq(bookings.status, "confirmed")} and ${bookings.leftAt} is null)`,
    f.born && sql`substr(${guests.birthday}, 1, 2) = ${String(f.born).padStart(2, "0")}`,
  ].filter((part) => !!part);
  return parts.length > 0 ? and(...(parts as SQL[])) : undefined;
}

export const MONTHS = Array.from({ length: 12 }, (_, m) =>
  new Date(Date.UTC(2027, m, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }),
);

/** "Surfer, from Portugal, 2 stays or more" */
export const inWords = (f: GuestFilter): string =>
  [
    f.tag,
    f.country && `from ${f.country}`,
    f.stays && (f.stays === 1 ? "stayed before" : `${f.stays} stays or more`),
    f.away && `not here for ${f.away} ${f.away === 1 ? "month" : "months"}`,
    f.born && `born in ${MONTHS[f.born - 1]}`,
  ]
    .filter(Boolean)
    .join(", ");

export const asQuery = (f: GuestFilter): string =>
  new URLSearchParams(
    Object.entries(f).flatMap(([key, value]) => (value ? [[key, String(value)]] : [])),
  ).toString();

/** What there is to choose from. */
export async function readChoicesOf(db: Db) {
  const [tags, countries] = await Promise.all([
    db.all<{ value: string }>(
      sql`select distinct t.value as value from ${guests}, json_each(${guests}.tags) as t order by lower(t.value)`,
    ),
    db
      .selectDistinct({ value: guests.country })
      .from(guests)
      .where(sql`${guests.country} <> ''`)
      .orderBy(guests.country),
  ]);
  return { tags: tags.map((t) => t.value), countries: countries.map((c) => c.value) };
}
