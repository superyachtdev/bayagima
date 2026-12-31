import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { calendarBlocks, calendarFeeds, hotelSettings } from "@/db/schema";
import {
  AIRBNB_FEED,
  claimFeed,
  describe,
  OWN_FEED,
  readOwnBlocks,
  replaceBlocks,
  syncVillaCalendar,
} from "./availability";
import { addDays, nightTaken, todayInSriLanka, type Block } from "./dates";
import type { CalendarEntry } from "./ical";
import { isFirst } from "./place";

/**
 * Host Tools is a channel manager with a direct line to Airbnb. Airbnb reads our calendar link only
 * every few hours, but Host Tools passes our taken nights on within seconds. We use it for nothing
 * else: prices stay as they are on Airbnb, and ours never leave this site.
 *
 * API: https://docs.hosttools.com/reference
 */
const API = "https://app.hosttools.com/api";
/** Reservations that Host Tools knows of. */
export const HOST_FEED = "villa-host-tools";
/** Only for when we last sent our nights, and what went wrong. It has no nights of its own. */
export const SENT_FEED = "villa-host-tools-sent";
/** Host Tools keeps about two years, and ignores later nights. */
const NIGHTS_AHEAD = 730;
/** Unchanged nights are sent again after this, in case something was changed in Host Tools itself. */
const SEND_AGAIN_MS = 30 * 60_000;

const Settings = z.object({
  on: z.boolean().default(false),
  listing: z.string().default(""),
  /** Signs what Host Tools sends us. It gives us this when we tell it our address. */
  secret: z.string().default(""),
});
export type HostSettings = z.infer<typeof Settings>;
const SETTINGS = "host-tools";
const SENT = "host-tools-sent";

const token = () => (isFirst() && process.env.HOSTTOOLS_TOKEN?.trim()) || null;
export const hasHostToken = () => token() !== null;

export async function readHostSettings(db: Db): Promise<HostSettings> {
  return Settings.parse((await readValue(db, SETTINGS)) ?? {});
}

/** Whether Host Tools runs Airbnb's calendar. Turning it off is a choice, a missing key is a fault. */
export const isHostOn = async (db: Db) => (await readHostSettings(db)).on;

async function readValue(db: Db, id: string) {
  const [row] = await db.select().from(hotelSettings).where(eq(hotelSettings.id, id));
  return row?.value;
}

const saveValue = (db: Db, id: string, value: unknown) =>
  db
    .insert(hotelSettings)
    .values({ id, value })
    .onConflictDoUpdate({ target: hotelSettings.id, set: { value } });

// ---------------------------------------------------------------- their API

/** An error that staff may read. */
export class HostToolsError extends Error {}

async function call<T>(schema: z.ZodType<T>, path: string, body?: unknown): Promise<T> {
  const key = token();
  if (!key) throw new HostToolsError("The Host Tools key is missing in Cloudflare.");
  const response = await fetch(`${API}/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authToken: key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 401) {
    throw new HostToolsError("Host Tools doesn’t accept our key. Check it, and that the plan is active.");
  }
  if (!response.ok) {
    const { message } = (await response.json().catch(() => ({}))) as { message?: unknown };
    throw new HostToolsError(
      `Host Tools answered ${response.status}${typeof message === "string" ? `: ${message.slice(0, 160)}` : ""}`,
    );
  }
  const answer = schema.safeParse(await response.json().catch(() => null));
  if (!answer.success) throw new HostToolsError("Host Tools sent an answer we don’t understand.");
  return answer.data;
}

const Done = z.object({ success: z.literal(true) });
const Listing = z.object({
  _id: z.string().regex(/^[\w-]+$/),
  name: z.string().default(""),
  timeZone: z.string().optional(),
  syncAvailability: z.boolean().default(false),
  syncPricing: z.boolean().default(false),
  channels: z.object({ Airbnb: z.object({ id: z.coerce.string() }).optional() }).default({}),
});
export type HostListing = z.infer<typeof Listing>;

/** The listings in the Host Tools account that are on Airbnb. */
export async function readHostListings(): Promise<HostListing[]> {
  const { listings } = await call(z.object({ listings: z.array(Listing) }), "getListings");
  return listings.filter((l) => l.channels.Airbnb);
}

const Reservations = z.object({
  reservations: z.array(
    z.object({ status: z.string(), startDate: z.string().optional(), endDate: z.string().optional() }),
  ),
});

async function fetchReservations(listing: HostListing, now: Date): Promise<CalendarEntry[]> {
  const today = todayInSriLanka(now);
  const { reservations } = await call(
    Reservations,
    `getReservations/${listing._id}/${today}/${addDays(today, NIGHTS_AHEAD)}`,
  );
  // They send midnight at the villa, written in UTC, which is still the day before there.
  const days = new Intl.DateTimeFormat("en-CA", { timeZone: listing.timeZone ?? "Asia/Colombo" });
  return reservations
    .filter((r) => r.status === "accepted" || r.status === "pending")
    .map((r) => {
      // Skipping one would show its nights as free.
      if (!r.startDate || !r.endDate) throw new HostToolsError("Host Tools sent a stay without dates.");
      return {
        start: days.format(new Date(r.startDate)),
        end: days.format(new Date(r.endDate)),
        // A request that waits for an answer closes the nights, but nobody has them yet.
        reserved: r.status === "accepted",
      };
    })
    .filter((r) => r.start < r.end);
}

// ---------------------------------------------------------------- reading reservations

/** Copies the reservations, unless that was tried less than `maxAgeMs` ago. */
export async function readHostReservations(db: Db, now: Date, maxAgeMs: number): Promise<void> {
  const settings = await readHostSettings(db);
  if (!settings.on || !(await claimFeed(db, HOST_FEED, now, maxAgeMs))) return;
  try {
    const listing = (await readHostListings()).find((l) => l._id === settings.listing);
    if (!listing) throw new HostToolsError("The villa is no longer connected to Airbnb in Host Tools.");
    await replaceBlocks(db, HOST_FEED, await fetchReservations(listing, now), now);
    if (!listing.syncAvailability || listing.syncPricing) {
      throw new HostToolsError(
        "The switches were changed in Host Tools. There, turn Sync Availability on and Sync Pricing off for the villa.",
      );
    }
  } catch (error) {
    await noteError(db, HOST_FEED, error);
  }
}

async function noteError(db: Db, feed: string, error: unknown) {
  const lastError = describe(error);
  console.error("Host Tools:", lastError);
  await db.update(calendarFeeds).set({ lastError }).where(eq(calendarFeeds.id, feed));
}

// ---------------------------------------------------------------- sending nights

async function whatToSend(db: Db, now: Date) {
  const own = await readOwnBlocks(db, now);
  const today = todayInSriLanka(now);
  return Array.from({ length: NIGHTS_AHEAD }, (_, i) => {
    const date = addDays(today, i);
    return { date, blocked: nightTaken(own, date) };
  });
}

async function send(db: Db, { listing }: HostSettings, now: Date, onlyChanges: boolean) {
  // Again if a booking came in meanwhile. Otherwise an older list could be the last to arrive.
  for (let tries = 0; tries < 3; tries++) {
    const nights = await whatToSend(db, now);
    const text = JSON.stringify(nights);
    if (onlyChanges && text === (await readValue(db, SENT))) return;
    await call(Done, `setCalendar/${listing}`, { prices: nights });
    await saveValue(db, SENT, text);
    onlyChanges = true;
  }
}

/**
 * Sends the villa's taken nights, if the link is on. Call it after anything that changes them.
 * It never throws, because what changed is already saved here. The timer tries again.
 */
export async function tellHostTools(db: Db, now = new Date(), onlyChanges = false): Promise<void> {
  try {
    const settings = await readHostSettings(db);
    if (!settings.on) return;
    await db.insert(calendarFeeds).values({ id: SENT_FEED }).onConflictDoNothing();
    await db.update(calendarFeeds).set({ lastAttemptAt: now }).where(eq(calendarFeeds.id, SENT_FEED));
    await send(db, settings, now, onlyChanges);
    await db
      .update(calendarFeeds)
      .set({ lastSuccessAt: now, lastError: null })
      .where(eq(calendarFeeds.id, SENT_FEED));
  } catch (error) {
    await noteError(db, SENT_FEED, error).catch(() => {});
  }
}

/** Every five minutes: sends what has changed, and everything now and then. */
export async function tellHostToolsOnTimer(db: Db, now = new Date()): Promise<void> {
  if (!(await isHostOn(db))) return;
  // The time of the last full send is kept apart, since a look that finds no changes counts too.
  const key = `${SENT}-at`;
  const last = Number((await readValue(db, key)) ?? 0);
  const everything = now.getTime() - last >= SEND_AGAIN_MS;
  await tellHostTools(db, now, !everything);
  if (everything) await saveValue(db, key, now.getTime());
}

// ---------------------------------------------------------------- the switch

/**
 * Hands Airbnb's calendar over to Host Tools. From then on Host Tools opens nights that were only
 * closed on Airbnb itself, so those are copied here first. Nothing on Airbnb changes until the very
 * last step, and any doubt before it stops the whole thing.
 */
export async function turnHostToolsOn(
  db: Db,
  listingId: string,
  siteUrl: string,
  airbnbUrl: string | undefined,
  now = new Date(),
): Promise<{ copied: number }> {
  const listing = (await readHostListings()).find((l) => l._id === listingId);
  if (!listing) throw new HostToolsError("That listing isn’t connected to Airbnb in Host Tools.");
  await syncVillaCalendar(db, airbnbUrl, now, 0);
  const [[feed], airbnb] = await Promise.all([
    db.select().from(calendarFeeds).where(eq(calendarFeeds.id, AIRBNB_FEED)),
    db
      .select()
      .from(calendarBlocks)
      .where(and(eq(calendarBlocks.feedId, AIRBNB_FEED), gt(calendarBlocks.endsOn, todayInSriLanka(now)))),
  ]);
  if (feed?.lastSuccessAt?.getTime() !== now.getTime()) {
    throw new HostToolsError("We couldn’t read Airbnb’s calendar just now. Try again in a minute.");
  }

  const stays = await fetchReservations(listing, now);
  const today = todayInSriLanka(now);
  const nightsOf = ({ startsOn, endsOn }: { startsOn: string; endsOn: string }) => {
    const nights = [];
    for (let d = startsOn < today ? today : startsOn; d < endsOn; d = addDays(d, 1)) nights.push(d);
    return nights;
  };
  const accepted = stays.filter((s) => s.reserved);
  const missing = airbnb
    .filter((b) => b.reserved)
    .flatMap(nightsOf)
    .find((night) => !nightTaken(accepted, night));
  if (missing) {
    throw new HostToolsError(
      `Host Tools doesn’t have the Airbnb booking on ${missing} yet. Wait until its calendar shows it, then try again.`,
    );
  }
  const known = [...stays, ...(await readOwnBlocks(db, now))];
  const closed = airbnb
    .filter((b) => !b.reserved)
    .flatMap(nightsOf)
    .filter((night) => !nightTaken(known, night));
  const copies = joinNights(closed);

  const { secret } = await call(
    Done.extend({ secret: z.string().min(1) }),
    "setWebhook",
    { url: `${siteUrl}/host-tools` },
  );
  if (copies.length > 0) {
    await db.insert(calendarFeeds).values({ id: OWN_FEED }).onConflictDoNothing();
    // One statement each, because D1 limits how many values one may hold.
    const [first, ...rest] = copies.map((c) =>
      db.insert(calendarBlocks).values({ feedId: OWN_FEED, startsOn: c.start, endsOn: c.end }),
    );
    await db.batch([first, ...rest]);
  }

  const settings: HostSettings = { on: true, listing: listingId, secret };
  // The nights go first, so that Airbnb never sees a calendar without them.
  await send(db, settings, now, false);
  // Saved before the switch. If the switch then fails, we take it back.
  await saveValue(db, SETTINGS, settings);
  try {
    await call(Done, `setListing/${listingId}`, {
      syncPricing: false,
      syncAvailability: true,
    });
  } catch (error) {
    await saveValue(db, SETTINGS, { ...settings, on: false });
    throw error;
  }
  await readHostReservations(db, now, 0);
  await tellHostTools(db, now);
  return { copied: copies.length };
}

/** Airbnb keeps the nights it has. It reads our link again once someone adds it there. */
export async function turnHostToolsOff(db: Db): Promise<void> {
  const settings = await readHostSettings(db);
  if (!settings.on) return;
  await call(Done, `setListing/${settings.listing}`, { syncPricing: false, syncAvailability: false });
  await saveValue(db, SETTINGS, { ...settings, on: false });
  await db.delete(calendarBlocks).where(eq(calendarBlocks.feedId, HOST_FEED));
}

/** Sorted nights as periods. */
function joinNights(nights: string[]): Block[] {
  const blocks: Block[] = [];
  for (const night of [...new Set(nights)].sort()) {
    const last = blocks.at(-1);
    if (last?.end === night) last.end = addDays(night, 1);
    else blocks.push({ start: night, end: addDays(night, 1) });
  }
  return blocks;
}

// ---------------------------------------------------------------- their messages to us

/** Checks that a message comes from Host Tools, and from the last five minutes. */
export async function isFromHostTools(
  secret: string,
  body: string,
  header: string | null,
  now = new Date(),
): Promise<boolean> {
  const parts = new Map(
    (header ?? "").split(",").map((p) => p.trim().split("=", 2) as [string, string]),
  );
  const at = parts.get("t") ?? "";
  const signature = parts.get("v1") ?? "";
  if (!secret || !/^\d+$/.test(at) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(at)) > 300) return false;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  // This compares in constant time.
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16)),
    text.encode(`${at}.${body}`),
  );
}
