import "server-only";
import { and, asc, eq, gt, lt, lte } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings } from "@/db/schema";
import { newReference, releaseHolds, saveBooking } from "./bookings";
import type { Block } from "./dates";
import type { Room } from "./hotel";

/**
 * Hotel rooms that staff keep for someone who has not decided, without a payment. Nobody else can
 * book them until the hold ends, which it does by itself. A hold has no price and no guest profile.
 */
export type Hold = { name: string; phone: string; note: string; until: Date };

/** How long the name and phone number stay after a hold has ended, in case the guest still calls. */
const KEEP_MS = 30 * 86_400_000;

/** Keeps a room for someone. Returns the reference, or null if it is taken on any of the nights. */
export async function holdRoom(
  db: Db,
  room: Pick<Room, "roomTypeId" | "unit">,
  stay: Block,
  { until, ...who }: Hold,
  now = new Date(),
): Promise<string | null> {
  const reference = newReference();
  const saved = await saveBooking(
    db,
    {
      ...who,
      id: crypto.randomUUID(),
      reference,
      source: "staff",
      status: "on-hold",
      roomTypeId: room.roomTypeId,
      startsOn: stay.start,
      endsOn: stay.end,
      adults: 0,
      children: 0,
      email: "",
      currency: "usd",
      totalCents: 0,
      terms: "",
      heldUntil: until,
      createdAt: now,
    },
    [room.unit],
  );
  return saved ? reference : null;
}

/** False once the hold has ended, because someone else may have the room by then. */
export async function changeHold(
  db: Db,
  id: string,
  { until, ...who }: Hold,
  now = new Date(),
): Promise<boolean> {
  const saved = await db
    .update(bookings)
    .set({ ...who, heldUntil: until })
    .where(and(eq(bookings.id, id), eq(bookings.status, "on-hold"), gt(bookings.heldUntil, now)))
    .returning({ id: bookings.id });
  return saved.length > 0;
}

/** Ends a hold before its time. */
export async function endHold(db: Db, id: string, now = new Date()): Promise<boolean> {
  const ended = await db
    .update(bookings)
    .set({ heldUntil: now })
    .where(and(eq(bookings.id, id), eq(bookings.status, "on-hold")))
    .returning({ id: bookings.id });
  await releaseHolds(db, now);
  return ended.length > 0;
}

export const dropOldHolds = (db: Db, now = new Date()) =>
  db
    .delete(bookings)
    .where(
      and(eq(bookings.status, "released"), lt(bookings.heldUntil, new Date(now.getTime() - KEEP_MS))),
    );

/** Holds that end by `until`, the first to end first. */
export const holdsEnding = (db: Db, until: Date) =>
  db
    .select()
    .from(bookings)
    .where(and(eq(bookings.status, "on-hold"), lte(bookings.heldUntil, until)))
    .orderBy(asc(bookings.heldUntil));
