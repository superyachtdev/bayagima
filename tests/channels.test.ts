import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/db";
import { bookingNights, bookings, partners, properties, rooms } from "@/db/schema";
import { changesOf, closeSites, compareSites, readSiteProblems, readSitesState, syncSites } from "@/lib/channels";
import { addDays, todayInSriLanka } from "@/lib/dates";
import { saveSettings, readSettings } from "@/lib/hotel-settings";
import { readRoomType } from "@/lib/rate-store";

const NOW = new Date();
const TODAY = todayInSriLanka(NOW);
const day = (n: number) => addDays(TODAY, n);
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let site: number;

/** Channex, as far as we use it. */
const there = { feed: [] as object[], acked: [] as string[], sent: [] as { path: string; values: Record<string, unknown>[] }[], down: false, warn: false };
const revision = (id: string, status: string, more: object = {}, stay: [number, number][] = [[5, 7]]) => ({
  id,
  attributes: {
    booking_id: "c1", ota_reservation_code: "BDC-1", ota_name: "Booking.com", status, currency: "USD",
    amount: "400.00", ota_commission: "60.00", customer: { name: "Ola", surname: "Berg", mail: "Ola@guest.booking.example", phone: "+47 1" },
    rooms: stay.map(([a, b]) => ({ room_type_id: "R1", checkin_date: day(a), checkout_date: day(b), amount: "400.00", occupancy: { adults: 2, children: 1 } })),
    ...more,
  },
});

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.update(properties).set({ opensOn: day(3) }).where(eq(properties.id, "hotel"));
  // One room, so that it can sell out.
  await db.update(rooms).set({ active: false }).where(eq(rooms.roomTypeId, "hotel-1"));
  const [first] = await db.select().from(rooms).where(eq(rooms.roomTypeId, "hotel-1")).limit(1);
  await db.update(rooms).set({ active: true }).where(eq(rooms.id, first.id));
  [{ id: site }] = await db.insert(partners).values({ kind: "site", name: "Booking.com", commissionPercent: 17 }).returning();
  vi.stubEnv("CHANNEX_KEY", "k");
  vi.stubEnv("CHANNEX_URL", "https://channex.example/api/v1/");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (there.down) return new Response("", { status: 500 });
    const path = url.replace("https://channex.example/api/v1", "");
    if (path.includes("/feed")) return Response.json({ data: there.feed });
    if (path.endsWith("/ack")) {
      const id = path.split("/")[2];
      there.acked.push(id);
      there.feed = there.feed.filter((r) => (r as { id: string }).id !== id);
      return Response.json({});
    }
    there.sent.push({ path, ...JSON.parse(String(init.body)) });
    return Response.json({ meta: { warnings: there.warn ? ["no such rate"] : [] } });
  });
}, 30_000);
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  return cloudflare.dispose();
});

const sync = async () => {
  there.sent = [];
  await syncSites(db, NOW);
  return there.sent;
};
const ours = () => db.select().from(bookings).where(eq(bookings.siteRef, "BDC-1"));

describe("booking sites", () => {
  it("does nothing until it is turned on", async () => {
    expect(await sync()).toEqual([]);
  });

  it("sends free rooms and prices once, and then only changes", async () => {
    const { sites } = await readSettings(db);
    await saveSettings(db, {
      sites: { ...sites, on: true, compare: true, property: "P", rooms: { "hotel-1": "R1" }, each: [{ partnerId: site, onTop: 15, plans: { "hotel-1": "RP1" } }] },
    });
    const [free, prices] = await sync();
    // Closed before the opening day.
    expect(free.values.map((v) => [v.date_from, v.date_to, v.availability])).toEqual([
      [day(0), day(2), 0],
      [day(3), day(364), 1],
    ]);
    const { rates } = await readRoomType(db, "hotel-1");
    expect(prices.path).toBe("/restrictions");
    expect(prices.values[0]).toMatchObject({ rate_plan_id: "RP1", property_id: "P" });
    expect(Number(prices.values[0].rate)).toBeGreaterThan(rates.offPeakCents / 100);
    expect(await sync()).toEqual([]);
    const other = await compareSites(db, rates, day(5), day(7), 100, NOW);
    expect(other[0].name).toBe("Booking.com");
    expect(await compareSites(db, rates, day(5), day(7), 99_999_999, NOW)).toEqual([]);
  });

  it("takes in a booking once, closes the room, and ticks it off", async () => {
    there.feed = [revision("r1", "new", { payment_collect: "ota" })];
    const [free] = await sync();
    expect(free.values).toEqual([{ property_id: "P", room_type_id: "R1", date_from: day(5), date_to: day(6), availability: 0 }]);
    expect(there.acked).toEqual(["r1"]);
    const [b] = await ours();
    expect(b).toMatchObject({
      name: "Ola Berg", email: "ola@guest.booking.example", adults: 2, children: 1, totalCents: 40000, paidCents: 40000,
      partnerId: site, commissionPercent: 15, cameFrom: "site", startsOn: day(5), endsOn: day(7),
    });
    there.feed = [revision("r1", "new")];
    await sync();
    expect(await ours()).toHaveLength(1);
  });

  it("follows new dates, with the money", async () => {
    there.feed = [revision("r2", "modified", { payment_collect: "ota", rooms: [{ room_type_id: "R1", checkin_date: day(6), checkout_date: day(9), amount: 600 }] })];
    const [free] = await sync();
    expect(free.values.map((v) => [v.date_from, v.date_to, v.availability])).toEqual([[day(5), day(5), 1], [day(7), day(8), 0]]);
    expect(await ours()).toMatchObject([{ startsOn: day(6), endsOn: day(9), totalCents: 60000, paidCents: 60000 }]);
  });

  it("leaves to staff what it can't do", async () => {
    there.feed = [
      revision("r3", "new", { booking_id: "c2", ota_reservation_code: "BDC-2" }, [[7, 8]]),
      revision("r4", "new", { booking_id: "c3", ota_reservation_code: "BDC-3", rooms: [{ room_type_id: "R9", checkin_date: day(20), checkout_date: day(21) }] }),
      revision("r5", "new", { booking_id: "c4", ota_reservation_code: "BDC-4", currency: "EUR" }, [[30, 31]]),
      { id: "odd", attributes: {} },
    ];
    await sync();
    expect((await readSiteProblems(db)).map((p) => [p.siteRef, p.bookingId !== null, p.problem.slice(0, 12)]).sort()).toEqual([
      ["BDC-2", false, "No room is f"],
      ["BDC-3", false, "We don’t kno"],
      ["BDC-4", true, "The price ca"],
    ]);
    expect(there.acked).not.toContain("odd");
    expect((await readSitesState(db)).error).toMatch(/can’t read/);
    there.feed = [];
  });

  it("cancels, frees the nights and takes the money out of the books", async () => {
    there.feed = [revision("r6", "cancelled", {}, [])];
    const [free] = await sync();
    expect(free.values).toEqual([{ property_id: "P", room_type_id: "R1", date_from: day(6), date_to: day(8), availability: 1 }]);
    const [b] = await ours();
    expect(b).toMatchObject({ status: "cancelled", refundedCents: 60000 });
    expect(await db.select().from(bookingNights).where(eq(bookingNights.bookingId, b.id))).toEqual([]);
  });

  it("keeps trying after an error, and closes everything when turned off", async () => {
    await db.update(rooms).set({ active: true }).where(eq(rooms.roomTypeId, "hotel-1"));
    there.warn = true;
    await sync();
    expect((await readSitesState(db)).error).toMatch(/no such rate/);
    there.warn = false;
    expect(await sync()).toHaveLength(1);
    expect((await readSitesState(db)).error).toBe("");
    there.sent = [];
    expect(await closeSites(db, NOW)).toBeNull();
    expect(there.sent[0].values).toMatchObject([{ room_type_id: "R1", availability: 0, date_to: day(364) }]);
    there.down = true;
    expect(await closeSites(db, NOW)).toMatch(/500/);
  });

  it("finds the days that changed", () => {
    expect(changesOf({ "2027-01-01": "1", "2027-01-02": "1" }, { "2027-01-01": "0", "2027-01-02": "1", "2027-01-03": "0" })).toEqual([
      { from: "2027-01-01", to: "2027-01-01", value: "0" },
      { from: "2027-01-03", to: "2027-01-03", value: "0" },
    ]);
  });
});
