import "server-only";
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { ratePeriods, roomTypes } from "@/db/schema";
import type { Day } from "./dates";
import type { Rates } from "./rates";

export type RoomType = typeof roomTypes.$inferSelect;

export async function readRoomType(db: Db, id: string): Promise<{ room: RoomType; rates: Rates }> {
  const [[room], periods] = await db.batch([
    db.select().from(roomTypes).where(eq(roomTypes.id, id)),
    db
      .select()
      .from(ratePeriods)
      .where(eq(ratePeriods.roomTypeId, id))
      .orderBy(ratePeriods.startsOn),
  ]);
  if (!room) throw new Error("No such room type");
  return { room, rates: ratesOf(room, periods) };
}

/** Every room type of a place, with the cheapest first. */
export async function readRoomTypes(db: Db, propertyId: string) {
  const [types, periods] = await db.batch([
    db
      .select()
      .from(roomTypes)
      .where(eq(roomTypes.propertyId, propertyId))
      .orderBy(roomTypes.offPeakCents, roomTypes.id),
    db
      .select({ period: ratePeriods })
      .from(ratePeriods)
      .innerJoin(roomTypes, eq(roomTypes.id, ratePeriods.roomTypeId))
      .where(eq(roomTypes.propertyId, propertyId))
      .orderBy(ratePeriods.startsOn),
  ]);
  return types.map((room) => ({
    room,
    rates: ratesOf(
      room,
      periods.map((p) => p.period).filter((p) => p.roomTypeId === room.id),
    ),
  }));
}

/** The ids of all room types in the same place, this one included. */
export async function typesLike(db: Db, room: RoomType): Promise<string[]> {
  const types = await db
    .select({ id: roomTypes.id })
    .from(roomTypes)
    .where(eq(roomTypes.propertyId, room.propertyId));
  return types.map((type) => type.id);
}

function ratesOf(room: RoomType, periods: (typeof ratePeriods.$inferSelect)[]): Rates {
  return {
    currency: room.currency,
    nightlyCents: room.offPeakCents,
    cleaningCents: room.cleaningCents,
    minNights: room.minNights,
    noticeDays: room.noticeDays,
    longStay:
      room.longStayNights > 0 && room.longStayPercent > 0
        ? { nights: room.longStayNights, percent: room.longStayPercent }
        : null,
    periods: periods.map((p) => ({
      start: p.startsOn,
      end: p.endsOn,
      rate: p.rate,
      nightlyCents: p.nightlyCents ?? room.peakCents,
      minNights: p.minNights,
    })),
  };
}

export type RoomTypeSettings = Partial<Omit<RoomType, "id" | "propertyId">>;

export async function saveRoomType(db: Db, id: string, settings: RoomTypeSettings): Promise<void> {
  await db.update(roomTypes).set(settings).where(eq(roomTypes.id, id));
}

/** `off-peak` clears what the nights were marked as before. `end` is the morning after the last one. */
export type Mark = { start: Day; end: Day; minNights: number } & (
  | { rate: "off-peak" | "peak" }
  | { rate: "own"; nightlyCents: number }
);

/** Marks nights, whatever they were marked as before. Bookings already made keep their price. */
export async function markNights(db: Db, roomTypeId: string, mark: Mark): Promise<void> {
  const touched = await db
    .select()
    .from(ratePeriods)
    .where(
      and(
        eq(ratePeriods.roomTypeId, roomTypeId),
        lt(ratePeriods.startsOn, mark.end),
        gt(ratePeriods.endsOn, mark.start),
      ),
    );
  // A period that sticks out on either side keeps that part.
  const rest = touched.flatMap((p) => {
    const keep = { ...p, id: undefined };
    return [
      { ...keep, endsOn: mark.start },
      { ...keep, startsOn: mark.end },
    ].filter((part) => part.startsOn < part.endsOn);
  });
  const marked =
    mark.rate === "off-peak"
      ? []
      : [
          {
            roomTypeId,
            startsOn: mark.start,
            endsOn: mark.end,
            rate: mark.rate,
            nightlyCents: mark.rate === "own" ? mark.nightlyCents : null,
            minNights: mark.minNights,
          },
        ];
  await db.batch([
    db.delete(ratePeriods).where(
      inArray(
        ratePeriods.id,
        touched.map((p) => p.id),
      ),
    ),
    ...[...rest, ...marked].map((period) => db.insert(ratePeriods).values(period)),
  ]);
}
