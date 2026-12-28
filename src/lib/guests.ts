import "server-only";
import { and, desc, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, guests, roomTypes } from "@/db/schema";
import { HOTEL } from "./hotel";

export type Guest = typeof guests.$inferSelect;

const hotelTypes = sql`(select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`;

/**
 * Gives every confirmed hotel booking a guest profile, matched by email. Running it again changes
 * nothing, so it can also pick up bookings that were missed. The villa keeps no profiles.
 */
export async function linkGuests(db: Db): Promise<void> {
  const waiting = and(
    eq(bookings.status, "confirmed"),
    isNull(bookings.guestId),
    ne(bookings.email, ""),
    sql`${bookings.roomTypeId} in ${hotelTypes}`,
  );
  await db.batch([
    db
      .insert(guests)
      .select(
        sql`select lower(hex(randomblob(16))), ${bookings.name}, ${bookings.email}, ${bookings.phone},
          '', '', '', '', unixepoch() * 1000
          from ${bookings} where ${waiting}`,
      )
      .onConflictDoNothing(),
    db
      .update(bookings)
      .set({
        guestId: sql`(select ${guests.id} from ${guests} where ${guests.email} = ${bookings.email})`,
      })
      .where(waiting),
  ]);
}

export async function readGuest(db: Db, id: string) {
  const [[guest], stays] = await db.batch([
    db.select().from(guests).where(eq(guests.id, id)),
    db
      .select({ booking: bookings, room: roomTypes.name })
      .from(bookings)
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .where(eq(bookings.guestId, id))
      .orderBy(desc(bookings.startsOn)),
  ]);
  return guest && { guest, stays };
}

/** Finds guests by part of a name, email or phone number. */
export function findGuests(db: Db, search: string) {
  const has = (column: typeof guests.name | typeof guests.email | typeof guests.phone) =>
    sql`instr(lower(${column}), ${search.trim().toLowerCase()}) > 0`;
  return db
    .select({
      id: guests.id,
      name: guests.name,
      email: guests.email,
      phone: guests.phone,
      allergies: guests.allergies,
      stays: sql<number>`count(${bookings.id})`,
      last: sql<string | null>`max(${bookings.startsOn})`,
    })
    .from(guests)
    .leftJoin(
      bookings,
      and(eq(bookings.guestId, guests.id), eq(bookings.status, "confirmed"), isNotNull(bookings.guestId)),
    )
    .where(search.trim() ? or(has(guests.name), has(guests.email), has(guests.phone)) : undefined)
    .groupBy(guests.id)
    .orderBy(desc(sql`max(${bookings.startsOn})`))
    .limit(50);
}

export type GuestDetails = Omit<Guest, "id" | "createdAt">;

/** Returns false when another guest already has this email. */
export async function saveGuest(db: Db, id: string, details: GuestDetails): Promise<boolean> {
  if (details.email) {
    const [other] = await db
      .select({ id: guests.id })
      .from(guests)
      .where(and(eq(guests.email, details.email), ne(guests.id, id)));
    if (other) return false;
  }
  await db.update(guests).set(details).where(eq(guests.id, id));
  return true;
}
