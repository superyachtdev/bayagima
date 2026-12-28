import "server-only";
import { and, asc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { calendarBlocks, calendarFeeds } from "@/db/schema";
import { todayInSriLanka, type Block } from "./dates";
import { parseCalendar } from "./ical";

const FEED = "villa-airbnb";
/** Nights we block ourselves. Only these go to Airbnb, never the ones that came from it. */
const OWN = "villa-own";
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
 * Copies Airbnb's calendar into the database, at most once every ten minutes.
 * If Airbnb cannot be read, the last good copy stays in place.
 */
export async function syncVillaCalendar(
  db: Db,
  url: string | undefined,
  now = new Date(),
): Promise<void> {
  if (!url) return;

  await db.insert(calendarFeeds).values({ id: FEED }).onConflictDoNothing();
  // Whoever updates this row first does the work. Other visitors carry on.
  const claimed = await db
    .update(calendarFeeds)
    .set({ lastAttemptAt: now })
    .where(
      and(
        eq(calendarFeeds.id, FEED),
        or(
          isNull(calendarFeeds.lastAttemptAt),
          lt(calendarFeeds.lastAttemptAt, new Date(now.getTime() - REFRESH_AFTER_MS)),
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
      db.delete(calendarBlocks).where(eq(calendarBlocks.feedId, FEED)),
      ...blocks.map((b) =>
        db.insert(calendarBlocks).values({ feedId: FEED, startsOn: b.start, endsOn: b.end }),
      ),
      db
        .update(calendarFeeds)
        .set({ lastSuccessAt: now, lastError: null })
        .where(eq(calendarFeeds.id, FEED)),
    ]);
  } catch (error) {
    const lastError = describe(error);
    console.error("Airbnb calendar sync failed:", lastError);
    await db.update(calendarFeeds).set({ lastError }).where(eq(calendarFeeds.id, FEED));
  }
}

export async function readAvailability(db: Db, now = new Date()): Promise<Availability> {
  const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, FEED));
  if (!feed?.lastSuccessAt) return { confirmed: false, blocks: [] };

  const blocks = await readBlocks(db, [FEED, OWN], now);
  return {
    confirmed: now.getTime() - feed.lastSuccessAt.getTime() < TRUSTED_FOR_MS,
    blocks,
  };
}

/** The nights Airbnb should block because of us. */
export function readOwnBlocks(db: Db, now = new Date()): Promise<Block[]> {
  return readBlocks(db, [OWN], now);
}

function readBlocks(db: Db, feeds: string[], now: Date): Promise<Block[]> {
  return db
    .select({ start: calendarBlocks.startsOn, end: calendarBlocks.endsOn })
    .from(calendarBlocks)
    .where(
      and(inArray(calendarBlocks.feedId, feeds), gt(calendarBlocks.endsOn, todayInSriLanka(now))),
    )
    .orderBy(asc(calendarBlocks.startsOn));
}

/** A short reason for the log. The calendar link is private, so it must never appear in one. */
function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unknown error";
  return message.replace(/https?:\/\/\S+/g, "[link]").slice(0, 200);
}
