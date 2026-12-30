import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { calendarBlocks, calendarFeeds, hotelSettings } from "@/db/schema";
import { OWN_FEED, readAvailability, syncVillaCalendar } from "@/lib/availability";
import {
  HOST_FEED,
  isFromHostTools,
  isHostOn,
  SENT_FEED,
  tellHostTools,
  tellHostToolsOnTimer,
  turnHostToolsOff,
  turnHostToolsOn,
} from "@/lib/host-tools";
import { readVillaNights } from "@/lib/villa";

const NOW = new Date("2027-01-01T06:00:00Z");
const TODAY = "2027-01-01";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const LINK = "https://airbnb.example/1.ics";

type Night = { date: string; blocked: boolean };
type Stay = { status: string; startDate: string; endDate: string };
/** A stand-in for Host Tools, and for Airbnb's own calendar link. */
let airbnb: [string, string, string][];
let stays: Stay[];
let calls: { path: string; body: unknown }[];
let sent: Night[];
let listing: Record<string, unknown>;
let broken: string | null;

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

/** Midnight in Sri Lanka, as Host Tools writes it. */
const midnight = (day: string) => new Date(`${day}T00:00:00+05:30`).toISOString();
const stay = (start: string, end: string, status = "accepted"): Stay => ({
  status,
  startDate: midnight(start),
  endDate: midnight(end),
});

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.batch([
    db.delete(calendarBlocks),
    db.delete(hotelSettings),
    db.update(calendarFeeds).set({ lastAttemptAt: null, lastSuccessAt: null, lastError: null }),
  ]);
  vi.stubEnv("HOSTTOOLS_TOKEN", "key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  airbnb = [];
  stays = [];
  calls = [];
  sent = [];
  broken = null;
  listing = {
    _id: "abc123",
    name: "Bayagima",
    timeZone: "Asia/Colombo",
    syncAvailability: false,
    syncPricing: false,
    channels: { Airbnb: { id: "47848874" } },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === LINK) {
      const events = airbnb.flatMap(([start, end, summary]) => [
        "BEGIN:VEVENT",
        `DTSTART;VALUE=DATE:${start.replaceAll("-", "")}`,
        `DTEND;VALUE=DATE:${end.replaceAll("-", "")}`,
        `SUMMARY:${summary}`,
        "END:VEVENT",
      ]);
      return new Response(["BEGIN:VCALENDAR", ...events, "END:VCALENDAR"].join("\r\n"));
    }
    expect(new Headers(init?.headers).get("authToken")).toBe("key");
    const path = url.replace("https://app.hosttools.com/api/", "");
    const name = path.split("/")[0];
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (broken === name) {
      return Response.json({ status: "error", message: "Not now" }, { status: 400 });
    }
    if (name === "getListings") return Response.json({ listings: [listing], userID: "u" });
    if (name === "getReservations") return Response.json({ reservations: stays, userID: "u" });
    if (name === "setWebhook") return Response.json({ success: true, secret: "whsec_1" });
    if (name === "setCalendar") sent = body.prices;
    if (name === "setListing") Object.assign(listing, body);
    return Response.json({ success: true });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const turnOn = () =>
  turnHostToolsOn(db, "abc123", "https://bayagima.com", LINK, NOW);
const paths = () => calls.map((c) => c.path.split("/")[0]);
const night = (date: string) => sent.find((n) => n.date === date);
const block = (startsOn: string, endsOn: string) =>
  db.insert(calendarBlocks).values({ feedId: OWN_FEED, startsOn, endsOn });
const errorOf = async (feed: string) =>
  (await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, feed)))[0]?.lastError;

describe("turning the link on", () => {
  it("sends two years of nights, and no prices, before it switches Airbnb over", async () => {
    await block("2027-02-03", "2027-02-05");
    await turnOn();
    expect(sent).toHaveLength(730);
    expect(night(TODAY)).toEqual({ date: TODAY, blocked: false });
    expect(["02", "03", "04", "05"].map((d) => night(`2027-02-${d}`)?.blocked)).toEqual([
      false, true, true, false,
    ]);
    expect(paths().indexOf("setCalendar")).toBeLessThan(paths().indexOf("setListing"));
    expect(calls.find((c) => c.path.startsWith("setListing"))?.body).toEqual({
      syncPricing: false,
      syncAvailability: true,
    });
    expect(calls.find((c) => c.path === "setWebhook")?.body).toEqual({
      url: "https://bayagima.com/host-tools",
    });
    expect(await isHostOn(db)).toBe(true);
    expect(await errorOf(HOST_FEED)).toBeNull();
  });

  it("keeps nights that were closed only on Airbnb, and does not repeat its bookings", async () => {
    airbnb = [
      ["2027-02-01", "2027-02-04", "Reserved"],
      ["2027-02-04", "2027-02-07", "Airbnb (Not available)"],
      ["2027-03-01", "2027-03-03", "Airbnb (Not available)"],
    ];
    stays = [stay("2027-02-01", "2027-02-04")];
    await block("2027-02-05", "2027-02-06");
    expect(await turnOn()).toEqual({ copied: 3 });
    const own = await db.select().from(calendarBlocks).where(eq(calendarBlocks.feedId, OWN_FEED));
    expect(own.map((b) => `${b.startsOn} ${b.endsOn}`).sort()).toEqual([
      "2027-02-04 2027-02-05",
      "2027-02-05 2027-02-06",
      "2027-02-06 2027-02-07",
      "2027-03-01 2027-03-03",
    ]);
    // Host Tools holds this one itself.
    expect(night("2027-02-02")?.blocked).toBe(false);
  });

  it.each([
    ["Host Tools lacks a booking", () => { airbnb = [["2027-02-01", "2027-02-04", "Reserved"]]; }, /2027-02-01/],
    ["the listing is not on Airbnb", () => { listing.channels = {}; }, /isn’t connected/],
    ["the nights do not arrive", () => { broken = "setCalendar"; }, /Not now/],
  ])("changes nothing on Airbnb when %s", async (_, prepare, message) => {
    prepare();
    await expect(turnOn()).rejects.toThrow(message);
    expect(paths()).not.toContain("setListing");
    expect(await isHostOn(db)).toBe(false);
  });

  it("stays off when Host Tools refuses the switch", async () => {
    broken = "setListing";
    await expect(turnOn()).rejects.toThrow(/Not now/);
    expect(await isHostOn(db)).toBe(false);
  });
});

describe("while the link is on", () => {
  beforeEach(() => turnOn().then(() => { calls = []; }));

  it("sends a new block, and on the timer only what changed", async () => {
    await block("2027-02-03", "2027-02-05");
    await tellHostTools(db, later(1));
    expect(night("2027-02-03")?.blocked).toBe(true);

    await tellHostToolsOnTimer(db, later(2));
    calls = [];
    await tellHostToolsOnTimer(db, later(7));
    expect(calls).toEqual([]);
    await block("2027-05-01", "2027-05-02");
    await tellHostToolsOnTimer(db, later(12));
    expect(night("2027-05-01")?.blocked).toBe(true);
    calls = [];
    await tellHostToolsOnTimer(db, later(33));
    expect(paths()).toEqual(["setCalendar"]);
  });

  it("says what went wrong, and tries again on the timer", async () => {
    await tellHostToolsOnTimer(db, later(1));
    broken = "setCalendar";
    await block("2027-02-03", "2027-02-05");
    await tellHostTools(db, later(2));
    expect(await errorOf(SENT_FEED)).toMatch(/Not now/);
    broken = null;
    await tellHostToolsOnTimer(db, later(6));
    expect(night("2027-02-03")?.blocked).toBe(true);
    expect(await errorOf(SENT_FEED)).toBeNull();
  });

  it("closes nights that Airbnb sold, on the villa's days", async () => {
    stays = [
      stay("2027-02-01", "2027-02-04"),
      stay("2027-03-01", "2027-03-03", "pending"),
      stay("2027-04-01", "2027-04-03", "cancelled"),
    ];
    airbnb = [["2027-02-01", "2027-02-04", "Reserved"]];
    await syncVillaCalendar(db, LINK, later(11));
    const shown = await readVillaNights(db, TODAY);
    expect(shown.map((n) => [n.startsOn, n.endsOn, n.reserved])).toEqual([
      ["2027-02-01", "2027-02-04", true],
      ["2027-03-01", "2027-03-03", false],
    ]);
  });

  it("opens a night here at once, although Airbnb's own calendar is slower", async () => {
    airbnb = [["2027-02-01", "2027-02-04", "Airbnb (Not available)"]];
    await syncVillaCalendar(db, LINK, later(11));
    expect((await readAvailability(db, later(11))).blocks).toEqual([]);
  });

  it.each([{ syncAvailability: false }, { syncPricing: true }])("notices %o in Host Tools", async (change) => {
    Object.assign(listing, change);
    await syncVillaCalendar(db, LINK, later(11));
    expect(await errorOf(HOST_FEED)).toMatch(/switches/);
  });

  it("can be turned off", async () => {
    stays = [stay("2027-02-01", "2027-02-04")];
    await syncVillaCalendar(db, undefined, later(11));
    await turnHostToolsOff(db);
    expect(listing).toMatchObject({ syncPricing: false, syncAvailability: false });
    expect(await db.select().from(calendarBlocks)).toEqual([]);
    calls = [];
    await tellHostTools(db, later(12));
    expect(calls).toEqual([]);
  });
});

describe("messages from Host Tools", () => {
  const body = '{"type":"reservation"}';
  const sign = (at: Date, secret = "whsec_1") => {
    const t = Math.floor(at.getTime() / 1000);
    return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
  };

  it("believes only fresh ones with the right signature", async () => {
    const check = (header: string | null, text = body) =>
      isFromHostTools("whsec_1", text, header, NOW);
    expect(await check(sign(NOW))).toBe(true);
    expect(await check(sign(NOW), `${body} `)).toBe(false);
    expect(await check(sign(NOW, "other"))).toBe(false);
    expect(await check(sign(later(-6)))).toBe(false);
    expect(await check(null)).toBe(false);
    expect(await isFromHostTools("", body, sign(NOW, "x"), NOW)).toBe(false);
  });
});

