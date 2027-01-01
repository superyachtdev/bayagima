import { eq, gt } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import {
  bookingNights,
  bookings,
  calendarBlocks,
  calendarFeeds,
  ratePeriods,
  staff,
  staffSessions,
} from "@/db/schema";
import { readAvailability, readOwnBlocks, VILLA } from "@/lib/availability";
import {
  cancelBooking,
  letGo,
  readBooking,
  readClashes,
  releaseOldHolds,
  settle,
  startBooking,
  type Services,
  type Stay,
} from "@/lib/bookings";
import { canCancel, guestCancels, readRefund } from "@/lib/guest-cancel";
import { readOffers, saveOffer } from "@/lib/offers";
import { markNights, priceNights, readRoomType, savePlace, saveRoomType } from "@/lib/rate-store";
import { quote, rateOf } from "@/lib/rates";
import { ALL_PERMISSIONS, complete } from "@/lib/permissions";
import {
  addStaff,
  mayGiveCode,
  mayManage,
  moveToGroup,
  readGroups,
  removeGroup,
  removeStaff,
  resetPassword,
  signIn,
  whoIs,
  clockIn,
  writeGroup,
} from "@/lib/staff";
import {
  assumedShifts,
  attendanceOf,
  copyWeekBefore,
  coversOf,
  handOver,
  notSick,
  plannedMinutes,
  planShift,
  readRoster,
  readWorked,
  saveHours,
} from "@/lib/roster";
import { readSalaries, salaryCost, setSalary } from "@/lib/salaries";
import { bringBack, endShift, hasTeam, removePerson, savePerson, startShift } from "@/lib/team";
import { readRefundState, readStuckRefunds } from "@/lib/refunds";
import { FakeStripe } from "./fake-stripe";
import { signInFully } from "./past-the-code";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const SITE = "https://villa.example";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
/** What Airbnb's calendar says, as [first night, morning of leaving, summary]. */
let airbnb: [string, string, string][] | "down";
let airbnbTakes = 0;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.batch([
    db.delete(bookings),
    db.delete(calendarBlocks),
    db.delete(ratePeriods),
    db.update(calendarFeeds).set({ lastAttemptAt: null, lastSuccessAt: null, lastError: null }),
  ]);
  await saveRoomType(db, VILLA, {
    offPeakCents: 103900,
    peakCents: 150000,
    cleaningCents: 0,
    minNights: 2,
    noticeDays: 1,
    terms: "Full refund up to 30 days before.",
    cancelDays: null,
    bookable: true,
  });
  airbnb = [];
  airbnbTakes = 0;
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: "https://airbnb.example/1.ics" };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => {
    await new Promise((done) => setTimeout(done, airbnbTakes));
    if (airbnb === "down") return new Response("Sorry", { status: 503 });
    const events = airbnb.flatMap(([start, end, summary]) => [
      "BEGIN:VEVENT",
      `DTSTART;VALUE=DATE:${start.replaceAll("-", "")}`,
      `DTEND;VALUE=DATE:${end.replaceAll("-", "")}`,
      `SUMMARY:${summary}`,
      "END:VEVENT",
    ]);
    return new Response(["BEGIN:VCALENDAR", ...events, "END:VCALENDAR"].join("\r\n"));
  });
});

const stay = (arrive = "2027-02-03", leave = "2027-02-06", more: Partial<Stay> = {}): Stay => ({
  arrive,
  leave,
  room: VILLA,
  adults: 0,
  children: 0,
  name: "Test Guest",
  email: "guest@example.com",
  phone: "+61 400 000 000",
  note: "",
  total: 3 * 103900,
  ...more,
});

async function start(wanted = stay(), now = NOW) {
  const result = await startBooking(services, wanted, SITE, now);
  if (!result.ok) throw new Error(result.reason);
  return result.id;
}
const refusal = async (wanted: Stay, now = NOW) => {
  const result = await startBooking(services, wanted, SITE, now);
  return result.ok ? null : result.reason;
};
const statusOf = async (id: string) => (await readBooking(db, id))?.status;
const nightsSold = async () => (await db.select().from(bookingNights)).map((n) => n.night).sort();

describe("booking the villa", () => {
  it("holds the nights, charges the card and tells Airbnb", async () => {
    const id = await start();
    expect(fake.lastCheckout).toMatchObject({
      ui_mode: "elements",
      return_url: `${SITE}/reserve/booking/${id}`,
      payment_intent_data: { capture_method: "manual", receipt_email: "guest@example.com" },
      line_items: [{ quantity: 3, price_data: { currency: "usd", unit_amount: 103900 } }],
    });
    expect((await readAvailability(db, NOW)).blocks).toHaveLength(1);
    // Airbnb hears about it only once it is paid.
    expect(await readOwnBlocks(db, NOW)).toEqual([]);

    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(await statusOf(id)).toBe("confirmed");
    expect(fake.charged(id)).toBe(3 * 103900);
    expect(await readOwnBlocks(db, NOW)).toEqual([{ start: "2027-02-03", end: "2027-02-06" }]);
  });

  it("charges once when Stripe reports a payment several times at once", async () => {
    const id = await start();
    fake.guestPays(id);
    await Promise.all([1, 2, 3, 4].map(() => settle(services, id, later(5))));
    expect(await statusOf(id)).toBe("confirmed");
    expect(fake.captures).toBe(1);
  });

  it("sells each night once, however many people try together", async () => {
    const wanted = Array.from({ length: 12 }, (_, i) =>
      stay(`2027-02-0${1 + (i % 3)}`, `2027-02-0${4 + (i % 3)}`),
    );
    const results = await Promise.all(wanted.map((s) => startBooking(services, s, SITE, NOW)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.every((r) => r.ok || r.reason === "taken")).toBe(true);
    expect(await nightsSold()).toHaveLength(3);
  });

  it("lets a guest wait while Airbnb is being read for someone else", async () => {
    airbnbTakes = 700;
    const results = await Promise.all([
      startBooking(services, stay("2027-02-03", "2027-02-06"), SITE, NOW),
      startBooking(services, stay("2027-03-03", "2027-03-06"), SITE, NOW),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
  });

  it("lets a guest arrive on the day another leaves", async () => {
    await start(stay("2027-02-03", "2027-02-06"));
    await start(stay("2027-02-06", "2027-02-09"));
    expect(await nightsSold()).toHaveLength(6);
  });

  it("refuses nights that Airbnb has sold since the page was opened", async () => {
    airbnb = [["2027-02-05", "2027-02-08", "Reserved"]];
    expect(await refusal(stay())).toBe("taken");
    expect(fake.lastCheckout).toBeUndefined();
  });

  it("refuses to guess when Airbnb cannot be read", async () => {
    airbnb = "down";
    expect(await refusal(stay())).toBe("unsure");
  });

  it("refuses wrong prices, short stays and short notice", async () => {
    expect(await refusal(stay(undefined, undefined, { total: 100 }))).toBe("price");
    expect(await refusal(stay("2027-02-03", "2027-02-04", { total: 103900 }))).toBe("dates");
    expect(await refusal(stay("2027-01-01", "2027-01-04"))).toBe("dates");
    await saveRoomType(db, VILLA, { bookable: false });
    expect(await refusal(stay())).toBe("closed");
  });

  it("does not charge a guest whose nights went on Airbnb while they were paying", async () => {
    const id = await start();
    airbnb = [["2027-02-04", "2027-02-05", "Reserved"]];
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(await statusOf(id)).toBe("clashed");
    expect(fake.charged(id)).toBe(0);
    expect(await nightsSold()).toEqual([]);
  });

  it("is not confused by Airbnb closing the nights because of our own booking", async () => {
    const id = await start();
    airbnb = [["2027-02-03", "2027-02-06", "Airbnb (Not available)"]];
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(await statusOf(id)).toBe("confirmed");
    expect(await readClashes(db, later(5))).toEqual([]);
  });

  it("points out a confirmed booking that Airbnb has sold too", async () => {
    const id = await start();
    fake.guestPays(id);
    await settle(services, id, later(5));
    airbnb = [["2027-02-05", "2027-02-07", "Reserved"]];
    await refusal(stay("2027-03-01", "2027-03-04"), later(10));
    expect(await readClashes(db, later(10))).toEqual([{ id }]);
  });
});

describe("nights that nobody pays for", () => {
  it("frees them after half an hour and forgets the guest", async () => {
    const id = await start();
    await releaseOldHolds(services, later(20));
    expect(await statusOf(id)).toBe("held");
    await releaseOldHolds(services, later(40));
    expect(await readBooking(db, id)).toMatchObject({ status: "expired", name: "", email: "" });
    expect(await nightsSold()).toEqual([]);
  });

  it("keeps the booking when the payment arrived but the message did not", async () => {
    const id = await start();
    fake.guestPays(id);
    await releaseOldHolds(services, later(40));
    expect(await statusOf(id)).toBe("confirmed");
  });

  it("frees nothing while Stripe cannot be asked", async () => {
    const id = await start();
    fake.down = true;
    await releaseOldHolds(services, later(40));
    expect(await statusOf(id)).toBe("held");
  });

  it("frees them when Stripe has no payment page to show", async () => {
    fake.down = true;
    await expect(startBooking(services, stay(), SITE, NOW)).rejects.toThrow();
    expect(await nightsSold()).toEqual([]);
  });

  it("frees them when the guest wants other dates, unless they just paid", async () => {
    const first = await start();
    await letGo(services, first, later(1));
    expect(await statusOf(first)).toBe("expired");

    const second = await start(stay(), later(2));
    fake.guestPays(second);
    await letGo(services, second, later(3));
    expect(await statusOf(second)).toBe("confirmed");
  });
});

describe("cancelling", () => {
  it("refunds once and opens the nights again", async () => {
    const id = await start();
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(await cancelBooking(services, id, 3 * 103900 + 1)).toBeNull();
    expect(await cancelBooking(services, id, 100000)).toEqual({ byHand: 0 });
    expect(await cancelBooking(services, id, 100000)).toBeNull();
    expect(fake.refunded).toBe(100000);
    expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", refundedCents: 100000 });
    expect(await nightsSold()).toEqual([]);
  });
});

describe("a guest who cancels online", () => {
  // 1929 of every 40839 that came in, on US$3,117, rounded up.
  const FEE = Math.ceil((3 * 103900 * 1929) / 40839);
  const REFUND = 3 * 103900 - FEE;
  const paid = async (more = {}) => {
    await saveRoomType(db, VILLA, { cancelDays: 30, ...more });
    const id = await start();
    fake.guestPays(id);
    await settle(services, id, later(5));
    return id;
  };
  const at = (day: string) => new Date(`${day}T06:00:00Z`);
  const stripe = () => services.stripe;

  it("gets back what they paid less Stripe's fee, once, however often they press", async () => {
    const id = await paid();
    const booking = (await readBooking(db, id))!;
    expect(await readRefund({ db, stripe: stripe() }, [booking])).toMatchObject({ feeCents: FEE, refundCents: REFUND });
    const results = await Promise.all([1, 2, 3].map(() => guestCancels(services, id, REFUND, NOW)));
    expect(results).toEqual(["done", "done", "done"]);
    expect(await guestCancels(services, id, REFUND, NOW)).toBe("done");
    expect(fake.refunded).toBe(REFUND);
    expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", refundedCents: REFUND });
    expect(await nightsSold()).toEqual([]);
  });

  it("can do so until 30 days before check-in, by the date in Sri Lanka", async () => {
    const id = await paid();
    const booking = (await readBooking(db, id))!;
    // The stay starts on 3 February.
    expect(canCancel(booking, new Date("2027-01-04T18:29:00Z"))).toBe("yes");
    expect(canCancel(booking, new Date("2027-01-04T18:31:00Z"))).toBe("late");
    expect(await guestCancels(services, id, REFUND, at("2027-01-05"))).toBe("no");
    expect(fake.refunded).toBe(0);
    expect((await readBooking(db, id))!.status).toBe("confirmed");
  });

  it("cancels nothing when the amount is another one, or the fee is not known", async () => {
    const id = await paid();
    expect(await guestCancels(services, id, REFUND + 1, NOW)).toBe("changed");
    expect(await guestCancels(services, id, NaN, NOW)).toBe("changed");
    fake.noFeeYet = true;
    const other = await start(stay("2027-02-10", "2027-02-13"));
    fake.guestPays(other);
    await settle(services, other, later(5));
    expect(await guestCancels(services, other, 3 * 103900, NOW)).toBe("changed");
    expect(fake.refunded).toBe(0);
  });

  it("is told, and so are staff, when Stripe holds the refund or it fails", async () => {
    const id = await paid();
    fake.refundStatus = "pending";
    expect(await guestCancels(services, id, REFUND, NOW)).toBe("done");
    const booking = (await readBooking(db, id))!;
    const seen = async () => [
      await readRefundState({ db, stripe: stripe() }, booking),
      (await readStuckRefunds(stripe(), db, NOW)).map((s) => s.state),
    ];
    expect(await seen()).toEqual(["waiting", ["waiting"]]);
    fake.refunds.becomeAll("failed");
    expect(await seen()).toEqual(["failed", ["failed"]]);
    fake.refunds.becomeAll("succeeded");
    expect(await seen()).toEqual(["sent", []]);
  });

  it("keeps the booking when Stripe refuses the refund at once", async () => {
    const id = await paid();
    fake.refundStatus = "failed";
    await expect(guestCancels(services, id, REFUND, NOW)).rejects.toThrow();
    expect((await readBooking(db, id))!.status).toBe("confirmed");
  });

  it("has no button for bookings under other terms, even if the terms change later", async () => {
    const id = await paid({ cancelDays: null });
    await saveRoomType(db, VILLA, { cancelDays: 30 });
    expect(canCancel((await readBooking(db, id))!, NOW)).toBe("no");
    expect(await guestCancels(services, id, REFUND, NOW)).toBe("no");
    // Staff can still give everything back.
    expect(await cancelBooking(services, id, 3 * 103900)).toEqual({ byHand: 0 });
  });
});

describe("rates", () => {
  const priceOf = async (arrive: string, leave: string) =>
    quote((await readRoomType(db, VILLA)).rates, arrive, leave);

  it("prices each night by its own label", async () => {
    await saveRoomType(db, VILLA, { cleaningCents: 5000 });
    await markNights(db, VILLA, { start: "2027-02-05", end: "2027-02-10", rate: "peak", minNights: 5 });
    expect(await priceOf("2027-02-03", "2027-02-06")).toEqual({
      nights: 3,
      guestLines: [],
      lines: [
        { nights: 2, nightlyCents: 103900 },
        { nights: 1, nightlyCents: 150000 },
      ],
      cleaningCents: 5000,
      servicePercent: 0,
      serviceCents: 0,
      totalCents: 2 * 103900 + 150000 + 5000,
      minNights: 2,
      percentOff: 0,
      discount: null,
    });
    expect((await priceOf("2027-02-05", "2027-02-07")).minNights).toBe(5);
  });

  it("marks over earlier marks, and the usual season clears them", async () => {
    const mark = { minNights: 1 };
    await markNights(db, VILLA, { ...mark, start: "2027-02-01", end: "2027-02-11", rate: "peak" });
    await markNights(db, VILLA, {
      ...mark,
      start: "2027-02-04",
      end: "2027-02-06",
      rate: "own",
      nightlyCents: 200000,
    });
    await markNights(db, VILLA, { ...mark, start: "2027-02-08", end: "2027-02-20", rate: "season" });
    expect((await readRoomType(db, VILLA)).rates.periods).toMatchObject([
      { start: "2027-02-01", end: "2027-02-04", nightlyCents: 150000 },
      { start: "2027-02-04", end: "2027-02-06", nightlyCents: 200000 },
      { start: "2027-02-06", end: "2027-02-08", nightlyCents: 150000 },
    ]);
  });

  it("gives nights their own price and keeps each one's shortest stay", async () => {
    await markNights(db, VILLA, { start: "2027-02-05", end: "2027-02-10", rate: "peak", minNights: 5 });
    await priceNights(db, VILLA, { start: "2027-02-03", end: "2027-02-07" }, 120000);
    expect((await readRoomType(db, VILLA)).rates.periods).toMatchObject([
      { start: "2027-02-03", end: "2027-02-05", rate: "own", nightlyCents: 120000, minNights: 2 },
      { start: "2027-02-05", end: "2027-02-07", rate: "own", nightlyCents: 120000, minNights: 5 },
      { start: "2027-02-07", end: "2027-02-10", rate: "peak", minNights: 5 },
    ]);
  });

  it("follows the season every year, apart from nights marked by hand", async () => {
    await savePlace(db, "villa", { offPeakFrom: "05-01", offPeakUntil: "11-16" });
    const nightly = async (night: string) =>
      rateOf((await readRoomType(db, VILLA)).rates, night).nightlyCents;
    for (const year of [2027, 2028]) {
      expect(await nightly(`${year}-04-30`)).toBe(150000);
      expect(await nightly(`${year}-05-01`)).toBe(103900);
      expect(await nightly(`${year}-11-16`)).toBe(103900);
      expect(await nightly(`${year}-11-17`)).toBe(150000);
      expect(await nightly(`${year}-01-01`)).toBe(150000);
    }
    await markNights(db, VILLA, { start: "2027-01-01", end: "2027-01-02", rate: "off-peak", minNights: 1 });
    await markNights(db, VILLA, { start: "2027-06-01", end: "2027-06-02", rate: "peak", minNights: 1 });
    expect(await nightly("2027-01-01")).toBe(103900);
    expect(await nightly("2027-06-01")).toBe(150000);
    await savePlace(db, "villa", { offPeakFrom: "11-01", offPeakUntil: "02-28" });
    expect(await nightly("2027-12-31")).toBe(103900);
    expect(await nightly("2027-07-01")).toBe(150000);
    await plainPrices(db);
  });

  it("gives the villa the larger discount, for a longer stay or a late booking", async () => {
    await saveRoomType(db, VILLA, { longStayNights: 7, longStayPercent: 10, lastMinutePercent: 20 });
    const { rates } = await readRoomType(db, VILLA);
    const price = (leave: string, today: string) => quote(rates, "2027-02-10", leave, { today });
    expect(price("2027-02-16", "2027-01-01")).toMatchObject({ percentOff: 0, discount: null });
    expect(price("2027-02-17", "2027-01-01")).toMatchObject({ percentOff: 10, discount: "long-stay" });
    expect(price("2027-02-12", "2027-02-05")).toMatchObject({ percentOff: 0 });
    expect(price("2027-02-12", "2027-02-06")).toMatchObject({ percentOff: 20, discount: "last-minute" });
    expect(price("2027-02-17", "2027-02-10")).toMatchObject({
      percentOff: 20,
      totalCents: 7 * 83120,
    });
    await saveRoomType(db, VILLA, { longStayNights: 7, longStayPercent: 0, lastMinutePercent: 0 });
  });

  it("takes the fee from the discounted price, and Stripe asks for the same total", async () => {
    await savePlace(db, "villa", { servicePercent: 10 });
    await saveRoomType(db, VILLA, { longStayNights: 3, longStayPercent: 10 });
    expect(await refusal(stay())).toBe("price");
    // 3 nights at $935.10, and 10% of that.
    const id = await start(stay(undefined, undefined, { total: 308583 }));
    expect((await readBooking(db, id))?.priceLines).toEqual([
      { what: "3 nights at US$935.10 (10% off)", cents: 280530 },
      { what: "Staff service fee (10%)", cents: 28053 },
    ]);
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(fake.charged(id)).toBe(308583);
    await saveRoomType(db, VILLA, { longStayNights: 7, longStayPercent: 0 });
    await plainPrices(db);
  });

  it("takes a villa code off the nights, but not a hotel code", async () => {
    await saveOffer(db, "hotel", { code: "ROOMS", percent: 50, until: null });
    await saveOffer(db, VILLA, { code: "FRIENDS", percent: 10, until: null });
    const total = 280530;
    expect(await refusal(stay(undefined, undefined, { offer: "ROOMS", total }))).toBe("price");
    const id = await start(stay(undefined, undefined, { offer: "friends", total }));
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(fake.charged(id)).toBe(total);
    expect((await readBooking(db, id))?.offerCode).toBe("FRIENDS");
    expect(await readOffers(db, VILLA)).toMatchObject([{ code: "FRIENDS", used: 1 }]);
  });

  it("adds the staff service fee as its own line, and Stripe asks for the same total", async () => {
    await savePlace(db, "villa", { servicePercent: 10 });
    expect(await refusal(stay())).toBe("price");
    const id = await start(stay(undefined, undefined, { total: 342870 }));
    expect((await readBooking(db, id))?.priceLines).toEqual([
      { what: "3 nights at US$1,039", cents: 311700 },
      { what: "Staff service fee (10%)", cents: 31170 },
    ]);
    fake.guestPays(id);
    await settle(services, id, later(5));
    expect(fake.charged(id)).toBe(342870);
    await plainPrices(db);
  });

  it("leaves the price of a booking alone when rates change", async () => {
    const id = await start();
    await saveRoomType(db, VILLA, { offPeakCents: 200000 });
    expect((await readBooking(db, id))?.totalCents).toBe(3 * 103900);
  });
});

describe("staff logins", () => {
  beforeEach(async () => {
    vi.stubEnv("OWNER_PASSWORD", "a-long-password-for-tests");
    await db.batch([db.delete(staffSessions), db.delete(staff).where(gt(staff.id, 1))]);
  });

  it("lets in the right people only", async () => {
    expect(await signIn(db, "owner", "wrong")).toBeNull();
    expect(await signIn(db, "nobody", "")).toBeNull();
    const token = await signInFully(db, " Owner ", "a-long-password-for-tests");
    expect(await whoIs(db, token!)).toMatchObject({ username: "owner", group: "Owner", can: ALL_PERMISSIONS });
    expect(await whoIs(db, "made-up")).toBeNull();
    expect(await whoIs(db, token!, new Date(Date.now() + 15 * 86_400_000))).toBeNull();
  });

  it("signs everyone out when the owner's password changes, and refuses a short one", async () => {
    const token = await signInFully(db, "owner", "a-long-password-for-tests");
    vi.stubEnv("OWNER_PASSWORD", "another-long-password");
    expect(await whoIs(db, token!)).toBeNull();
    vi.stubEnv("OWNER_PASSWORD", "short");
    expect(await signIn(db, "owner", "short")).toBeNull();
  });

  it("hands out logins, changes them and takes them back", async () => {
    const person = { name: "Test Person", username: "test", groupId: 2 };
    const password = await addStaff(db, person);
    expect(password).toMatch(/^([a-z2-9]{5}-){3}[a-z2-9]{5}$/);
    expect(await addStaff(db, person)).toBeNull();

    const token = await signIn(db, "test", password!);
    const { id } = (await whoIs(db, token!))!;
    const changed = await resetPassword(db, id);
    expect(await whoIs(db, token!)).toBeNull();
    expect(await signIn(db, "test", password!)).toBeNull();

    const again = await signIn(db, "test", changed!);
    await removeStaff(db, id);
    expect(await whoIs(db, again!)).toBeNull();
    expect(await signIn(db, "test", changed!)).toBeNull();
    expect(await signIn(db, "test", "")).toBeNull();
    expect(await resetPassword(db, 1)).toBeNull();
  });

  it("comes with four groups, and lets people do only what their group can", async () => {
    const groups = await readGroups(db);
    expect(groups.map((g) => g.name)).toEqual([
      "Managers",
      "Front desk",
      "Housekeeping",
      "Kitchen and pool",
    ]);
    expect(groups[0].can).toEqual(ALL_PERMISSIONS.filter((p) => p !== "salaries" && p !== "properties" && p !== "ads"));
    expect(groups.map((g) => g.simple)).toEqual([false, true, true, true]);
    expect(groups[1].can).toContain("payments");
    expect(groups[1].can).not.toContain("hotel-refunds");
    expect(groups[2].can).toEqual(["housekeeping", "repairs"]);
    expect(groups[3].can).toEqual(["orders", "hotel-stock"]);
    // Everything in them is a real permission, with what it needs.
    for (const g of groups) expect(complete(g.can)).toEqual(g.can);

    const password = await addStaff(db, { name: "Test", username: "test", groupId: 3 });
    const token = (await signIn(db, "test", password!))!;
    const cleaner = (await whoIs(db, token))!;
    expect(cleaner).toMatchObject({
      group: "Housekeeping",
      can: ["housekeeping", "repairs"],
      simple: true,
    });
    expect(mayManage(cleaner, { can: ["repairs"], codeLimit: null })).toBe(true);
    expect(mayManage(cleaner, { can: ["repairs", "logins"], codeLimit: null })).toBe(false);
  });

  it("asks who clocks in on a shared login, and works under their name", async () => {
    const at = (time: string) => new Date(`2027-03-05T${time}:00+05:30`);
    const password = await addStaff(db, { name: "Front Desk", username: "desk", groupId: 2 });
    const token = (await signIn(db, "desk", password!, at("08:00")))!;
    const other = (await signIn(db, "desk", password!, at("08:00")))!;
    const who = (time: string, t = token) => whoIs(db, t, at(time));
    expect(await hasTeam(db)).toBe(false);

    const nimal = (await savePerson(db, null, { name: "Nimal", position: "Waiter" }))!;
    expect(await savePerson(db, null, { name: "nimal", position: "Chef" })).toBeNull();
    expect(await hasTeam(db)).toBe(true);
    expect((await who("08:00"))!.shiftId).toBeUndefined();
    expect(await clockIn(db, token, 999, at("08:00"))).toBe(false);

    await clockIn(db, token, nimal.id, at("08:00"));
    const working = (await who("08:01"))!;
    expect(working).toMatchObject({ name: "Nimal", username: "desk", group: "Front desk" });
    expect((await who("08:01", other))!.name).toBe("Front Desk");
    // A second device joins the same shift, and clocking out ends it on both.
    await clockIn(db, other, nimal.id, at("09:00"));
    expect((await who("09:01", other))!.shiftId).toBe(working.shiftId);
    await endShift(db, working.shiftId!, at("17:00"));
    expect((await who("17:01"))!.name).toBe("Front Desk");
    expect((await who("17:01", other))!.shiftId).toBeUndefined();

    // Someone who forgets to clock out is asked again after 4:00 the next morning.
    await clockIn(db, token, nimal.id, at("20:00"));
    const morning = (time: string) => new Date(`2027-03-06T${time}:00+05:30`);
    expect((await whoIs(db, token, morning("03:59")))!.name).toBe("Nimal");
    expect((await whoIs(db, token, morning("04:00")))!.name).toBe("Front Desk");

    // Someone who quits is off the list at once, and can come back.
    await removePerson(db, nimal.id, at("21:00"));
    expect((await who("21:01"))!.shiftId).toBeUndefined();
    expect(await clockIn(db, token, nimal.id, at("21:01"))).toBe(false);
    expect(await bringBack(db, nimal.id)).toMatchObject({ name: "Nimal", active: true });
    await removePerson(db, nimal.id);
    await removeStaff(db, working.id);
  });

  it("plans the roster, and swaps someone who is sick", async () => {
    const add = async (name: string) => (await savePerson(db, null, { name, position: "Waiter" }))!.id;
    const [ana, ben, cid] = [await add("Ana"), await add("Ben"), await add("Cid")];
    const day = "2027-03-10"; // A Wednesday.
    const times = { from: "07:00", until: "15:00" };
    const on = async (d = day) => (await readRoster(db, d, d)).toSorted((a, b) => a.personId - b.personId);

    await planShift(db, ana, day, times);
    expect(await handOver(db, ana, day, ben, true)).toBe(true);
    expect(await on()).toMatchObject([
      { personId: ana, sick: true },
      { personId: ben, sick: false, coversId: ana, ...times },
    ]);
    // Then the cover is sick too.
    expect(await handOver(db, ben, day, cid, true)).toBe(true);
    expect(coversOf(await on(), ana).find((s) => !s.sick)?.personId).toBe(cid);
    expect(await handOver(db, ana, day, cid, true)).toBe(false);
    await notSick(db, ana, day);
    expect(await on()).toMatchObject([{ personId: ana, sick: false }]);
    // A plain swap leaves nothing behind.
    await handOver(db, ana, day, ben, false);
    expect(await on()).toMatchObject([{ personId: ben, coversId: null }]);

    // The next week gets the usual people, not the covers, and keeps what is there.
    await handOver(db, ben, day, cid, true);
    await planShift(db, ana, "2027-03-17", { from: "10:00", until: "18:00" });
    await planShift(db, ana, day, times);
    expect(await copyWeekBefore(db, "2027-03-15")).toBe(1);
    expect(await on("2027-03-17")).toMatchObject([
      { personId: ana, from: "10:00" },
      { personId: ben, sick: false, coversId: null },
    ]);
    expect(plannedMinutes({ from: "23:00", until: "07:00" })).toBe(480);

    // The clock next to the plan.
    const at = (time: string, d = day) => new Date(`${d}T${time}:00+05:30`);
    const plan = await on();
    const seen = async (id: number, now: Date) =>
      attendanceOf(id, day, plan, await readWorked(db, day, day, undefined, now), now);
    expect(await seen(ana, at("07:05"))).toBeNull();
    expect(await seen(ana, at("07:30"))).toEqual({ state: "missing", isNow: true });
    const shift = (await startShift(db, ana, at("07:40")))!;
    expect(await seen(ana, at("08:00"))).toMatchObject({ state: "in", isLate: true, isNow: true });
    await endShift(db, shift, at("15:00"));
    expect(await seen(cid, at("20:00"))).toEqual({ state: "missing", isNow: false });
    expect(await saveHours(db, null, ana, day, { from: "14:00", until: "16:00" }, at("20:00"))).toMatch(/already/);
    expect(await saveHours(db, null, ana, day, { from: "19:00", until: "21:00" }, at("20:00"))).toMatch(/not over/);
    expect(await saveHours(db, shift, ana, day, { from: "07:00", until: "15:30" }, at("20:00"))).toBeNull();
    expect((await readWorked(db, day, day, ana, at("20:00"))).map((w) => w.minutes)).toEqual([510]);

    // A night goes on after the question at 4:00, and belongs to the evening before.
    const night = "2027-03-20";
    await planShift(db, ben, night, { from: "23:00", until: "07:00" });
    await startShift(db, ben, at("22:55", night));
    const second = (await startShift(db, ben, at("04:10", "2027-03-21")))!;
    await endShift(db, second, at("07:00", "2027-03-21"));
    const nights = await readRoster(db, night, "2027-03-21");
    const hours = await readWorked(db, night, "2027-03-21", ben, at("12:00", "2027-03-21"));
    expect(hours.map((w) => w.minutes)).toEqual([315, 170]);
    expect(attendanceOf(ben, night, nights, hours)).toMatchObject({ isLate: false, until: at("07:00", "2027-03-21") });
    expect(attendanceOf(ben, "2027-03-21", nights, hours)).toBeNull();

    // A gardener doesn't clock in, so shifts count once they are over.
    const gus = (await savePerson(db, null, { name: "Gus", position: "Gardener", clocksIn: false }))!.id;
    expect(await startShift(db, gus, at("07:00"))).toBeNull();
    await planShift(db, gus, day, times);
    const counts = async (now: Date) => assumedShifts(gus, await on(), [], now).length;
    expect([await counts(at("14:59")), await counts(at("15:00"))]).toEqual([0, 1]);
    for (const id of [ana, ben, cid]) await removePerson(db, id);
    expect(await hasTeam(db)).toBe(false);
    await removePerson(db, gus);
  });

  it("keeps earlier salaries, and counts each day of a month", async () => {
    const { id } = (await savePerson(db, null, { name: "Dev", position: "Chef" }))!;
    const cost = async (start: string, end: string) => (await salaryCost(db, start, end)).get(id);
    await setSalary(db, id, "2027-04-01", 60_000_00);
    await setSalary(db, id, "2027-06-16", 90_000_00);
    expect(await cost("2027-03-01", "2027-03-31")).toBeUndefined();
    expect(await cost("2027-04-01", "2027-04-30")).toBe(60_000_00);
    expect(await cost("2027-06-01", "2027-06-30")).toBe(75_000_00);
    expect(await cost("2027-06-01", "2027-06-10")).toBe(20_000_00);

    // The last day is paid, and someone who comes back earns the same again.
    const at = (day: string) => new Date(`${day}T12:00:00+05:30`);
    await removePerson(db, id, at("2027-09-10"));
    expect(await cost("2027-09-01", "2027-09-30")).toBe(30_000_00);
    expect(await cost("2027-10-01", "2027-10-31")).toBeUndefined();
    await bringBack(db, id, at("2027-11-16"));
    expect(await cost("2027-11-01", "2027-11-30")).toBe(45_000_00);
    expect((await readSalaries(db, "2027-12-01")).get(id)).toEqual({ lkr: 90_000_00, fromDay: "2027-11-16" });
    await removePerson(db, id, at("2027-12-01"));

    // Never on a shared device, whatever its group may do.
    const groupId = (await writeGroup(db, null, { name: "Shared", can: ["salaries"], simple: true, codeLimit: null }))!;
    const password = await addStaff(db, { name: "Shared", username: "shared", groupId });
    const who = (await whoIs(db, (await signIn(db, "shared", password!))!))!;
    expect(who.can).toEqual(["team"]);
    await removeStaff(db, who.id);
    await removeGroup(db, groupId);
  });

  it("keeps managers to discount codes of 10%, but not the owner", async () => {
    const password = await addStaff(db, { name: "Mia", username: "mia", groupId: 1 });
    const manager = (await whoIs(db, (await signInFully(db, "mia", password!))!))!;
    expect(manager).toMatchObject({ group: "Managers", codeLimit: 10 });
    expect(mayGiveCode(manager, 10)).toBe(true);
    expect(mayGiveCode(manager, 11)).toBe(false);
    // Nor can they get around it by making a login in a group with a higher limit.
    const others = { can: complete(["discounts"]) };
    expect(mayManage(manager, { ...others, codeLimit: 10 })).toBe(true);
    expect(mayManage(manager, { ...others, codeLimit: 20 })).toBe(false);
    expect(mayManage(manager, { ...others, codeLimit: null })).toBe(false);
    expect(mayManage(manager, { can: ["orders"], codeLimit: null })).toBe(true);
    await removeStaff(db, manager.id);

    const owner = (await whoIs(db, (await signInFully(db, "owner", process.env.OWNER_PASSWORD!))!))!;
    expect(mayGiveCode(owner, 90)).toBe(true);
  });

  it("changes, moves between and deletes groups", async () => {
    const id = (await writeGroup(db, null, { name: "Night desk", can: complete(["leave-owing"]), simple: false, codeLimit: null }))!;
    const made = (await readGroups(db)).find((g) => g.id === id);
    expect(made?.can).toEqual(["bookings", "check-in", "leave-owing"]);
    expect(await writeGroup(db, null, { name: "night desk", can: ["orders"], simple: false, codeLimit: null })).toBeNull();

    const password = await addStaff(db, { name: "Test", username: "test", groupId: 4 });
    const token = (await signIn(db, "test", password!))!;
    const person = (await whoIs(db, token))!;
    await moveToGroup(db, person.id, id);
    expect((await whoIs(db, token))?.can).toContain("check-in");
    // Taking something away counts at once, for people who are signed in too.
    await writeGroup(db, id, { name: "Night desk", can: ["bookings"], simple: false, codeLimit: null });
    expect(await whoIs(db, token)).toMatchObject({ can: ["bookings"], simple: false });

    expect(await removeGroup(db, id)).toBeNull();
    await removeStaff(db, person.id);
    expect(await removeGroup(db, id)).toBe("Night desk");
    // Nobody can move the owner into a group.
    await moveToGroup(db, 1, 4);
    const owner = await signInFully(db, "owner", "a-long-password-for-tests");
    expect(await whoIs(db, owner!)).toMatchObject({ groupId: null, simple: false });
  });

  it("takes a password the manager typed, and never keeps it readable", async () => {
    const person = { name: "Test Person", username: "test", groupId: 2 };
    expect(await addStaff(db, person, "blue lagoon 7")).toBe("blue lagoon 7");
    const [kept] = await db.select().from(staff).where(eq(staff.username, "test"));
    expect(kept.passwordHash).toMatch(/^pbkdf2\$/);
    expect(kept.passwordHash).not.toContain("lagoon");
    expect(await signIn(db, "test", "blue lagoon 8")).toBeNull();
    const token = await signIn(db, "test", "blue lagoon 7");
    expect(await whoIs(db, token!)).toMatchObject({ username: "test" });

    await resetPassword(db, kept.id, "green lagoon 9");
    expect(await whoIs(db, token!)).toBeNull();
    expect(await signIn(db, "test", "blue lagoon 7")).toBeNull();
    expect(await signIn(db, "test", "green lagoon 9")).not.toBeNull();
    const madeUp = await resetPassword(db, kept.id);
    expect(await signIn(db, "test", madeUp!)).not.toBeNull();
  });
});
