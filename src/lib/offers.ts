import "server-only";
import { and, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { offers } from "@/db/schema";
import type { VILLA } from "./availability";
import type { Day } from "./dates";
import { HOTEL } from "./hotel";

/** The villa and the hotel each have their own codes. */
export type Place = typeof VILLA | typeof HOTEL;

/** A code that lowers the price of the nights on the website. Whoever has the code can use it. */
export type Offer = Pick<typeof offers.$inferSelect, "code" | "percent" | "until">;

export const cleanCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The offer, or null if the code is wrong, over or switched off. */
export async function readOffer(
  db: Db,
  place: Place,
  typed: string,
  today: Day,
): Promise<Offer | null> {
  const code = cleanCode(typed);
  if (!code) return null;
  const [offer] = await db
    .select()
    .from(offers)
    .where(
      and(
        eq(offers.propertyId, place),
        eq(offers.code, code),
        eq(offers.active, true),
        or(isNull(offers.until), gte(offers.until, today)),
      ),
    );
  return offer ?? null;
}

/** All codes of a place, with how many stays were booked with each. */
export const readOffers = (db: Db, place: Place = HOTEL) =>
  db
    .select({
      code: offers.code,
      percent: offers.percent,
      until: offers.until,
      active: offers.active,
      used: sql<number>`(select count(*) from bookings b
        inner join room_types t on t.id = b.room_type_id
        where b.offer_code = offers.code and b.status = 'confirmed'
          and t.property_id = offers.property_id)`,
    })
    .from(offers)
    .where(eq(offers.propertyId, place))
    .orderBy(desc(offers.active), offers.code);

/** Adds an offer, or changes the one with this code. */
export async function saveOffer(db: Db, place: Place, offer: Offer): Promise<void> {
  const { percent, until } = offer;
  await db
    .insert(offers)
    .values({ ...offer, propertyId: place, active: true })
    .onConflictDoUpdate({
      target: [offers.propertyId, offers.code],
      set: { percent, until, active: true },
    });
}

export async function stopOffer(db: Db, place: Place, code: string): Promise<void> {
  await db
    .update(offers)
    .set({ active: false })
    .where(and(eq(offers.propertyId, place), eq(offers.code, code)));
}
