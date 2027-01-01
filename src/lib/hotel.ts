import "server-only";
import { and, asc, eq, gte, inArray, lt, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingNights, bookings, properties, rooms, roomTypes } from "@/db/schema";
import { addDays, nightsBetween, type Block, type Day } from "./dates";
import { freeRooms } from "./rooms";

export const HOTEL = "hotel";
/** How far around a stay we look, to choose the room that leaves the fewest odd gaps. */
const LOOK_AROUND = 30;

export type Room = typeof rooms.$inferSelect;

export const readHotel = async (db: Db) => {
  const [[hotel], types, everyRoom] = await db.batch([
    db.select().from(properties).where(eq(properties.id, HOTEL)),
    db
      .select()
      .from(roomTypes)
      .where(eq(roomTypes.propertyId, HOTEL))
      .orderBy(asc(roomTypes.offPeakCents), asc(roomTypes.id)),
    db
      .select({ room: rooms })
      .from(rooms)
      .innerJoin(roomTypes, eq(roomTypes.id, rooms.roomTypeId))
      .where(and(eq(roomTypes.propertyId, HOTEL), eq(rooms.active, true)))
      .orderBy(asc(rooms.id)),
  ]);
  return {
    opensOn: hotel?.opensOn ?? null,
    types: types.map((type) => ({
      ...type,
      rooms: everyRoom.map((r) => r.room).filter((room) => room.roomTypeId === type.id),
    })),
  };
};
export type Hotel = Awaited<ReturnType<typeof readHotel>>;

/** The rooms of one type that are free for the whole stay, as units, with the best fit first. */
export async function freeUnits(
  db: Db,
  roomTypeId: string,
  arrive: Day,
  leave: Day,
  hold?: string,
): Promise<number[]> {
  return (await freeUnitsByType(db, [roomTypeId], arrive, leave, hold)).get(roomTypeId) ?? [];
}

/** The same for several types. The nights of `hold` count as free, for whoever it is kept for. */
export async function freeUnitsByType(
  db: Db,
  roomTypeIds: string[],
  arrive: Day,
  leave: Day,
  hold?: string,
): Promise<Map<string, number[]>> {
  const [inUse, sold] = await db.batch([
    db
      .select({ roomTypeId: rooms.roomTypeId, unit: rooms.unit })
      .from(rooms)
      .where(and(inArray(rooms.roomTypeId, roomTypeIds), eq(rooms.active, true)))
      .orderBy(asc(rooms.unit)),
    db
      .select()
      .from(bookingNights)
      .where(
        and(
          inArray(bookingNights.roomTypeId, roomTypeIds),
          gte(bookingNights.night, addDays(arrive, -LOOK_AROUND)),
          lt(bookingNights.night, addDays(leave, LOOK_AROUND)),
          hold ? ne(bookingNights.bookingId, hold) : undefined,
        ),
      ),
  ]);
  return new Map(
    roomTypeIds.map((id) => [
      id,
      freeRooms(
        inUse.filter((r) => r.roomTypeId === id).map((r) => r.unit),
        sold
          .filter((n) => n.roomTypeId === id)
          .map((n) => ({ unit: n.unit, start: n.night, end: addDays(n.night, 1) })),
        arrive,
        leave,
      ),
    ]),
  );
}

/** Nights when none of these types has a room left. */
export async function fullNights(db: Db, roomTypeIds: string[], from: Day): Promise<Block[]> {
  const count = sql<number>`count(*)`;
  const [[all], sold] = await db.batch([
    db
      .select({ count })
      .from(rooms)
      .where(and(inArray(rooms.roomTypeId, roomTypeIds), eq(rooms.active, true))),
    db
      .select({ night: bookingNights.night, count })
      .from(bookingNights)
      .innerJoin(
        rooms,
        and(eq(rooms.roomTypeId, bookingNights.roomTypeId), eq(rooms.unit, bookingNights.unit)),
      )
      .where(
        and(
          inArray(bookingNights.roomTypeId, roomTypeIds),
          eq(rooms.active, true),
          gte(bookingNights.night, from),
        ),
      )
      .groupBy(bookingNights.night),
  ]);
  return sold
    .filter((s) => s.count >= all.count)
    .map((s) => ({ start: s.night, end: addDays(s.night, 1) }));
}

/**
 * Takes a room for every night of a stay. In a batch, a night that is already sold undoes it all.
 * It does nothing unless the booking is running, or `when` holds if that is given.
 */
export function sellNights(
  db: Db,
  id: string,
  roomTypeId: string,
  unit: number,
  stay: Block,
  when: SQL = sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} in ('held', 'confirmed', 'closed', 'on-hold'))`,
) {
  const nights = Array.from({ length: nightsBetween(stay.start, stay.end) }, (_, i) =>
    addDays(stay.start, i),
  );
  return db.insert(bookingNights).select(sql`
    select ${roomTypeId}, ${unit}, value, ${id} from json_each(${JSON.stringify(nights)})
    where ${when}`);
}

export function nightAlreadySold(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes("UNIQUE") && e.message.includes("booking_nights")) return true;
  }
  return false;
}

// ---------------------------------------------------------------- setting up rooms

export type TypeDetails = Pick<
  typeof roomTypes.$inferSelect,
  "name" | "beds" | "about" | "maxGuests"
>;

/** Adds a room type that costs the same as the first one. Guests can’t book it until it is turned on. */
export async function addRoomType(db: Db, details: TypeDetails): Promise<string> {
  const id = `hotel-${crypto.randomUUID().slice(0, 8)}`;
  const { types } = await readHotel(db);
  await db.insert(roomTypes).values({
    ...details,
    id,
    propertyId: HOTEL,
    offPeakCents: types[0]?.offPeakCents ?? 20000,
    peakCents: types[0]?.peakCents ?? 20000,
    minNights: types[0]?.minNights ?? 1,
    noticeDays: types[0]?.noticeDays ?? 1,
    terms: types[0]?.terms ?? "",
  });
  return id;
}

export async function addRoom(db: Db, roomTypeId: string, name: string): Promise<void> {
  // One statement, so two people adding a room together get different numbers.
  await db.insert(rooms).select(sql`
    select null, ${roomTypeId}, coalesce(max(${rooms.unit}), 0) + 1, ${name}, 1, 'checked', null, null
    from ${rooms} where ${rooms.roomTypeId} = ${roomTypeId}`);
}

export async function renameRoom(db: Db, id: number, name: string): Promise<void> {
  await db.update(rooms).set({ name }).where(eq(rooms.id, id));
}

/** Stops using a room, unless someone is booked into it from today on. */
export async function retireRoom(db: Db, id: number, today: Day): Promise<boolean> {
  const retired = await db
    .update(rooms)
    .set({ active: false })
    .where(
      and(
        eq(rooms.id, id),
        sql`not exists (select 1 from ${bookingNights}
          where ${bookingNights.roomTypeId} = ${rooms.roomTypeId}
          and ${bookingNights.unit} = ${rooms.unit} and ${bookingNights.night} >= ${today})`,
      ),
    )
    .returning({ id: rooms.id });
  return retired.length > 0;
}
