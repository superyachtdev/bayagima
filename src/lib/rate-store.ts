import "server-only";
import { and, asc, eq, gt, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { extras, properties, ratePeriods, ratePlans, roomTypes } from "@/db/schema";
import { addDays, type Block, type Day } from "./dates";
import { HOTEL } from "./hotel";
import { readSettings } from "./hotel-settings";
import { rateOf, type Rates } from "./rates";

export type RoomType = typeof roomTypes.$inferSelect;

type Place = typeof properties.$inferSelect;

/** The hotel's invoices take the service charge out of the total again, so both must be the same. */
const servicePercentOf = async (db: Db, place: Place) =>
  place.id === HOTEL ? (await readSettings(db)).service : place.servicePercent;

export async function readRoomType(db: Db, id: string): Promise<{ room: RoomType; rates: Rates }> {
  // Not one joined query: in a batch, D1 mixes up columns that have the same name in both tables.
  const placeId = db.select({ id: roomTypes.propertyId }).from(roomTypes).where(eq(roomTypes.id, id));
  const [[room], [place], periods] = await db.batch([
    db.select().from(roomTypes).where(eq(roomTypes.id, id)),
    db.select().from(properties).where(inArray(properties.id, placeId)),
    db
      .select()
      .from(ratePeriods)
      .where(eq(ratePeriods.roomTypeId, id))
      .orderBy(ratePeriods.startsOn),
  ]);
  if (!room) throw new Error("No such room type");
  return { room, rates: ratesOf(room, place, await servicePercentOf(db, place), periods) };
}

/** Every room type of a place, with the cheapest first. */
export async function readRoomTypes(db: Db, propertyId: string) {
  const [[place], types, periods] = await db.batch([
    db.select().from(properties).where(eq(properties.id, propertyId)),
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
  const servicePercent = await servicePercentOf(db, place);
  return types.map((room) => ({
    room,
    rates: ratesOf(
      room,
      place,
      servicePercent,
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

function ratesOf(
  room: RoomType,
  place: Place,
  servicePercent: number,
  periods: (typeof ratePeriods.$inferSelect)[],
): Rates {
  return {
    currency: room.currency,
    offPeakCents: room.offPeakCents,
    peakCents: room.peakCents,
    offPeak: { from: place.offPeakFrom, until: place.offPeakUntil },
    servicePercent,
    cleaningCents: room.cleaningCents,
    minNights: room.minNights,
    noticeDays: room.noticeDays,
    longStay:
      room.longStayNights > 0 && room.longStayPercent > 0
        ? { nights: room.longStayNights, percent: room.longStayPercent }
        : null,
    lastMinute:
      room.lastMinutePercent > 0
        ? { days: room.lastMinuteDays, percent: room.lastMinutePercent }
        : null,
    extraGuests:
      room.includedGuests > 0
        ? {
            included: room.includedGuests,
            adultCents: room.extraAdultCents,
            childCents: room.extraChildCents,
          }
        : null,
    periods: periods.map((p) => ({
      start: p.startsOn,
      end: p.endsOn,
      rate: p.rate,
      nightlyCents: p.nightlyCents ?? (p.rate === "peak" ? room.peakCents : room.offPeakCents),
      minNights: p.minNights,
    })),
  };
}

/** The other ways to book a hotel room, as guests see them. */
export const readPlans = (db: Db) =>
  db.select().from(ratePlans).where(eq(ratePlans.active, true)).orderBy(asc(ratePlans.id));

/** What guests can add while they book. */
export const readOnlineExtras = (db: Db) =>
  db
    .select()
    .from(extras)
    .where(and(eq(extras.active, true), eq(extras.online, true)))
    .orderBy(asc(extras.kind), asc(extras.name));

export type RoomTypeSettings = Partial<Omit<RoomType, "id" | "propertyId">>;

export async function saveRoomType(db: Db, id: string, settings: RoomTypeSettings): Promise<void> {
  await db.update(roomTypes).set(settings).where(eq(roomTypes.id, id));
}

/** For the season, and for ending the villa's old service fee. */
export async function savePlace(
  db: Db,
  id: string,
  settings: Partial<Pick<Place, "offPeakFrom" | "offPeakUntil" | "servicePercent">>,
): Promise<void> {
  await db.update(properties).set(settings).where(eq(properties.id, id));
}

/** `season` takes off what the nights were marked as before. `end` is the morning after the last one. */
export type Mark = { start: Day; end: Day; minNights: number } & (
  | { rate: "season" | "off-peak" | "peak" }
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
    mark.rate === "season"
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

/** Gives nights a price of their own. Each keeps the shortest stay it had. */
export async function priceNights(
  db: Db,
  roomTypeId: string,
  { start, end }: Block,
  nightlyCents: number,
): Promise<void> {
  const { rates } = await readRoomType(db, roomTypeId);
  for (let from = start; from < end; ) {
    const { minNights } = rateOf(rates, from);
    let until = addDays(from, 1);
    while (until < end && rateOf(rates, until).minNights === minNights) until = addDays(until, 1);
    await markNights(db, roomTypeId, { start: from, end: until, minNights, rate: "own", nightlyCents });
    from = until;
  }
}
