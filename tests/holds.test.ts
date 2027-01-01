import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingNights, bookings, guests, rooms } from "@/db/schema";
import { boardAddress, fits, NO_FILTER, readFilter } from "@/lib/board-filter";
import { readBooking, releaseHolds, saveBooking, startBooking } from "@/lib/bookings";
import { addStay, countNightsSold, findBookings, findOnCalendar, moveStay, readDay, readStay } from "@/lib/front-desk";
import { changeHold, dropOldHolds, endHold, holdRoom, holdsEnding } from "@/lib/holds";
import { freeUnits } from "@/lib/hotel";
import { readRoomType, saveRoomType } from "@/lib/rate-store";
import { quote } from "@/lib/rates";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
const TODAY = "2027-01-01";
const SUITE = "hotel-3";
const STAY = { start: "2027-02-03", end: "2027-02-06" };
const ROOM = { roomTypeId: SUITE, unit: 1 };
const UNTIL = new Date("2027-01-02T12:30:00Z");
const LATER = new Date("2027-01-02T12:31:00Z");

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let suites: number;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
  suites = (await db.select().from(rooms).where(eq(rooms.roomTypeId, SUITE))).length;
}, 30_000);
afterAll(() => cloudflare.dispose());
beforeEach(async () => {
  await db.batch([db.delete(bookings), db.delete(guests)]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const who = { name: "Mia Perera", phone: "+94 77 555 0101", note: "Asks her sister" };
const hold = async (stay = STAY, until = UNTIL) => {
  const reference = await holdRoom(db, ROOM, stay, { ...who, until }, NOW);
  const [row] = await db.select().from(bookings).where(eq(bookings.reference, reference ?? ""));
  return row;
};
const isFree = async () => (await freeUnits(db, SUITE, STAY.start, STAY.end)).includes(1);
const stay = (more: object = {}) => ({
  ...who, roomTypeId: SUITE, unit: 1, stay: STAY, adults: 2, children: 0, email: "", currency: "usd",
  totalCents: 90000, terms: "", ...more,
});

describe("a room on hold", () => {
  it("can't be booked or held by anyone else", async () => {
    await hold();
    expect(await isFree()).toBe(false);
    expect(await holdRoom(db, ROOM, { start: "2027-02-05", end: "2027-02-07" }, { ...who, until: UNTIL }, NOW)).toBeNull();
    expect(await addStay(db, stay(), NOW)).toBeNull();
  });

  it("is free again at its time and not before", async () => {
    const { id } = await hold();
    await releaseHolds(db, NOW);
    expect(await isFree()).toBe(false);
    await releaseHolds(db, LATER);
    expect(await isFree()).toBe(true);
    expect(await readBooking(db, id)).toMatchObject({ status: "released", name: who.name });
    expect(await changeHold(db, id, { ...who, until: new Date("2027-01-05") }, LATER)).toBe(false);
  });

  it("can last longer, or end early", async () => {
    const { id } = await hold();
    expect(await changeHold(db, id, { ...who, name: "Mia P", until: new Date("2027-01-05") }, NOW)).toBe(true);
    await releaseHolds(db, LATER);
    expect(await isFree()).toBe(false);
    expect(await endHold(db, id, LATER)).toBe(true);
    expect(await isFree()).toBe(true);
    expect(await endHold(db, id, LATER)).toBe(false);
  });

  it("is forgotten a month after it ended", async () => {
    const { id } = await hold();
    await releaseHolds(db, LATER);
    await dropOldHolds(db, new Date("2027-01-20"));
    expect(await readBooking(db, id)).toBeDefined();
    await dropOldHolds(db, new Date("2027-02-03"));
    expect(await readBooking(db, id)).toBeUndefined();
  });

  it("moves to other dates and another room", async () => {
    const { id } = await hold();
    const to = { start: "2027-03-01", end: "2027-03-03" };
    expect(await moveStay(db, id, { room: { roomTypeId: SUITE, unit: 2 }, stay: to }, TODAY)).toBe(true);
    expect(await isFree()).toBe(true);
    expect(await readStay(db, id)).toMatchObject({ booking: { status: "on-hold", startsOn: to.start }, room: { unit: 2 } });
  });

  it("becomes a booking, and only its own", async () => {
    const { id } = await hold();
    expect(await freeUnits(db, SUITE, STAY.start, STAY.end, id)).toContain(1);
    const booked = (await addStay(db, stay({ hold: id }), NOW))!;
    expect(await readBooking(db, id)).toBeUndefined();
    expect((await readStay(db, booked))?.room?.unit).toBe(1);
    // A booking is never replaced, even if someone sends its id as a hold.
    expect(await addStay(db, stay({ hold: booked }), NOW)).toBeNull();
    expect((await readBooking(db, booked))?.status).toBe("confirmed");
  });

  it("stays when the booking in its place can't be made", async () => {
    const { id } = await hold();
    await addStay(db, stay({ unit: 2 }), NOW);
    expect(await addStay(db, stay({ unit: 2, hold: id }), NOW)).toBeNull();
    expect((await readBooking(db, id))?.status).toBe("on-hold");
    expect(await isFree()).toBe(false);
  });

  it("gives way to a payment link, and can come back if Stripe fails", async () => {
    await saveRoomType(db, SUITE, { offPeakCents: 38000, minNights: 1, noticeDays: 1, terms: "Pay in full.", bookable: true });
    const held = await hold();
    const party = { adults: 2, children: 0 };
    const total = quote((await readRoomType(db, SUITE))!.rates, STAY.start, STAY.end, { party }).totalCents;
    const wanted = { ...who, ...party, email: "mia@example.com", arrive: STAY.start, leave: STAY.end, room: SUITE, total };
    const fake = new FakeStripe();
    const services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
    const broken = { checkout: { sessions: { create: () => Promise.reject(new Error("down")) } } };
    const desk = { unit: 1, hold: held.id };
    await expect(
      startBooking({ ...services, stripe: broken as unknown as Stripe }, wanted, "https://hotel.example", NOW, desk),
    ).rejects.toThrow("down");
    expect(await saveBooking(db, held, [1])).toBe(true);
    const started = await startBooking(services, wanted, "https://hotel.example", NOW, desk);
    expect(started.ok).toBe(true);
    expect(await readBooking(db, held.id)).toBeUndefined();
    expect(await db.select().from(bookingNights)).toHaveLength(3);
  });

  it("is no guest, no sale, and has its own list", async () => {
    await hold();
    await hold({ start: TODAY, end: "2027-01-02" }, new Date("2027-01-01T16:00:00Z"));
    expect((await readDay(db, TODAY)).arriving).toEqual([]);
    expect((await countNightsSold(db, STAY))[0]).toMatchObject({ sold: 0, closed: 0 });
    expect(await db.select().from(guests)).toEqual([]);
    expect(await findBookings(db, { show: "on-hold" })).toHaveLength(2);
    expect(await holdsEnding(db, new Date("2027-01-01T18:30:00Z"))).toHaveLength(1);
    expect(suites).toBeGreaterThan(1);
  });
});

describe("finding a booking on the calendar", () => {
  it("looks on every date, with the next stays first", async () => {
    const at = (start: string, end: string, name = "Mia Perera") =>
      addStay(db, stay({ stay: { start, end }, name }), NOW);
    const past = await at("2026-11-01", "2026-11-03");
    const far = await at("2027-06-01", "2027-06-03");
    const next = await at("2027-01-10", "2027-01-12");
    await at("2027-01-14", "2027-01-16", "Tom Silva");
    const held = (await hold()).id;
    const ids = (await findOnCalendar(db, " mia ", TODAY)).map((f) => f.booking.id);
    expect(ids).toEqual([next, held, far, past]);
    await releaseHolds(db, LATER);
    expect(await findOnCalendar(db, "mia", TODAY)).toHaveLength(3);
  });
});

describe("the filter of the calendar", () => {
  it("survives the address, and ignores what it does not know", () => {
    const filter = { type: SUITE, is: "owes" as const, clean: "dirty" as const };
    const address = new URL(boardAddress(TODAY, 14, filter), "https://x.example");
    expect(readFilter(Object.fromEntries(address.searchParams))).toEqual(filter);
    expect(readFilter({ is: "nonsense", clean: ["dirty"] })).toEqual(NO_FILTER);
  });

  it("knows who still has to pay", () => {
    const owes = { ...NO_FILTER, is: "owes" as const };
    expect(fits({ look: "in", owedCents: 5 }, owes)).toBe(true);
    expect(fits({ look: "in", owedCents: 0 }, owes)).toBe(false);
    expect(fits({ look: "held", owedCents: 5 }, owes)).toBe(false);
    expect(fits({ look: "closed", owedCents: 0 }, NO_FILTER)).toBe(true);
  });
});
