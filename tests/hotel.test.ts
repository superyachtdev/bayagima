import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingNights, bookings, guests, payments, properties, rooms } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import {
  cancelBooking,
  readBooking,
  settle,
  startBooking,
  type Services,
  type Stay,
} from "@/lib/bookings";
import {
  addStay,
  closeRoom,
  moveStay,
  readStay,
  readDay,
  reopenRoom,
  staysBetween,
  type NewStay,
} from "@/lib/front-desk";
import { takePayment } from "@/lib/bills";
import { findGuests, readGuest, saveGuest } from "@/lib/guests";
import { addRoom, freeUnits, fullNights, HOTEL, readHotel, retireRoom } from "@/lib/hotel";
import { readRoomType, saveRoomType } from "@/lib/rate-store";
import { quote } from "@/lib/rates";
import { taxesInside } from "@/lib/taxes";
import { saveSettings } from "@/lib/hotel-settings";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
const SITE = "https://hotel.example";
const TODAY = "2027-01-01";
const SUITE = "hotel-3";
const STAY = { start: "2027-02-03", end: "2027-02-06" };

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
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
  await db.batch([db.delete(payments), db.delete(bookings), db.delete(guests)]);
  await db.update(properties).set({ opensOn: "2027-01-15" }).where(eq(properties.id, HOTEL));
  await saveRoomType(db, SUITE, {
    offPeakCents: 38000,
    minNights: 2,
    noticeDays: 1,
    terms: "Pay in full.",
    bookable: true,
  });
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", () => {
    throw new Error("The hotel has nothing to do with Airbnb");
  });
});

const online = (more: Partial<Stay> = {}): Stay => ({
  arrive: STAY.start,
  leave: STAY.end,
  room: SUITE,
  adults: 2,
  children: 0,
  name: "Test Guest",
  email: "guest@example.com",
  phone: "+61 400 000 000",
  note: "",
  // $380 a night and the 10% service charge.
  total: 3 * 41800,
  ...more,
});
const byPhone = (more: Partial<NewStay> = {}): NewStay => ({
  roomTypeId: SUITE,
  stay: STAY,
  adults: 2,
  children: 0,
  name: "Phone Guest",
  email: "",
  phone: "123456",
  note: "",
  currency: "usd",
  totalCents: 100000,
  terms: "",
  ...more,
});
const start = (more?: Partial<Stay>, byStaff?: { unit?: number }) =>
  startBooking(services, online(more), SITE, NOW, byStaff);
const take = (bookingId: string, cents: number) =>
  takePayment(db, { bookingId, bill: 1, cents, method: "cash", who: "Desk" });
const nightsOf = (id: string) =>
  db.select().from(bookingNights).where(eq(bookingNights.bookingId, id));

describe("the sample rooms", () => {
  it("has 14 rooms that guests cannot book yet", async () => {
    const { types } = await readHotel(db);
    expect(types.flatMap((t) => t.rooms)).toHaveLength(14);
    expect(types.filter((t) => t.id !== SUITE).every((t) => !t.bookable)).toBe(true);
  });

  it("adds rooms, and stops using one only when nobody is booked into it", async () => {
    await addRoom(db, SUITE, "Extra");
    const [extra] = await db.select().from(rooms).where(eq(rooms.name, "Extra"));
    expect(extra).toMatchObject({ unit: suites + 1, active: true });
    await addStay(db, byPhone({ unit: extra.unit }));
    expect(await retireRoom(db, extra.id, "2027-02-05")).toBe(false);
    expect(await retireRoom(db, extra.id, "2027-02-06")).toBe(true);
    expect(await freeUnits(db, SUITE, "2027-05-01", "2027-05-03")).not.toContain(extra.unit);
    await db.delete(bookings);
    await db.delete(rooms).where(eq(rooms.id, extra.id));
  });
});

describe("booking a hotel room on the website", () => {
  it("sells each room once, however many people try together", async () => {
    const results = await Promise.all(Array.from({ length: suites + 4 }, () => start()));
    expect(results.filter((r) => r.ok)).toHaveLength(suites);
    expect(results.every((r) => r.ok || r.reason === "taken")).toBe(true);
    expect(await fullNights(db, [SUITE], "2027-01-01")).toHaveLength(3);
  });

  it("asks how many guests are coming, because each room has a limit", async () => {
    expect(await start({ adults: 0 })).toEqual({ ok: false, reason: "dates" });
    expect(await start({ adults: 12 })).toEqual({ ok: false, reason: "dates" });
  });

  it("charges the card and gives the guest one profile, however often they come", async () => {
    for (const dates of [{}, { arrive: "2027-03-03", leave: "2027-03-06" }]) {
      const result = await start(dates);
      if (!result.ok) throw new Error(result.reason);
      fake.guestPays(result.id);
      await settle(services, result.id, NOW);
      await settle(services, result.id, NOW);
      expect(await readBooking(db, result.id)).toMatchObject({
        status: "confirmed",
        paidCents: 3 * 41800,
      });
    }
    const found = await findGuests(db, "GUEST@");
    expect(found).toMatchObject([{ name: "Test Guest", stays: 2, last: "2027-03-03" }]);
    expect((await readGuest(db, found[0].id))?.stays).toHaveLength(2);
  });

  it("has the service charge on the invoice that the guest paid, and no second one", async () => {
    const { rates } = await readRoomType(db, SUITE);
    const price = quote(rates, "2027-02-03", "2027-02-06");
    expect(price).toMatchObject({ serviceCents: 11400, totalCents: 125400 });
    const { service, vat, net } = taxesInside(price.totalCents, { service: 10, otherTax: 0, vat: 18 });
    // The fee that the guest saw is the service charge and the VAT on it.
    expect(Math.abs(service * 1.18 - price.serviceCents)).toBeLessThan(2);
    expect(net + service + vat).toBe(price.totalCents);
    await saveSettings(db, { service: 0 });
    expect(quote((await readRoomType(db, SUITE)).rates, "2027-02-03", "2027-02-06").totalCents).toBe(114000);
    await saveSettings(db, { service: 10 });
  });

  it("refuses stays before the hotel opens, and types that are not on sale", async () => {
    expect(await start({ arrive: "2027-01-10", leave: "2027-01-13" })).toMatchObject({
      reason: "dates",
    });
    expect(await start({ room: "hotel-1" })).toMatchObject({ reason: "closed" });
    expect(await start({ room: "nothing" })).toMatchObject({ reason: "closed" });
  });

  it("lets staff send a payment link for a short stay before the opening, open for a day", async () => {
    const one = { arrive: "2027-01-01", leave: "2027-01-02", total: 41800 };
    expect(await start(one)).toMatchObject({ reason: "dates" });
    const result = await start(one, { unit: 2 });
    if (!result.ok) throw new Error(result.reason);
    const later = new Date(NOW.getTime() + 20 * 3600_000);
    fake.guestPays(result.id);
    await settle(services, result.id, later);
    expect((await readBooking(db, result.id))?.status).toBe("confirmed");
  });
});

describe("bookings that staff take", () => {
  it("adds the guest, and never fills a room twice", async () => {
    const id = await addStay(db, byPhone({ unit: 1 }));
    expect(await readStay(db, id!)).toMatchObject({ room: { unit: 1 } });
    expect(await addStay(db, byPhone({ unit: 1, name: "Someone Else" }))).toBeNull();
    // The refused booking leaves no profile behind.
    expect((await findGuests(db, "")).map((g) => g.name)).toEqual(["Phone Guest"]);
  });

  it("matches a returning guest by email", async () => {
    await addStay(db, byPhone({ email: "a@example.com" }));
    await addStay(db, byPhone({ email: "a@example.com" }));
    expect(await findGuests(db, "")).toHaveLength(1);
  });

  it("does not let two guests share an email", async () => {
    await addStay(db, byPhone({ email: "a@example.com" }));
    await addStay(db, byPhone({ name: "Other" }));
    const [other] = await findGuests(db, "other");
    const { guest } = (await readGuest(db, other.id))!;
    expect(await saveGuest(db, other.id, { ...guest, email: "a@example.com" })).toBe(false);
    expect(await saveGuest(db, other.id, { ...guest, allergies: "Nuts" })).toBe(true);
    expect((await readGuest(db, other.id))?.guest.allergies).toBe("Nuts");
  });

  it("moves a booking to other dates and another type of room", async () => {
    const id = (await addStay(db, byPhone({ unit: 1 })))!;
    const to = { start: "2027-02-05", end: "2027-02-09" };
    const room = { roomTypeId: "hotel-1", unit: 2 };
    expect(await moveStay(db, id, { room, stay: to, totalCents: 5 }, TODAY)).toBe(true);
    expect(await nightsOf(id)).toHaveLength(4);
    expect(await readStay(db, id)).toMatchObject({ room, booking: { totalCents: 5 } });
    expect(await freeUnits(db, SUITE, STAY.start, STAY.end)).toContain(1);
  });

  it("changes nothing when the other room is taken, out of use or not in the hotel", async () => {
    const id = (await addStay(db, byPhone({ unit: 1 })))!;
    await addStay(db, byPhone({ unit: 2 }));
    for (const room of [
      { roomTypeId: SUITE, unit: 2 },
      { roomTypeId: SUITE, unit: 99 },
      { roomTypeId: VILLA, unit: 1 },
    ]) {
      expect(await moveStay(db, id, { room, stay: STAY }, TODAY)).toBe(false);
    }
    expect((await nightsOf(id)).map((n) => n.unit)).toEqual([1, 1, 1]);
  });

  it("closes a room and opens it again, without touching guests' bookings", async () => {
    const guest = (await addStay(db, byPhone({ unit: 2 })))!;
    expect(await closeRoom(db, { roomTypeId: SUITE, unit: 1 }, STAY, "Painting")).toBe(true);
    expect(await closeRoom(db, { roomTypeId: SUITE, unit: 2 }, STAY, "Painting")).toBe(false);
    const all = await staysBetween(db, STAY);
    expect(all).toHaveLength(2);
    const closed = all.find((s) => s.booking.status === "closed")!.booking;
    expect(await reopenRoom(db, guest)).toBe(false);
    expect(await reopenRoom(db, closed.id)).toBe(true);
    expect(await nightsOf(closed.id)).toEqual([]);
  });

  it("sorts today's guests", async () => {
    await addStay(db, byPhone({ name: "A", totalCents: 0 }));
    await addStay(db, byPhone({ name: "B", stay: { start: "2027-02-01", end: "2027-02-03" } }));
    const today = await readDay(db, "2027-02-03");
    const names = (list: typeof today.owing) => list.map((s) => s.booking.name);
    expect(names(today.arriving)).toEqual(["A"]);
    expect(names(today.leaving)).toEqual(["B"]);
    expect(names(today.staying)).toEqual([]);
    expect(names(today.owing)).toEqual(["B"]);
    expect(names((await readDay(db, "2027-02-04")).missing)).toEqual(["A"]);
  });

  it("counts money taken at the desk, and says what to give back by hand", async () => {
    const id = (await addStay(db, byPhone()))!;
    expect(await take(id, 60000)).toBe(true);
    expect(await take(id, 60000)).toBe(false);
    expect(await take(id, -10000)).toBe(false);
    expect(await cancelBooking({ db, stripe: null }, id, 60001)).toBeNull();
    expect(await cancelBooking({ db, stripe: null }, id, 50000)).toEqual({ byHand: 50000 });
    expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", refundedCents: 50000 });
    expect(await nightsOf(id)).toEqual([]);
  });

  it("refunds the card first when a stay was paid both ways", async () => {
    const result = await start();
    if (!result.ok) throw new Error(result.reason);
    fake.guestPays(result.id);
    await settle(services, result.id, NOW);
    const longer = { start: STAY.start, end: "2027-02-07" };
    const room = (await readStay(db, result.id))!.room!;
    await moveStay(db, result.id, { room, stay: longer, totalCents: 4 * 41800 }, TODAY);
    await take(result.id, 41800);
    expect(await cancelBooking(services, result.id, 4 * 41800)).toEqual({ byHand: 41800 });
    expect(fake.refunded).toBe(3 * 41800);
  });

  it("leaves villa bookings alone", async () => {
    await db.insert(bookings).values({
      ...byPhone(),
      id: "villa-booking",
      reference: "VILLA1",
      status: "confirmed",
      roomTypeId: VILLA,
      startsOn: STAY.start,
      endsOn: STAY.end,
      heldUntil: NOW,
      createdAt: NOW,
    });
    expect(await readStay(db, "villa-booking")).toBeNull();
    expect(await take("villa-booking", 100)).toBe(false);
    const room = { roomTypeId: SUITE, unit: 1 };
    expect(await moveStay(db, "villa-booking", { room, stay: STAY }, TODAY)).toBe(false);
    const [row] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, "villa-booking"), eq(bookings.roomTypeId, VILLA)));
    expect(row).toBeDefined();
  });
});
