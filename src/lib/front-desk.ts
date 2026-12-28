import "server-only";
import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingNights, bookings, guests, rooms, roomTypes } from "@/db/schema";
import { newReference, readBooking, saveBooking, type Booking } from "./bookings";
import type { Block, Day } from "./dates";
import { linkGuests } from "./guests";
import { HOTEL, nightAlreadySold, sellNights, type Room } from "./hotel";

/** What staff do with hotel bookings. The villa is always let whole, so it is not in here. */

export type NewStay = {
  roomTypeId: string;
  /** Any free room of the type when left out. */
  unit?: number;
  stay: Block;
  adults: number;
  children: number;
  name: string;
  email: string;
  phone: string;
  note: string;
  currency: string;
  totalCents: number;
  terms: string;
  /** Someone who has a profile already. */
  guestId?: string;
};

/** Books a guest who called, wrote or walked in. Returns the booking, or null if no room is free. */
export async function addStay(db: Db, s: NewStay, now = new Date()): Promise<string | null> {
  const id = crypto.randomUUID();
  // Without an email there is nothing to match, so this is a new person.
  const newGuest = !s.guestId && !s.email ? crypto.randomUUID() : null;
  if (newGuest) await db.insert(guests).values({ id: newGuest, name: s.name, phone: s.phone });
  const saved = await saveBooking(
    db,
    {
      id,
      reference: newReference(),
      source: "staff",
      status: "confirmed",
      roomTypeId: s.roomTypeId,
      startsOn: s.stay.start,
      endsOn: s.stay.end,
      adults: s.adults,
      children: s.children,
      name: s.name,
      email: s.email,
      phone: s.phone,
      note: s.note,
      currency: s.currency,
      totalCents: s.totalCents,
      terms: s.terms,
      guestId: s.guestId ?? newGuest,
      heldUntil: now,
      createdAt: now,
    },
    s.unit === undefined ? undefined : [s.unit],
  );
  if (!saved) {
    if (newGuest) await db.delete(guests).where(eq(guests.id, newGuest));
    return null;
  }
  await linkGuests(db);
  return id;
}

/** Keeps a room empty, for repairs or our own use. False if someone is booked into it. */
export function closeRoom(
  db: Db,
  room: Pick<Room, "roomTypeId" | "unit">,
  stay: Block,
  why: string,
  now = new Date(),
): Promise<boolean> {
  return saveBooking(
    db,
    {
      id: crypto.randomUUID(),
      reference: newReference(),
      source: "staff",
      status: "closed",
      roomTypeId: room.roomTypeId,
      startsOn: stay.start,
      endsOn: stay.end,
      adults: 0,
      children: 0,
      name: "",
      email: "",
      phone: "",
      note: why,
      currency: "usd",
      totalCents: 0,
      terms: "",
      heldUntil: now,
      createdAt: now,
    },
    [room.unit],
  );
}

export async function reopenRoom(db: Db, id: string): Promise<boolean> {
  const gone = await db
    .delete(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.status, "closed")))
    .returning({ id: bookings.id });
  return gone.length > 0;
}

/**
 * Moves a booking to another room, other dates or both. The price stays unless a new one is given.
 * Returns false, and changes nothing, if the room is taken on any of the nights.
 */
export async function moveStay(
  db: Db,
  id: string,
  to: { room: Pick<Room, "roomTypeId" | "unit">; stay: Block; totalCents?: number },
): Promise<boolean> {
  try {
    const [moved] = await db.batch([
      db
        .update(bookings)
        .set({
          roomTypeId: to.room.roomTypeId,
          startsOn: to.stay.start,
          endsOn: to.stay.end,
          ...(to.totalCents === undefined ? {} : { totalCents: to.totalCents }),
        })
        .where(
          and(
            eq(bookings.id, id),
            inArray(bookings.status, ["confirmed", "closed"]),
            isHotel(bookings.roomTypeId),
            inUse(to.room),
          ),
        )
        .returning({ id: bookings.id }),
      // Both only touch a booking that has just taken on the new dates.
      db.delete(bookingNights).where(and(eq(bookingNights.bookingId, id), hasMoved(id, to))),
      sellNights(db, id, to.room.roomTypeId, to.room.unit, to.stay, hasMoved(id, to)),
    ]);
    return moved.length > 0;
  } catch (error) {
    if (nightAlreadySold(error)) return false;
    throw error;
  }
}

const isHotel = (roomTypeId: typeof bookings.roomTypeId | typeof rooms.roomTypeId) =>
  sql`${roomTypeId} in (select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`;

/** True for a hotel room that we use. */
const inUse = (room: Pick<Room, "roomTypeId" | "unit">) =>
  sql`exists (select 1 from ${rooms} where ${rooms.roomTypeId} = ${room.roomTypeId}
    and ${rooms.unit} = ${room.unit} and ${rooms.active} = 1 and ${isHotel(rooms.roomTypeId)})`;

/** Writes down money that staff took, or gave back if it is less than nothing. */
export async function takePayment(db: Db, id: string, cents: number): Promise<Booking | undefined> {
  const [booking] = await db
    .update(bookings)
    .set({ paidCents: sql`${bookings.paidCents} + ${cents}` })
    .where(
      and(
        eq(bookings.id, id),
        eq(bookings.status, "confirmed"),
        isHotel(bookings.roomTypeId),
        // Never more than is owed either way, so a double click does nothing.
        cents > 0
          ? sql`${bookings.paidCents} + ${cents} <= ${bookings.totalCents}`
          : sql`${bookings.paidCents} + ${cents} >= ${bookings.totalCents}`,
      ),
    )
    .returning();
  return booking;
}

// ---------------------------------------------------------------- reading

const withRoom = {
  booking: bookings,
  room: rooms,
  type: roomTypes.name,
  allergies: guests.allergies,
};
export type StayInRoom = {
  booking: Booking;
  room: Room;
  type: string;
  allergies: string | null;
};

function readStays(db: Db) {
  return db
    .selectDistinct(withRoom)
    .from(bookings)
    .innerJoin(bookingNights, eq(bookingNights.bookingId, bookings.id))
    .innerJoin(
      rooms,
      and(eq(rooms.roomTypeId, bookingNights.roomTypeId), eq(rooms.unit, bookingNights.unit)),
    )
    .innerJoin(roomTypes, and(eq(roomTypes.id, rooms.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .leftJoin(guests, eq(guests.id, bookings.guestId))
    .$dynamic();
}

/** Every booking and closed room with a night from `start` up to `end`. */
export const staysBetween = (db: Db, { start, end }: Block): Promise<StayInRoom[]> =>
  readStays(db)
    .where(and(lt(bookings.startsOn, end), gt(bookings.endsOn, start)))
    .orderBy(asc(bookings.startsOn));

/** Guests who arrive, leave or stay today, and everyone who still owes money. */
export async function readToday(db: Db, today: Day) {
  const all = await readStays(db)
    .where(
      and(
        eq(bookings.status, "confirmed"),
        or(
          and(lte(bookings.startsOn, today), gte(bookings.endsOn, today)),
          lt(bookings.paidCents, bookings.totalCents),
        ),
      ),
    )
    .orderBy(asc(bookings.startsOn), asc(rooms.id));
  return {
    arriving: all.filter((s) => s.booking.startsOn === today),
    leaving: all.filter((s) => s.booking.endsOn === today),
    staying: all.filter((s) => s.booking.startsOn < today && today < s.booking.endsOn),
    owing: all.filter((s) => s.booking.paidCents < s.booking.totalCents),
  };
}

/** One hotel booking with its room, or without one if it has ended. */
export async function readStay(db: Db, id: string) {
  const [[inRoom], booking] = await Promise.all([
    readStays(db).where(eq(bookings.id, id)),
    readBooking(db, id),
  ]);
  if (!booking) return null;
  const [type] = await db.select().from(roomTypes).where(eq(roomTypes.id, booking.roomTypeId));
  if (type?.propertyId !== HOTEL) return null;
  return { booking, type, room: inRoom?.room ?? null };
}

/** True once the booking has the dates and room type of the move. */
function hasMoved(id: string, to: { room: Pick<Room, "roomTypeId" | "unit">; stay: Block }) {
  return sql`${inUse(to.room)} and exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} in ('confirmed', 'closed')
    and ${bookings.roomTypeId} = ${to.room.roomTypeId}
    and ${bookings.startsOn} = ${to.stay.start} and ${bookings.endsOn} = ${to.stay.end})`;
}
