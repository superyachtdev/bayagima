import "server-only";
import { and, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, offers } from "@/db/schema";
import type { Day } from "./dates";

/** A code that lowers the price of a hotel room on the website. Whoever has the code can use it. */
export type Offer = Pick<typeof offers.$inferSelect, "code" | "percent" | "until">;

export const cleanCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The offer, or null if the code is wrong, over or switched off. */
export async function readOffer(db: Db, typed: string, today: Day): Promise<Offer | null> {
  const code = cleanCode(typed);
  if (!code) return null;
  const [offer] = await db
    .select()
    .from(offers)
    .where(
      and(
        eq(offers.code, code),
        eq(offers.active, true),
        or(isNull(offers.until), gte(offers.until, today)),
      ),
    );
  return offer ?? null;
}

/** All of them, with how many stays were booked with each. */
export const readOffers = (db: Db) =>
  db
    .select({
      code: offers.code,
      percent: offers.percent,
      until: offers.until,
      active: offers.active,
      used: sql<number>`(select count(*) from ${bookings}
        where ${bookings.offerCode} = ${offers.code} and ${bookings.status} = 'confirmed')`,
    })
    .from(offers)
    .orderBy(desc(offers.active), offers.code);

/** Adds an offer, or changes the one with this code. */
export async function saveOffer(db: Db, offer: Offer): Promise<void> {
  const { percent, until } = offer;
  await db
    .insert(offers)
    .values({ ...offer, active: true })
    .onConflictDoUpdate({ target: offers.code, set: { percent, until, active: true } });
}

export async function stopOffer(db: Db, code: string): Promise<void> {
  await db.update(offers).set({ active: false }).where(eq(offers.code, code));
}
