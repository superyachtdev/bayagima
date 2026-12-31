import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { billNames, bookings, partners, roomTypes } from "@/db/schema";
import { nightsBetween, type Day } from "./dates";
import { HOTEL } from "./hotel";
import { sourceOf } from "./sources";

/** Travel agents and companies: what they agreed with us, and what is open between us. */

export type Partner = typeof partners.$inferSelect;
export type PartnerDetails = Omit<typeof partners.$inferInsert, "id" | "active">;

export const PARTNER_KINDS: Record<Partner["kind"], string> = {
  agent: "Travel agent",
  company: "Company",
  site: "Booking site",
};

export const readPartners = (db: Db): Promise<Partner[]> =>
  db.select().from(partners).where(eq(partners.active, true)).orderBy(asc(partners.name));

export async function readPartner(db: Db, id: number): Promise<Partner | null> {
  const [partner] = await db.select().from(partners).where(eq(partners.id, id));
  return partner ?? null;
}

export async function savePartner(db: Db, id: number | null, details: PartnerDetails) {
  if (id) await db.update(partners).set(details).where(eq(partners.id, id));
  else [{ id }] = await db.insert(partners).values(details).returning({ id: partners.id });
  return id;
}

/** Takes one off the lists. Its bookings still show it. */
export const retirePartner = (db: Db, id: number) =>
  db.update(partners).set({ active: false }).where(eq(partners.id, id));

/** What an agent gets for one booking: a part of what the room earned. */
export const commissionOf = (b: {
  status: string;
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  extrasCents: number;
  commissionPercent: number;
}): number => {
  // Of a stay that was called off, only what we kept counts.
  const earned =
    b.status === "cancelled"
      ? Math.max(b.paidCents - b.refundedCents - b.extrasCents, 0)
      : b.totalCents;
  return Math.round((earned * b.commissionPercent) / 100);
};

export const readPartnerBookings = (db: Db, id: number) =>
  db
    .select({ booking: bookings, room: roomTypes.name })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .where(and(eq(bookings.partnerId, id), inArray(bookings.status, ["held", "confirmed", "cancelled"])))
    .orderBy(desc(bookings.startsOn))
    .limit(200);

/** Commission is due once the stay is over, or was called off. */
export const isDue = (
  b: Parameters<typeof commissionOf>[0] & { commissionPaidOn: string | null; leftAt: Date | null },
) => b.commissionPaidOn === null && (b.leftAt !== null || b.status === "cancelled") && commissionOf(b) > 0;

/** Writes down that the agent has been paid for these stays. */
export async function payCommission(db: Db, id: number, bookingIds: string[], today: Day) {
  const paid = await db
    .update(bookings)
    .set({ commissionPaidOn: today })
    .where(
      and(
        eq(bookings.partnerId, id),
        sql`${bookings.id} in (select value from json_each(${JSON.stringify(bookingIds)}))`,
        isNull(bookings.commissionPaidOn),
        sql`(${bookings.leftAt} is not null or ${bookings.status} = 'cancelled')`,
      ),
    )
    .returning({ id: bookings.id });
  return paid.length;
}

/** The first bill of someone who comes for a company is made out to that company. */
export const billCompany = (db: Db, bookingId: string, partner: Partner) =>
  db
    .insert(billNames)
    .values({
      bookingId,
      bill: 1,
      name: partner.name,
      address: partner.address,
      taxNumber: partner.taxNumber,
    })
    .onConflictDoNothing();

/** What is open on the bookings of each one, for the list of all of them. */
export async function readOpen(db: Db) {
  const rows = await db
    .select({ booking: bookings })
    .from(bookings)
    .where(and(isNotNull(bookings.partnerId), inArray(bookings.status, ["confirmed", "cancelled"])));
  const open = new Map<number, { stays: number; owedCents: number; commissionCents: number }>();
  for (const { booking: b } of rows) {
    const one = open.get(b.partnerId!) ?? { stays: 0, owedCents: 0, commissionCents: 0 };
    if (b.status === "confirmed") {
      one.stays++;
      if (b.leftAt) one.owedCents += Math.max(b.totalCents + b.extrasCents - b.paidCents, 0);
    }
    if (isDue(b)) one.commissionCents += commissionOf(b);
    open.set(b.partnerId!, one);
  }
  return open;
}

/** Where the stays that began between two days came from, the most valuable first. */
export async function readSources(db: Db, { start, end }: { start: Day; end: Day }) {
  const stays = await db
    .select({ booking: bookings, partner: partners.name })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .leftJoin(partners, eq(partners.id, bookings.partnerId))
    .where(
      and(eq(bookings.status, "confirmed"), gte(bookings.startsOn, start), lte(bookings.startsOn, end)),
    );
  const found = new Map<string, { name: string; stays: number; nights: number; cents: number; commissionCents: number }>();
  for (const { booking: b, partner } of stays) {
    // Each booking site counts for itself.
    const name = b.cameFrom === "site" && partner ? partner : sourceOf(b);
    const one = found.get(name) ?? { name, stays: 0, nights: 0, cents: 0, commissionCents: 0 };
    one.stays++;
    one.nights += nightsBetween(b.startsOn, b.endsOn);
    one.cents += b.totalCents + b.extrasCents;
    one.commissionCents += commissionOf(b);
    found.set(name, one);
  }
  return [...found.values()].sort((a, b) => b.cents - a.cents);
}
