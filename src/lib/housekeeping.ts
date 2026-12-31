import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  bookingNights,
  bookings,
  cleanings,
  photos,
  repairPhotos,
  repairs,
  rooms,
  roomTypes,
  staff,
} from "@/db/schema";
import { addDays, type Day } from "./dates";
import { HOTEL, type Room } from "./hotel";

export type RoomToday = {
  room: Room;
  type: string;
  /** What the room is like now. A guest's room needs cleaning again each day. */
  cleaning: Room["cleaning"];
  cleaner: string | null;
  /** Someone slept here and has not checked out. */
  hasGuest: boolean;
  leavesToday: boolean;
  arrivesToday: boolean;
  closed: boolean;
  repairs: number;
};

/** All rooms as housekeeping needs them, without a word about who the guests are. */
export async function readRoomsToday(db: Db, today: Day): Promise<RoomToday[]> {
  // Not a batch, because that mixes up columns that have the same name in two tables.
  const [all, nights, broken] = await Promise.all([
    db
      .select({ room: rooms, type: roomTypes.name, cleaner: staff.name })
      .from(rooms)
      .innerJoin(roomTypes, and(eq(roomTypes.id, rooms.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
      .leftJoin(staff, eq(staff.id, rooms.cleanerId))
      .where(eq(rooms.active, true))
      .orderBy(asc(rooms.id)),
    db
      .select({ night: bookingNights, booking: bookings })
      .from(bookingNights)
      .innerJoin(bookings, eq(bookings.id, bookingNights.bookingId))
      .where(inArray(bookingNights.night, [addDays(today, -1), today])),
    db
      .select({ roomId: repairs.roomId, count: sql<number>`count(*)` })
      .from(repairs)
      .where(and(isNull(repairs.fixedAt), isNotNull(repairs.roomId)))
      .groupBy(repairs.roomId),
  ]);
  return all.map(({ room, type, cleaner }) => {
    const bookingOn = (night: Day) =>
      nights.find(
        (n) =>
          n.night.night === night &&
          n.night.roomTypeId === room.roomTypeId &&
          n.night.unit === room.unit,
      )?.booking;
    const last = bookingOn(addDays(today, -1));
    const next = bookingOn(today);
    const hasGuest = !!last?.arrivedAt && !last.leftAt;
    const leaves = hasGuest && last.id !== next?.id;
    const slept = hasGuest && (room.cleanedOn ?? "") < today;
    return {
      room,
      type,
      cleaner,
      cleaning: slept ? "dirty" : room.cleaning,
      hasGuest,
      leavesToday: leaves,
      arrivesToday: !!next && next.id !== last?.id && next.status === "confirmed" && !next.leftAt,
      closed: next?.status === "closed",
      repairs: broken.find((b) => b.roomId === room.id)?.count ?? 0,
    };
  });
}

export async function setCleaning(
  db: Db,
  roomId: number,
  cleaning: Room["cleaning"],
  today: Day,
): Promise<void> {
  await db
    .update(rooms)
    .set({ cleaning, ...(cleaning === "dirty" ? {} : { cleanedOn: today }) })
    .where(eq(rooms.id, roomId));
}

export async function setCleaner(db: Db, roomId: number, staffId: number | null): Promise<void> {
  await db.update(rooms).set({ cleanerId: staffId }).where(eq(rooms.id, roomId));
}

// ---------------------------------------------------------------- repairs

/** D1 takes rows of up to 2 MB. The browser makes photos much smaller than this. */
export const LARGEST_PHOTO = 700_000;

export const isJpeg = (bytes: Uint8Array) =>
  bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

export async function reportFault(
  db: Db,
  fault: { roomId: number | null; what: string; urgent: boolean; who: string; photo: Buffer | null },
  now = new Date(),
): Promise<void> {
  const { photo, ...rest } = fault;
  const [{ id }] = await db
    .insert(repairs)
    .values({ ...rest, at: now })
    .returning({ id: repairs.id });
  if (photo) await db.insert(repairPhotos).values({ repairId: id, jpeg: photo });
}

/** Marks a fault as fixed, or as open again. */
export async function setFixed(db: Db, id: number, who: string | null, now = new Date()) {
  await db
    .update(repairs)
    .set({ fixedAt: who === null ? null : now, fixedBy: who })
    .where(eq(repairs.id, id));
}

export async function readRepairs(db: Db) {
  const list = (isOpen: boolean) =>
    db
      .select({ repair: repairs, room: rooms.name, photo: isNotNull(repairPhotos.repairId) })
      .from(repairs)
      .leftJoin(rooms, eq(rooms.id, repairs.roomId))
      .leftJoin(repairPhotos, eq(repairPhotos.repairId, repairs.id))
      .where(isOpen ? isNull(repairs.fixedAt) : isNotNull(repairs.fixedAt));
  const [open, fixed] = await db.batch([
    list(true).orderBy(desc(repairs.urgent), asc(repairs.id)),
    list(false).orderBy(desc(repairs.fixedAt)).limit(20),
  ]);
  return { open, fixed };
}

export async function readPhoto(db: Db, repairId: number): Promise<Buffer | null> {
  const [row] = await db
    .select({ jpeg: repairPhotos.jpeg })
    .from(repairPhotos)
    .where(eq(repairPhotos.repairId, repairId));
  return row?.jpeg ?? null;
}

// ---------------------------------------------------------------- the checklist

/** What to do in a room today, from the lists in the settings. */
export const listFor = (
  s: { cleanLeaving: string[]; cleanStaying: string[] },
  r: Pick<RoomToday, "hasGuest" | "leavesToday">,
) => (r.hasGuest && !r.leavesToday ? s.cleanStaying : s.cleanLeaving);

/** Marks a room as cleaned with its checklist. Returns the id, for a photo that goes with it. */
export async function cleanWithList(
  db: Db,
  roomId: number,
  ticked: string[],
  who: string,
  today: Day,
  now = new Date(),
): Promise<number> {
  const [[row]] = await db.batch([
    db.insert(cleanings).values({ roomId, at: now, who, ticked }).returning({ id: cleanings.id }),
    db.update(rooms).set({ cleaning: "clean", cleanedOn: today }).where(eq(rooms.id, roomId)),
  ]);
  return row.id;
}

/** The last cleaning of each room that was done with the list, for whoever checks it. */
export async function readCleanings(db: Db, since: Date) {
  const rows = await db
    .select({
      cleaning: cleanings,
      photo: sql<number | null>`(select ${photos.id} from ${photos}
        where ${photos.kind} = 'cleaning' and ${photos.ref} = cast(${cleanings.id} as text) limit 1)`,
    })
    .from(cleanings)
    .where(gte(cleanings.at, since))
    .orderBy(asc(cleanings.id));
  return new Map(rows.map((r) => [r.cleaning.roomId, r]));
}

/**
 * Shares today's dirty rooms out between cleaners. A room whose guest leaves is twice the work of
 * one whose guest stays, and rooms next to each other go to the same person.
 */
export function shareOut(
  all: Pick<RoomToday, "room" | "cleaning" | "closed" | "hasGuest" | "leavesToday">[],
  cleaners: number[],
): { roomId: number; cleanerId: number }[] {
  const dirty = all.filter((r) => r.cleaning === "dirty" && !r.closed);
  if (cleaners.length === 0) return [];
  const workOf = (r: (typeof dirty)[number]) => (r.hasGuest && !r.leavesToday ? 1 : 2);
  const total = dirty.reduce((sum, r) => sum + workOf(r), 0);
  let before = 0;
  return dirty.map((r) => {
    // The middle of the room's own work decides, so nobody is left without any.
    const at = before + workOf(r) / 2;
    before += workOf(r);
    const i = Math.min(Math.floor((at / total) * cleaners.length), cleaners.length - 1);
    return { roomId: r.room.id, cleanerId: cleaners[i] };
  });
}

export async function assignRooms(db: Db, shares: { roomId: number; cleanerId: number }[]) {
  const [first, ...rest] = shares.map((s) =>
    db.update(rooms).set({ cleanerId: s.cleanerId }).where(eq(rooms.id, s.roomId)),
  );
  if (first) await db.batch([first, ...rest]);
}
