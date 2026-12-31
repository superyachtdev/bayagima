import "server-only";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingNights, bookings, roomGroups, rooms, roomTypes } from "@/db/schema";
import { cancelBooking, newReference, readBooking, saveTogether, type Booking } from "./bookings";
import type { Block, Day } from "./dates";
import { saveContact } from "./front-desk";
import { linkGuests } from "./guests";
import { HOTEL } from "./hotel";
import { readRoomType } from "./rate-store";
import { priceLines, quote } from "./rates";

/** Weddings and other groups. Their rooms are ordinary bookings that belong together. */

export type RoomGroup = typeof roomGroups.$inferSelect;
export const MOST_ROOMS = 20;

export type Wanted = { roomTypeId: string; count: number }[];

/** New rooms for a group, under the organiser's name until we know who sleeps in them. */
async function makeRooms(
  db: Db,
  group: Pick<RoomGroup, "id" | "organiser" | "email" | "phone" | "percentOff">,
  stay: Block,
  wanted: Wanted,
  now: Date,
): Promise<boolean> {
  const made: (typeof bookings.$inferInsert & { id: string })[] = [];
  for (const { roomTypeId, count } of wanted) {
    const { room, rates } = await readRoomType(db, roomTypeId);
    const party = { adults: Math.min(2, room.maxGuests), children: 0 };
    const price = quote(rates, stay.start, stay.end, { party, offerPercent: group.percentOff });
    for (let i = 0; i < count; i++) {
      made.push({
        id: crypto.randomUUID(),
        roomGroupId: group.id,
        reference: newReference(),
        source: "staff",
        cameFrom: "group",
        status: "confirmed",
        roomTypeId,
        startsOn: stay.start,
        endsOn: stay.end,
        ...party,
        name: group.organiser,
        email: group.email,
        phone: group.phone,
        note: "",
        currency: rates.currency,
        totalCents: price.totalCents,
        priceLines: priceLines(price, rates.currency),
        terms: room.terms,
        heldUntil: now,
        createdAt: now,
      });
    }
  }
  if (made.length === 0 || made.length > MOST_ROOMS) return false;
  // On its own only for a moment: `payTogether` joins them with the rooms from before.
  if (!(await saveTogether(db, made.map((b) => ({ ...b, groupId: made[0].id }))))) return false;
  await payTogether(db, group.id);
  await linkGuests(db);
  return true;
}

/** Everything the organiser pays for shares one booking page, under the id of one of its rooms. */
export const payTogether = (db: Db, groupId: string) =>
  db.run(sql`update bookings set group_id = (select first.id from bookings as first
      where first.room_group_id = ${groupId} and first.group_id is not null and first.status = 'confirmed'
      order by first.created_at, first.id limit 1)
    where room_group_id = ${groupId} and group_id is not null and status = 'confirmed'`);

/** Keeps the rooms for a new group. Null, and nothing is kept, if there are not enough free. */
export async function addGroup(
  db: Db,
  { stay, wanted, ...group }: Omit<RoomGroup, "id" | "createdAt"> & { stay: Block; wanted: Wanted },
  now = new Date(),
): Promise<string | null> {
  const id = crypto.randomUUID();
  await db.insert(roomGroups).values({ ...group, id, createdAt: now });
  if (await makeRooms(db, { ...group, id }, stay, wanted, now)) return id;
  await db.delete(roomGroups).where(eq(roomGroups.id, id));
  return null;
}

/** More rooms for a group, for the dates given. False if there are not enough free. */
export const addRooms = (db: Db, group: RoomGroup, stay: Block, wanted: Wanted, now = new Date()) =>
  makeRooms(db, group, stay, wanted, now);

/**
 * Says who sleeps in a room. With an email of their own they get their own booking page, and pay
 * there or at the desk. Without one the room stays with the organiser.
 */
export async function nameRoom(
  db: Db,
  group: RoomGroup,
  id: string,
  who: Pick<Booking, "name" | "email" | "phone">,
): Promise<boolean> {
  const b = await readBooking(db, id);
  if (!b || b.roomGroupId !== group.id) return false;
  const isOwn = who.email !== "" && who.email !== group.email;
  const { cameFrom, partnerId, commissionPercent } = b;
  const contact = {
    name: who.name,
    email: isOwn ? who.email : group.email,
    phone: isOwn ? who.phone : who.phone || group.phone,
  };
  if (!(await saveContact(db, id, { ...contact, cameFrom, partnerId, commissionPercent }))) return false;
  await db
    .update(bookings)
    .set({ groupId: isOwn ? null : id })
    .where(eq(bookings.id, id));
  await payTogether(db, group.id);
  return true;
}

export const saveGroup = (
  db: Db,
  id: string,
  to: Pick<RoomGroup, "name" | "releaseOn" | "notes">,
) => db.update(roomGroups).set(to).where(eq(roomGroups.id, id));

const roomName = sql<string>`coalesce((select group_concat(distinct ${rooms.name}) from ${rooms}
  inner join ${bookingNights} on ${bookingNights.roomTypeId} = ${rooms.roomTypeId} and ${bookingNights.unit} = ${rooms.unit}
  where ${bookingNights.bookingId} = "bookings"."id"), '')`;

export async function readRoomGroup(db: Db, id: string) {
  const [[group], all] = await Promise.all([
    db.select().from(roomGroups).where(eq(roomGroups.id, id)),
    db
      .select({ booking: bookings, type: roomTypes.name, room: roomName })
      .from(bookings)
      .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .where(eq(bookings.roomGroupId, id))
      .orderBy(asc(bookings.startsOn), asc(bookings.roomTypeId), asc(roomName)),
  ]);
  return group ? { group, rooms: all } : null;
}

/** Still under the organiser's name, not here yet, and nothing was paid for it. */
export const isUnnamed = (group: Pick<RoomGroup, "organiser">, b: Booking) =>
  b.status === "confirmed" && !b.arrivedAt && b.name === group.organiser;

/** Every group with rooms from `today` on, and how many of them still wait for a name. */
export async function readGroupsAhead(db: Db, today: Day) {
  const all = await db
    .select({ group: roomGroups, booking: bookings })
    .from(roomGroups)
    .innerJoin(bookings, eq(bookings.roomGroupId, roomGroups.id))
    .where(and(eq(bookings.status, "confirmed"), sql`${bookings.endsOn} >= ${today}`))
    .orderBy(asc(bookings.startsOn));
  const found = new Map<string, { group: RoomGroup; from: Day; until: Day; rooms: number; unnamed: number }>();
  for (const { group, booking: b } of all) {
    const one = found.get(group.id) ?? { group, from: b.startsOn, until: b.endsOn, rooms: 0, unnamed: 0 };
    one.rooms++;
    if (b.endsOn > one.until) one.until = b.endsOn;
    if (isUnnamed(group, b)) one.unnamed++;
    found.set(group.id, one);
  }
  return [...found.values()];
}

/** Groups whose rooms without a name should have gone back on sale by now. */
export async function readLateGroups(db: Db, today: Day) {
  const [any] = await db
    .select({ id: roomGroups.id })
    .from(roomGroups)
    .where(lte(roomGroups.releaseOn, today))
    .limit(1);
  if (!any) return [];
  return (await readGroupsAhead(db, today)).filter(
    (g) => g.group.releaseOn && g.group.releaseOn <= today && g.unnamed > 0,
  );
}

/** Puts rooms without a name back on sale. The organiser keeps those that something was paid for. */
export async function releaseUnnamed(db: Db, id: string, who: string): Promise<number> {
  const found = await readRoomGroup(db, id);
  if (!found) return 0;
  let released = 0;
  for (const { booking: b } of found.rooms) {
    if (!isUnnamed(found.group, b) || b.paidCents !== 0 || b.extrasCents !== 0) continue;
    if (await cancelBooking({ db, stripe: null }, b.id, 0, { who, method: "card machine" })) released++;
  }
  await payTogether(db, id);
  return released;
}
