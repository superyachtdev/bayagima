import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import {
  bookingEmails,
  bookingNights,
  bookings,
  charges,
  extras,
  laterPayments,
  payments,
  properties,
  ratePlans,
} from "@/db/schema";
import { readBills, takePayment } from "@/lib/bills";
import {
  cancelBooking,
  readBooking,
  readGroup,
  settle,
  startBooking,
  type Services,
  type Stay,
} from "@/lib/bookings";
import { planStayEmails } from "@/lib/booking-emails";
import { compareWithStripe } from "@/lib/day-close";
import { checkIn, moveStay, readPeople, savePeopleAhead } from "@/lib/front-desk";
import { canCancelAll, guestCancels, readRefund } from "@/lib/guest-cancel";
import { HOTEL } from "@/lib/hotel";
import { saveSettings, stayRule } from "@/lib/hotel-settings";
import { settleLater, startLaterPayment } from "@/lib/later-payments";
import { saveRoomType } from "@/lib/rate-store";
import { chooseExtra, depositOf, quote, spreadGuests, type Rates } from "@/lib/rates";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
const TODAY = "2027-01-01";
const SITE = "https://hotel.example";
const [SMALL, SUITE] = ["hotel-1", "hotel-3"];
/** Three nights at $100 with the 10% service charge. */
const ROOM = 33000;

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
  await db.update(properties).set({ opensOn: "2027-01-15" }).where(eq(properties.id, HOTEL));
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.batch([
    db.delete(payments),
    db.delete(charges),
    db.delete(bookings),
    db.delete(ratePlans),
    db.delete(extras),
  ]);
  for (const id of [SMALL, SUITE]) {
    await saveRoomType(db, id, {
      offPeakCents: 10000,
      minNights: 1,
      terms: "The usual terms.",
      cancelDays: 14,
      bookable: true,
      maxGuests: 3,
      includedGuests: 0,
    });
  }
  await saveSettings(db, { depositPercent: 0, balanceDays: 0, mostRooms: 3 });
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const start = (more: Partial<Stay>) =>
  startBooking(
    services,
    {
      arrive: "2027-03-03",
      leave: "2027-03-06",
      room: SUITE,
      adults: 2,
      children: 0,
      name: "Test Guest",
      email: "guest@example.com",
      phone: "+61 400 000 000",
      note: "",
      total: ROOM,
      ...more,
    },
    SITE,
    NOW,
  );
async function paid(more: Partial<Stay> = {}) {
  const started = await start(more);
  if (!started.ok) throw new Error(started.reason);
  fake.guestPays(started.id);
  await settle(services, started.id, NOW);
  return started.id;
}
const payRest = async (id: string, now = NOW) => {
  const later = await startLaterPayment(services, id, SITE, now);
  if (!later) return null;
  fake.guestPays(later);
  await settleLater(services, later, now);
  return later;
};

describe("prices", () => {
  const rates: Rates = {
    currency: "usd",
    offPeakCents: 10000,
    peakCents: 10000,
    offPeak: { from: "01-01", until: "12-31" },
    cleaningCents: 0,
    servicePercent: 10,
    minNights: 1,
    noticeDays: 0,
    longStay: null,
    lastMinute: null,
    periods: [],
    extraGuests: { included: 2, adultCents: 3000, childCents: 1000 },
  };
  const plan = {
    id: 1,
    name: "Breakfast",
    about: "",
    percentOff: 10,
    guestCents: 1500,
    terms: "",
    cancelDays: null,
    payInFull: false,
  };
  const total = (adults: number, children: number, more = {}) =>
    quote(rates, "2027-03-03", "2027-03-05", { party: { adults, children }, ...more }).totalCents;

  it("charges for the guests above what the price covers, children first", () => {
    expect(total(2, 0)).toBe(22000);
    expect(total(3, 0)).toBe(28600);
    expect(total(2, 1)).toBe(24200);
    expect(total(1, 3)).toBe(26400);
  });

  it("takes a plan's percentage off the nights and adds its price for each guest", () => {
    // 2 × $90, and $15 × 2 guests × 2 nights, and 10% on both.
    expect(total(2, 0, { plan })).toBe(26400);
  });

  it("works out extras by night and by guest", () => {
    const extra = { id: 1, name: "Yoga", kind: "tours" as const, cents: 1000 };
    const cents = (per: "stay" | "night" | "guest" | "guest-night") =>
      chooseExtra({ ...extra, per }, 2, 3);
    expect(cents("stay")).toMatchObject({ what: "Yoga", cents: 1000 });
    expect(cents("night").cents).toBe(3000);
    expect(cents("guest").cents).toBe(2000);
    expect(cents("guest-night")).toMatchObject({ what: "Yoga × 6", cents: 6000 });
  });

  it("asks for everything when the rest would be due already", () => {
    const rule = { percent: 30, balanceDays: 14 };
    expect(depositOf(33000, rule, "2027-03-03", TODAY)).toEqual({
      cents: 9900,
      balanceOn: "2027-02-17",
    });
    expect(depositOf(33000, rule, "2027-01-15", TODAY)).toBeNull();
    expect(
      depositOf(33000, { percent: 30, balanceDays: 0 }, "2027-01-02", TODAY)?.balanceOn,
    ).toBeNull();
  });

  it("puts an adult in every room", () => {
    expect(spreadGuests({ adults: 3, children: 2 }, [2, 3])).toEqual([
      { adults: 1, children: 1 },
      { adults: 2, children: 1 },
    ]);
    expect(spreadGuests({ adults: 1, children: 2 }, [2, 3])).toBeNull();
    expect(spreadGuests({ adults: 6, children: 0 }, [2, 3])).toBeNull();
  });
});

describe("choosing a rate and extras", () => {
  it("keeps the plan's own terms, and puts extras on the bill", async () => {
    const [plan] = await db
      .insert(ratePlans)
      .values({ name: "No refund", percentOff: 10, terms: "No refunds.", payInFull: true })
      .returning();
    const [tour] = await db
      .insert(extras)
      .values({ name: "Whale watching", kind: "tours", cents: 5000, online: true, per: "guest" })
      .returning();
    await saveSettings(db, { depositPercent: 30 });
    const choice = { plan: String(plan.id), extras: String(tour.id) };
    expect(await start({ ...choice, total: ROOM })).toEqual({ ok: false, reason: "price" });
    const id = await paid({ ...choice, total: 29700 + 10000 });
    const booking = (await readBooking(db, id))!;
    expect(booking).toMatchObject({
      planName: "No refund",
      terms: "No refunds.",
      cancelDays: null,
      totalCents: 29700,
      extrasCents: 10000,
      paidCents: 39700,
    });
    expect(canCancelAll([booking], NOW)).toBe("no");
    const [bill] = (await readBills(db, booking)).bills;
    expect(bill).toMatchObject({
      owedCents: 0,
      charges: [{ what: "Whale watching × 2", kind: "tours" }],
    });
  });

  it("refuses a plan or an extra that is no longer offered", async () => {
    expect(await start({ plan: "999" })).toMatchObject({ reason: "price" });
    const [off] = await db
      .insert(extras)
      .values({ name: "Old", kind: "tours", cents: 5000, online: false })
      .returning();
    expect(await start({ extras: String(off.id), total: ROOM + 5000 })).toMatchObject({
      reason: "price",
    });
  });
});

describe("deposits", () => {
  beforeEach(() => saveSettings(db, { depositPercent: 30, balanceDays: 14 }));

  it("takes the deposit, then the rest on the website, and compares both with Stripe", async () => {
    const id = await paid();
    expect(await readBooking(db, id)).toMatchObject({
      status: "confirmed",
      paidCents: 9900,
      balanceOn: "2027-02-17",
    });
    await payRest(id);
    expect(await readBooking(db, id)).toMatchObject({ paidCents: ROOM });
    expect(await payRest(id)).toBeNull();
    expect(await compareWithStripe(db, services.stripe, { start: TODAY, end: TODAY })).toEqual([]);
  });

  it("does not take money that the desk has taken already", async () => {
    const id = await paid();
    const later = (await startLaterPayment(services, id, SITE, NOW))!;
    const card = { bookingId: id, bill: 1, method: "card machine" as const, who: "Desk" };
    await takePayment(db, { ...card, cents: 23100 }, NOW);
    fake.guestPays(later);
    await settleLater(services, later, NOW);
    expect(fake.charged(later)).toBe(0);
    expect(await readBooking(db, id)).toMatchObject({ paidCents: ROOM });
    expect(await db.select().from(laterPayments)).toMatchObject([{ status: "ended" }]);
  });

  it("closes the first page when the guest opens another", async () => {
    const id = await paid();
    const first = (await startLaterPayment(services, id, SITE, NOW))!;
    const second = (await startLaterPayment(services, id, SITE, NOW))!;
    expect(() => fake.guestPays(first)).toThrow();
    fake.guestPays(second);
    await Promise.all([1, 2, 3].map(() => settleLater(services, second, NOW)));
    expect(await readBooking(db, id)).toMatchObject({ paidCents: ROOM });
  });

  it("refunds both payments less their fees when the guest cancels", async () => {
    const id = await paid();
    await payRest(id);
    const rooms = await readGroup(db, id);
    const refund = (await readRefund(services, rooms))!;
    expect(refund.feeCents).toBeGreaterThan(0);
    expect(await guestCancels(services, id, refund.refundCents, NOW)).toBe("done");
    expect(fake.refunded).toBe(refund.refundCents);
    expect(await compareWithStripe(db, services.stripe, { start: TODAY, end: TODAY })).toEqual([]);
  });

  it("reminds the guest once, and moves the day with the stay", async () => {
    const id = await paid();
    const kinds = async () =>
      (await db.select().from(bookingEmails).where(eq(bookingEmails.bookingId, id))).map(
        (e) => e.kind,
      );
    await planStayEmails(db, new Date("2027-02-13T06:00:00Z"));
    expect(await kinds()).not.toContain("balance");
    await planStayEmails(db, new Date("2027-02-14T06:00:00Z"));
    await planStayEmails(db, new Date("2027-02-15T06:00:00Z"));
    expect((await kinds()).filter((k) => k === "balance")).toHaveLength(1);
    const [night] = await db.select().from(bookingNights).where(eq(bookingNights.bookingId, id));
    await moveStay(
      db,
      id,
      { room: night, stay: { start: "2027-03-10", end: "2027-03-13" } },
      TODAY,
    );
    expect((await readBooking(db, id))?.balanceOn).toBe("2027-02-24");
  });
});

describe("several rooms in one booking", () => {
  const two = { room: `${SUITE},${SMALL}`, adults: 3, children: 1, total: 2 * ROOM };

  it("pays once for all of them, and sends one email", async () => {
    const id = await paid(two);
    const rooms = await readGroup(db, id);
    expect(rooms.map((b) => [b.status, b.paidCents, b.adults, b.children])).toEqual([
      ["confirmed", ROOM, 2, 0],
      ["confirmed", ROOM, 1, 1],
    ]);
    expect(fake.captures).toBe(1);
    expect(await db.select().from(bookingEmails)).toHaveLength(2);
    expect(await compareWithStripe(db, services.stripe, { start: TODAY, end: TODAY })).toEqual([]);
  });

  it("frees all of them when nobody pays", async () => {
    const started = await start(two);
    if (!started.ok) throw new Error(started.reason);
    const other = (await readGroup(db, started.id))[1];
    // Any of the rooms leads to the payment.
    await settle(services, other.id, new Date(NOW.getTime() + 60 * 60_000));
    expect((await readGroup(db, started.id)).map((b) => b.status)).toEqual(["expired", "expired"]);
    expect(await db.select().from(bookingNights)).toEqual([]);
  });

  it("books all or nothing, however many people try together", async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => start(two)));
    const good = all.filter((r) => r.ok);
    expect(good.length).toBeGreaterThan(0);
    expect(good.length).toBeLessThan(8);
    expect(await db.select().from(bookings)).toHaveLength(good.length * 2);
    expect(await db.select().from(bookingNights)).toHaveLength(good.length * 6);
  });

  it("cancels them together for the guest, or one of them at the desk", async () => {
    const id = await paid(two);
    const [first, second] = await readGroup(db, id);
    await cancelBooking(services, second.id, ROOM, { who: "Desk", method: "card machine" }, NOW);
    expect(fake.refunded).toBe(ROOM);
    expect(await readBooking(db, first.id)).toMatchObject({ status: "confirmed", paidCents: ROOM });
    const refund = (await readRefund(services, await readGroup(db, id)))!;
    expect(refund.each.map((e) => e.id)).toEqual([first.id]);
    expect(await guestCancels(services, id, refund.refundCents, NOW)).toBe("done");
    expect((await readGroup(db, id)).map((b) => b.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("allows no more rooms than the hotel wants, and none of the villa's", async () => {
    await saveSettings(db, { mostRooms: 1 });
    expect(await start(two)).toMatchObject({ reason: "closed" });
    await saveSettings(db, { mostRooms: 3 });
    expect(await start({ ...two, room: `${SUITE},villa` })).toMatchObject({ reason: "closed" });
  });
});

describe("checking in online", () => {
  const anna = {
    name: "Anna",
    nationality: "NZ",
    passport: "X1",
    bornOn: "1990-01-01",
    address: "",
  };

  it("saves who is coming until they are here, and forgets it when they cancel", async () => {
    const id = await paid();
    expect(await savePeopleAhead(db, id, [anna])).toBe(true);
    expect(await savePeopleAhead(db, id, [anna, { ...anna, name: "Ben" }])).toBe(true);
    expect((await readPeople(db, id)).map((p) => p.name)).toEqual(["Anna", "Ben"]);
    const other = await paid();
    await savePeopleAhead(db, other, [anna]);
    await cancelBooking(services, other, 0, undefined, NOW);
    expect(await readPeople(db, other)).toEqual([]);
    await checkIn(db, id, [anna], "2027-03-03");
    expect(await savePeopleAhead(db, id, [])).toBe(false);
    expect(await readPeople(db, id)).toHaveLength(1);
  });
});

it("keeps to the longest stay and the days when nobody can arrive", () => {
  // 1 February 2027 is a Monday.
  const rules = { longestStay: 7, noArrival: [1] };
  expect(stayRule(rules, "2027-02-01", 3)).toContain("Mondays");
  expect(stayRule(rules, "2027-02-02", 7)).toBeNull();
  expect(stayRule(rules, "2027-02-02", 8)).toContain("7 nights");
  expect(stayRule({ longestStay: 0, noArrival: [] }, "2027-02-01", 60)).toBeNull();
});
