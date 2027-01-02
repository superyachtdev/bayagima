import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingEmails, bookingNights, bookings, calendarFeeds, laterPayments } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import { planStayEmails, readPayBy, sendWaiting } from "@/lib/booking-emails";
import { cancelBooking, readBooking, settle, startBooking, type Services, type Stay } from "@/lib/bookings";
import { canCancel, guestCancels, readFee, readRefund } from "@/lib/guest-cancel";
import { chargeSecondHalves, settleLater, startLaterPayment } from "@/lib/later-payments";
import { saveRoomType } from "@/lib/rate-store";
import { depositOf, halfRule } from "@/lib/rates";
import { readRefundState, readStuckRefunds } from "@/lib/refunds";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
/** Noon in Sri Lanka. */
const on = (day: string) => new Date(`${day}T06:30:00Z`);
const SITE = "https://villa.example";
const settings = { key: "re_test", from: "Bayagima <b@villa.example>", us: ["us@villa.example"] };
/** Three nights, an odd number of cents. The guest arrives on 3 March. */
const TOTAL = 3 * 103901;
const [FIRST, SECOND] = [155852, 155851];
const [LAST_TO_CANCEL, CHARGED_ON] = ["2027-02-01", "2027-02-02"];

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
let sent: { to: string[]; subject: string; text: string }[];

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.delete(bookings);
  await db.update(calendarFeeds).set({ lastAttemptAt: null, lastSuccessAt: null, lastError: null });
  await saveRoomType(db, VILLA, {
    offPeakCents: 103901,
    peakCents: 103901,
    cleaningCents: 0,
    minNights: 2,
    noticeDays: 1,
    terms: "Cancel up to 30 days before.",
    cancelDays: 30,
    bookable: true,
  });
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: "https://airbnb.example/1.ics" };
  sent = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.resend.com/")) {
      return new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    }
    sent.push(JSON.parse(String(init!.body)));
    return Response.json({ id: "1" });
  });
});

const start = (more: Partial<Stay> = {}, now = NOW) =>
  startBooking(
    services,
    {
      arrive: "2027-03-03",
      leave: "2027-03-06",
      room: VILLA,
      adults: 0,
      children: 0,
      name: "Test Guest",
      email: "guest@example.com",
      phone: "+61 400 000 000",
      note: "",
      total: TOTAL,
      pay: "half",
      ...more,
    },
    SITE,
    now,
  );
async function book(more: Partial<Stay> = {}) {
  const started = await start(more);
  if (!started.ok) throw new Error(started.reason);
  fake.guestPays(started.id);
  await settle(services, started.id, NOW);
  return started.id;
}
const charge = (day: string) => chargeSecondHalves(services, on(day));
const paidOf = async (id: string) => (await readBooking(db, id))!.paidCents;
const send = async (day: string) => {
  sent = [];
  await planStayEmails(db, on(day));
  await sendWaiting(db, settings, SITE, on(day));
  return sent;
};

describe("paying half", () => {
  it("is only for stays that can still be cancelled", async () => {
    const rule = halfRule(30);
    expect(depositOf(TOTAL, rule, "2027-03-03", LAST_TO_CANCEL)).toEqual({ cents: FIRST, balanceOn: CHARGED_ON });
    expect(depositOf(TOTAL, rule, "2027-03-03", CHARGED_ON)).toBeNull();
    expect(halfRule(null)).toBeNull();
    // The page was open overnight. They are not charged more than they chose.
    expect(await start({}, on(CHARGED_ON))).toEqual({ ok: false, reason: "half" });
  });

  it("charges half, keeps the card, and saves what the guest agreed to", async () => {
    const id = await book();
    expect(fake.charged(id)).toBe(FIRST);
    expect(fake.lastCheckout).toMatchObject({
      customer_creation: "always",
      payment_intent_data: { setup_future_usage: "off_session", capture_method: "manual" },
    });
    const booking = (await readBooking(db, id))!;
    expect(booking).toMatchObject({ status: "confirmed", totalCents: TOTAL, paidCents: FIRST, balanceOn: CHARGED_ON });
    expect(booking.terms).toContain("US$1,558.51, to the same card on 2 February 2027");
    const emails = await send("2027-01-01");
    expect(emails.find((e) => e.to[0] === "guest@example.com")!.text).toContain(
      "Second half: US$1,558.51, charged to the same card on Tuesday, 2 February 2027",
    );
  });

  it("does not keep the card of a guest who pays in full", async () => {
    const id = await book({ pay: "" });
    expect(fake.charged(id)).toBe(TOTAL);
    expect(fake.lastCheckout).not.toHaveProperty("customer_creation");
    expect((await readBooking(db, id))!.terms).toBe("Cancel up to 30 days before.");
    await charge(CHARGED_ON);
    expect(fake.offSession).toEqual([]);
  });

  it("gives back the first half less the fee, and then charges nothing", async () => {
    const id = await book();
    const refund = (await readRefund(services, [(await readBooking(db, id))!]))!;
    expect(refund.refundCents).toBeLessThan(FIRST);
    expect(await guestCancels(services, id, refund.refundCents, on(LAST_TO_CANCEL))).toBe("done");
    expect(fake.refunded).toBe(refund.refundCents);
    await charge(CHARGED_ON);
    expect(fake.offSession).toEqual([]);
  });
});

describe("the second half", () => {
  it("is charged once, on the day after the last day to cancel", async () => {
    const id = await book();
    await charge(LAST_TO_CANCEL);
    expect(await paidOf(id)).toBe(FIRST);
    await Promise.all([charge(CHARGED_ON), charge(CHARGED_ON), charge(CHARGED_ON)]);
    await charge(CHARGED_ON);
    await charge("2027-02-03");
    expect(fake.offSession.map((p) => p.amount)).toEqual([SECOND]);
    expect(await paidOf(id)).toBe(TOTAL);
    expect(canCancel((await readBooking(db, id))!, on(CHARGED_ON))).toBe("late");
  });

  it("starts on midnight in Sri Lanka", async () => {
    const id = await book();
    await chargeSecondHalves(services, new Date("2027-02-01T18:29:00Z"));
    expect(await paidOf(id)).toBe(FIRST);
    await chargeSecondHalves(services, new Date("2027-02-01T18:31:00Z"));
    expect(await paidOf(id)).toBe(TOTAL);
  });

  it("is not charged twice when Stripe's answer is lost, even on another day", async () => {
    const id = await book();
    fake.losesAnswer = true;
    await charge(CHARGED_ON);
    expect(await paidOf(id)).toBe(FIRST);
    // The guest can't pay it as well while we don't know.
    await expect(startLaterPayment({ ...services, stripe: down() }, id, SITE, on(CHARGED_ON))).rejects.toThrow();
    fake.losesAnswer = false;
    await charge("2027-02-04");
    expect(fake.offSession).toHaveLength(1);
    expect(await paidOf(id)).toBe(TOTAL);
    expect(await db.select().from(bookingEmails).where(eq(bookingEmails.kind, "unpaid"))).toEqual([]);
  });

  it("tries a refused card on three days, then cancels and keeps the first half", async () => {
    const id = await book();
    await send("2027-01-01");
    fake.declines = true;
    await charge(CHARGED_ON);
    const first = await send(CHARGED_ON);
    expect(first.map((e) => e.to[0]).sort()).toEqual(["guest@example.com", "us@villa.example"]);
    expect(first[0].text + first[1].text).toContain(`Pay the second half: ${SITE}/reserve/booking/${id}`);
    expect(first.every((e) => e.text.includes("Thursday, 4 February 2027"))).toBe(true);
    for (const day of ["2027-02-02", "2027-02-03", "2027-02-04"]) await charge(day);
    expect(fake.offSession).toHaveLength(3);
    expect(await send("2027-02-04")).toEqual([]);
    expect(await readBooking(db, id)).toMatchObject({ status: "confirmed", paidCents: FIRST });

    await Promise.all([charge("2027-02-05"), charge("2027-02-05")]);
    expect(fake.offSession).toHaveLength(3);
    expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", paidCents: FIRST, refundedCents: 0 });
    expect(fake.refunded).toBe(0);
    expect(await db.select().from(bookingNights)).toEqual([]);
    const last = await send("2027-02-05");
    expect(last.map((e) => e.to[0]).sort()).toEqual(["guest@example.com", "us@villa.example"]);
    expect(last.find((e) => e.to[0] === "guest@example.com")!.text).toContain("Paid, not refunded: US$1,558.52");
  });

  it("does not cancel before the guest has heard about it", async () => {
    const id = await book();
    fake.declines = true;
    await charge(CHARGED_ON);
    await charge("2027-02-10");
    expect((await readBooking(db, id))!.status).toBe("confirmed");
    await send("2027-02-04");
    expect(await readPayBy(db, id)).toEqual({ day: "2027-02-06", told: true });
    await charge("2027-02-06");
    expect((await readBooking(db, id))!.status).toBe("confirmed");
    await charge("2027-02-07");
    expect((await readBooking(db, id))!.status).toBe("cancelled");
  });

  it("does not cancel while the guest is paying, or after the last try went through", async () => {
    const id = await book();
    fake.declines = true;
    await charge(CHARGED_ON);
    await send(CHARGED_ON);
    const pay = (await startLaterPayment(services, id, SITE, on("2027-02-04")))!;
    await charge("2027-02-05");
    expect((await readBooking(db, id))!.status).toBe("confirmed");
    fake.guestPays(pay);
    await settleLater(services, pay, on("2027-02-05"));
    await charge("2027-02-06");
    expect(await readBooking(db, id)).toMatchObject({ status: "confirmed", paidCents: TOTAL });
  });

  it("lets the guest pay after the card was refused, and refunds from both payments", async () => {
    const id = await book();
    fake.declines = true;
    await charge(CHARGED_ON);
    const pay = (await startLaterPayment(services, id, SITE, on(CHARGED_ON)))!;
    // No automatic try while the guest has the page open.
    await charge("2027-02-03");
    expect(fake.offSession).toHaveLength(1);
    fake.guestPays(pay);
    await Promise.all([1, 2].map(() => settleLater(services, pay, on("2027-02-03"))));
    expect(await paidOf(id)).toBe(TOTAL);
    await charge("2027-02-04");
    expect(fake.offSession).toHaveLength(1);

    const booking = (await readBooking(db, id))!;
    expect(await readFee(services, booking)).toMatchObject({ onlineCents: TOTAL });
    fake.refundStatus = "pending";
    expect(await cancelBooking(services, id, TOTAL)).toEqual({ byHand: 0 });
    expect(fake.refunded).toBe(TOTAL);
    const cancelled = (await readBooking(db, id))!;
    expect(cancelled.refundedCents).toBe(TOTAL);
    expect(await readRefundState(services, cancelled)).toBe("waiting");
    expect(await readStuckRefunds(services.stripe, db, on("2027-02-04"))).toHaveLength(1);
  });

  it("gives the money back if staff cancel in the same second", async () => {
    const id = await book();
    const create = fake.paymentIntents.create;
    fake.paymentIntents.create = async (...args) => {
      const payment = await create(...args);
      await cancelBooking(services, id, 0);
      return payment;
    };
    await charge(CHARGED_ON);
    expect(fake.refunded).toBe(SECOND);
    expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", paidCents: FIRST });
  });

  it("is announced three days before", async () => {
    const id = await book();
    await send("2027-01-01");
    expect(await send("2027-01-29")).toEqual([]);
    const [email, ...more] = await send("2027-01-30");
    expect(more).toEqual([]);
    expect(email.text).toContain("on Tuesday, 2 February 2027 we charge the second half");
    expect(email.text).toContain("Last day to cancel online: Monday, 1 February 2027");
    expect(await send("2027-01-31")).toEqual([]);
    expect(await db.select().from(laterPayments).where(eq(laterPayments.bookingId, id))).toEqual([]);
  });
});

/** Stripe while nothing gets through. */
function down(): Stripe {
  const stripe = new FakeStripe();
  stripe.down = true;
  return stripe as unknown as Stripe;
}
