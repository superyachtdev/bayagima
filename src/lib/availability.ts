import "server-only";
import { and, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { bookings, calendarBlocks, calendarFeeds } from "@/db/schema";
import { todayInSriLanka, type Block } from "./dates";
import { parseCalendar } from "./ical";

/** The room type that this calendar belongs to. */
export const VILLA = "villa";
export const AIRBNB_FEED = "villa-airbnb";
/** Nights we block ourselves. */
export const OWN_FEED = "villa-own";
const REFRESH_AFTER_MS = 10 * 60_000;
const TRUSTED_FOR_MS = 24 * 60 * 60_000;

/** `confirmed` is false when the calendar was never read, or not for a day. */
export type Availability = { confirmed: boolean; blocks: Block[] };

export async function getVillaAvailability(): Promise<Availability> {
  try {
    const db = getDb();
    await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);
    return await readAvailability(db);
  } catch (error) {
    console.error("Villa calendar unavailable:", describe(error));
    return { confirmed: false, blocks: [] };
  }
}

/**
 * Copies Airbnb's calendar into the database, unless that was tried less than `maxAgeMs` ago.
 * If Airbnb cannot be read, the last good copy stays in place.
 */
export async function syncVillaCalendar(
  db: Db,
  url: string | undefined,
  now = new Date(),
  maxAgeMs = REFRESH_AFTER_MS,
): Promise<void> {
  if (!url) return;

  await db.insert(calendarFeeds).values({ id: AIRBNB_FEED }).onConflictDoNothing();
  // Whoever updates this row first does the work. Other visitors carry on.
  const claimed = await db
    .update(calendarFeeds)
    .set({ lastAttemptAt: now })
    .where(
      and(
        eq(calendarFeeds.id, AIRBNB_FEED),
        or(
          isNull(calendarFeeds.lastAttemptAt),
          lt(calendarFeeds.lastAttemptAt, new Date(now.getTime() - maxAgeMs)),
        ),
      ),
    )
    .returning({ id: calendarFeeds.id });
  if (claimed.length === 0) return;

  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) throw new Error(`Airbnb answered ${response.status}`);
    const blocks = parseCalendar(await response.text());

    // A batch is one transaction: guests see the old calendar or the new one, never half of each.
    await db.batch([
      db.delete(calendarBlocks).where(eq(calendarBlocks.feedId, AIRBNB_FEED)),
      // One statement however full the calendar is, because D1 limits how many a visit may run.
      db.insert(calendarBlocks).select(sql`
        select null, ${AIRBNB_FEED}, value ->> 'start', value ->> 'end', value ->> 'reserved'
        from json_each(${JSON.stringify(blocks)})`),
      db
        .update(calendarFeeds)
        .set({ lastSuccessAt: now, lastError: null })
        .where(eq(calendarFeeds.id, AIRBNB_FEED)),
    ]);
  } catch (error) {
    const lastError = describe(error);
    console.error("Airbnb calendar sync failed:", lastError);
    await db.update(calendarFeeds).set({ lastError }).where(eq(calendarFeeds.id, AIRBNB_FEED));
  }
}

/** Every night a guest cannot book: taken on Airbnb, taken here, or blocked by us. */
export async function readAvailability(db: Db, now = new Date()): Promise<Availability> {
  const [feeds, taken, booked] = await Promise.all([
    db.select().from(calendarFeeds).where(eq(calendarFeeds.id, AIRBNB_FEED)),
    readBlocks(db, [AIRBNB_FEED, OWN_FEED], now),
    readBooked(db, ["held", "confirmed"], now),
  ]);
  const readAt = feeds[0]?.lastSuccessAt;
  return {
    confirmed: !!readAt && now.getTime() - readAt.getTime() < TRUSTED_FOR_MS,
    blocks: byStart([...taken, ...booked]),
  };
}

/**
 * The nights Airbnb should block because of us, never the ones that came from it. Dates held for
 * an unfinished payment stay out: Airbnb looks so rarely that it would keep them for hours.
 */
export async function readOwnBlocks(db: Db, now = new Date()): Promise<Block[]> {
  const [blocked, booked] = await Promise.all([
    readBlocks(db, [OWN_FEED], now),
    readBooked(db, ["confirmed"], now),
  ]);
  return byStart([...blocked, ...booked]);
}

const byStart = (blocks: Block[]) => blocks.sort((a, b) => (a.start < b.start ? -1 : 1));

function readBooked(
  db: Db,
  statuses: (typeof bookings.$inferSelect)["status"][],
  now: Date,
): Promise<Block[]> {
  return db
    .select({ start: bookings.startsOn, end: bookings.endsOn })
    .from(bookings)
    .where(
      and(
        eq(bookings.roomTypeId, VILLA),
        inArray(bookings.status, statuses),
        gt(bookings.endsOn, todayInSriLanka(now)),
      ),
    );
}

function readBlocks(db: Db, feeds: string[], now: Date): Promise<Block[]> {
  return db
    .select({ start: calendarBlocks.startsOn, end: calendarBlocks.endsOn })
    .from(calendarBlocks)
    .where(
      and(inArray(calendarBlocks.feedId, feeds), gt(calendarBlocks.endsOn, todayInSriLanka(now))),
    );
}

/** A short reason for the log. The calendar link is private, so it must never appear in one. */
export function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unknown error";
  return message.replace(/https?:\/\/\S+/g, "[link]").slice(0, 200);
}
