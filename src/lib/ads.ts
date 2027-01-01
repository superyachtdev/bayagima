import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, gt, gte, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { adMonths, bookings } from "@/db/schema";
import { momentInSriLanka, monthAt } from "./dates";

/** What the Google ads cost and bring. A script in the Google Ads account sends it, see `ads-script.ts`. */

const amount = z.number().min(0).max(1e15);
const Line = z.object({
  name: z.string().max(300),
  /** How often the ad was on a page with results. */
  shown: amount,
  clicks: amount,
  /** The cost, in millionths of the account's money. */
  micros: amount,
  /** Google shares one booking between clicks, so this can be a part of one. */
  bookings: amount,
  /** What those bookings were worth, in the account's money. */
  value: amount,
});
export type AdLine = z.infer<typeof Line>;

const Month = z.object({
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
  days: z.array(Line).max(31),
  campaigns: z.array(Line).max(1000),
  searches: z.array(Line).max(200),
  keywords: z.array(Line).max(200),
});
const Sent = z.object({
  account: z.string().max(200),
  number: z.string().max(30),
  currency: z.string().regex(/^[A-Z]{3}$/),
  months: z.array(Month).min(1).max(12),
});
export type AdMonth = Omit<z.infer<typeof Month>, "month"> & Omit<z.infer<typeof Sent>, "months">;

export function isAdsKey(sent: string | null, key: string): boolean {
  const [a, b] = [Buffer.from(sent ?? ""), Buffer.from(key)];
  return key !== "" && a.length === b.length && timingSafeEqual(a, b);
}

/** The same search can come once for each group of ads. It becomes one line. */
function together(lines: AdLine[]): AdLine[] {
  const all = new Map<string, AdLine>();
  for (const line of lines) {
    const before = all.get(line.name);
    all.set(line.name, before ? { ...sum([before, line]), name: line.name } : line);
  }
  return [...all.values()];
}

export const sum = (lines: AdLine[]): AdLine =>
  lines.reduce(
    (a, b) => ({
      name: "",
      shown: a.shown + b.shown,
      clicks: a.clicks + b.clicks,
      micros: a.micros + b.micros,
      bookings: a.bookings + b.bookings,
      value: a.value + b.value,
    }),
    { name: "", shown: 0, clicks: 0, micros: 0, bookings: 0, value: 0 },
  );

/** Each month replaces what we had of it. False if this is not what our script sends. */
export async function saveAds(db: Db, sent: unknown, now = new Date()): Promise<boolean> {
  const read = Sent.safeParse(sent);
  if (!read.success) return false;
  const { months, ...account } = read.data;
  // A month from before the account had ads has nothing to keep.
  const kept = months.filter((m, i) => i === 0 || m.days.some((d) => d.shown > 0 || d.micros > 0));
  const writes = kept.map(({ month, ...m }) => {
    const value: AdMonth = {
      ...account,
      days: m.days,
      campaigns: together(m.campaigns),
      searches: together(m.searches),
      keywords: together(m.keywords),
    };
    return db
      .insert(adMonths)
      .values({ month, value, at: now })
      .onConflictDoUpdate({ target: adMonths.month, set: { value, at: now } });
  });
  await db.batch([writes[0], ...writes.slice(1)]);
  return true;
}

export async function readAds(db: Db, month: string): Promise<AdMonth | null> {
  const [row] = await db.select().from(adMonths).where(eq(adMonths.month, month));
  return row?.value ?? null;
}

/** When the numbers last came. Null before the first time. */
export async function lastAds(db: Db): Promise<Date | null> {
  const [row] = await db.select({ at: adMonths.at }).from(adMonths).orderBy(desc(adMonths.at)).limit(1);
  return row?.at ?? null;
}

/** The script runs every hour, or once a day. After this long something is wrong. */
export const isLate = (last: Date, now = new Date()) => now.getTime() - last.getTime() > 50 * 3_600_000;

/** Everything that guests booked and paid on the website in a month, from ads or not. */
export async function countWebsiteBookings(db: Db, month: string): Promise<number> {
  const from = (offset: number) => momentInSriLanka(monthAt(`${month}-01`, offset).days[0], "00:00");
  const [row] = await db
    .select({ n: count() })
    .from(bookings)
    .where(
      and(
        eq(bookings.source, "website"),
        gt(bookings.paidCents, 0),
        gte(bookings.createdAt, from(0)),
        lt(bookings.createdAt, from(1)),
      ),
    );
  return row.n;
}
