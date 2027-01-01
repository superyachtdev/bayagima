import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { bookings, checkoutCounts } from "@/db/schema";
import { VILLA } from "./availability";
import { momentInSriLanka, monthAt, todayInSriLanka, type Day } from "./dates";

/** How far visits get on the way to a booking, and who leaves at the payment. */

/** What the website reports: totals only, never who it was. */
export const Seen = z
  .object({
    /** `site` is the website as a whole. */
    stay: z.enum(["site", "villa", "hotel"]),
    step: z.enum(["opened", "dates", "details"]),
    fromAd: z.boolean(),
  })
  .refine((s) => s.stay !== "site" || s.step === "opened");
export type Seen = z.infer<typeof Seen>;

/** Programs that read websites, which say so in their name. Google's own check of our ads is one. */
export const isRobot = (agent: string | null) =>
  !agent || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|monitor|curl|python/i.test(agent);

export async function countStep(db: Db, seen: Seen, now = new Date()): Promise<void> {
  await db
    .insert(checkoutCounts)
    .values({ ...seen, day: todayInSriLanka(now), visits: 1 })
    .onConflictDoUpdate({
      target: [checkoutCounts.day, checkoutCounts.stay, checkoutCounts.step, checkoutCounts.fromAd],
      set: { visits: sql`${checkoutCounts.visits} + 1` },
    });
}

/** The day of the first visit we counted. Null before that. */
export async function countedSince(db: Db): Promise<Day | null> {
  const [row] = await db
    .select({ day: checkoutCounts.day })
    .from(checkoutCounts)
    .orderBy(asc(checkoutCounts.day))
    .limit(1);
  return row?.day ?? null;
}

export type Count = { all: number; fromAd: number };
export type Steps = Record<"opened" | "dates" | "details" | "payment" | "paid", Count>;
export type Left = {
  id: string;
  name: string;
  email: string;
  phone: string;
  isVilla: boolean;
  startsOn: Day;
  endsOn: Day;
  sameDay: boolean;
  cents: number;
  currency: string;
  /** `paying` can still pay. `gone` lost the nights to someone on Airbnb while paying. */
  how: "paying" | "left" | "gone";
  /** How often they got to the payment in this month, for example with other dates. */
  tries: number;
  fromAd: boolean;
  at: Date;
};
export type Checkout = { site: Count; villa: Steps; hotel: Steps; left: Left[] };

const none = (): Count => ({ all: 0, fromAd: 0 });
const noSteps = (): Steps => ({
  opened: none(),
  dates: none(),
  details: none(),
  payment: none(),
  paid: none(),
});

export async function readCheckout(db: Db, month: string): Promise<Checkout> {
  const from = monthAt(`${month}-01`, 0).days[0];
  const until = monthAt(`${month}-01`, 1).days[0];
  const [counts, started] = await Promise.all([
    db
      .select()
      .from(checkoutCounts)
      .where(and(gte(checkoutCounts.day, from), lt(checkoutCounts.day, until))),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.source, "website"),
          // Rooms that were booked together are one payment, which the first of them has.
          or(isNull(bookings.groupId), eq(bookings.groupId, bookings.id)),
          gte(bookings.createdAt, momentInSriLanka(from, "00:00")),
          lt(bookings.createdAt, momentInSriLanka(until, "00:00")),
        ),
      )
      .orderBy(desc(bookings.createdAt)),
  ]);

  const site = none();
  const steps = { villa: noSteps(), hotel: noSteps() };
  for (const { stay, step, fromAd, visits } of counts) {
    const count = stay === "site" ? site : steps[stay][step];
    count.all += visits;
    if (fromAd) count.fromAd += visits;
  }

  // Someone who changes their dates starts a new booking each time. That is still one person.
  const people = Map.groupBy(started, (b) => `${b.roomTypeId === VILLA} ${b.email.toLowerCase()}`);
  const left: Left[] = [];
  for (const tries of people.values()) {
    const [last] = tries;
    const isVilla = last.roomTypeId === VILLA;
    const { payment, paid } = steps[isVilla ? "villa" : "hotel"];
    const fromAd = tries.some((b) => b.fromAd);
    const hasPaid = tries.some((b) => b.status === "confirmed" || (b.status === "cancelled" && b.paidCents > 0));
    for (const count of hasPaid ? [payment, paid] : [payment]) {
      count.all += 1;
      if (fromAd) count.fromAd += 1;
    }
    if (hasPaid || !["held", "expired", "clashed"].includes(last.status)) continue;
    const { id, name, email, phone, startsOn, endsOn, sameDay, currency } = last;
    left.push({
      ...{ id, name, email, phone, startsOn, endsOn, sameDay, currency, isVilla, fromAd },
      cents: last.totalCents,
      how: last.status === "held" ? "paying" : last.status === "clashed" ? "gone" : "left",
      tries: tries.length,
      at: last.createdAt,
    });
  }
  return { site, ...steps, left };
}
