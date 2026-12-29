import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingEmails, bookings, payments, roomTypes } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import { forGuest, readUnsent, sendWaiting } from "@/lib/booking-emails";
import { cancelBooking, readBooking, settle, startBooking, type Services, type Stay } from "@/lib/bookings";
import { guestCancels, readRefund } from "@/lib/guest-cancel";
import { HOTEL } from "@/lib/hotel";
import { saveRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const URL_HERE = "https://villa.example";
const settings = { key: "re_test", from: "Bayagima <b@villa.example>", us: ["us@villa.example"] };

type Sent = { to: string[]; reply_to: string; subject: string; html: string; text: string };
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
let sent: { once: string; email: Sent }[];
let resend: () => Response;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.delete(payments);
  await db.delete(bookings);
  await saveRoomType(db, VILLA, { terms: "Full refund up to 30 days before.", cancelDays: null, bookable: true });
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: "https://airbnb.example/1.ics" };
  sent = [];
  resend = () => Response.json({ id: "1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.resend.com/")) {
      return new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    }
    const headers = init!.headers as Record<string, string>;
    sent.push({ once: headers["Idempotency-Key"], email: JSON.parse(String(init!.body)) });
    return resend();
  });
});

async function book(more: Partial<Stay> = {}, pays = true) {
  const stay = {
    arrive: "2027-02-03",
    leave: "2027-02-06",
    room: VILLA,
    adults: 0,
    children: 0,
    name: "Test Guest",
    email: "guest@example.com",
    phone: "+61 400 000 000",
    note: "",
    total: 3 * 103900,
    ...more,
  };
  const result = await startBooking(services, stay, URL_HERE, NOW);
  if (!result.ok) throw new Error(result.reason);
  if (pays) fake.guestPays(result.id);
  await settle(services, result.id, later(5));
  return result.id;
}
const send = (minutes = 5) => sendWaiting(db, settings, URL_HERE, later(minutes));

describe("booking emails", () => {
  it("writes to the guest and to us once, however often Stripe reports the payment", async () => {
    const id = await book();
    await Promise.all([1, 2, 3].map(() => settle(services, id, later(5))));
    await Promise.all([send(), send(), send()]);
    await send(60);
    expect(sent.map((s) => s.email.to[0]).sort()).toEqual(["guest@example.com", "us@villa.example"]);

    const guest = sent.find((s) => s.email.to[0] === "guest@example.com")!.email;
    expect(guest.reply_to).toBe("contact@bayagima.com");
    expect(guest.text).toContain("Paid: US$3,117");
    expect(guest.text).toContain("Full refund up to 30 days before.");
    expect(guest.text).toContain(`${URL_HERE}/reserve/booking/${id}`);
    expect(guest.text).not.toContain("Guests:");
    const us = sent.find((s) => s.email.to[0] === "us@villa.example")!.email;
    expect(us.reply_to).toBe("guest@example.com");
    expect(us.text).toContain("+61 400 000 000");
    expect(us.text).toContain("Open the Airbnb calendar: https://www.airbnb.com/hosting/calendar");
  });

  it("says nothing about a booking that nobody paid for", async () => {
    await book({}, false);
    await send();
    expect(sent).toEqual([]);
  });

  it("writes about hotel rooms too, with the number of guests", async () => {
    const [type] = await db.select().from(roomTypes).where(eq(roomTypes.propertyId, HOTEL)).limit(1);
    await saveRoomType(db, type.id, { terms: "Terms", bookable: true, noticeDays: 1 });
    const id = await book({ room: type.id, adults: 2, total: 3 * type.offPeakCents * 1.1 });
    await send();
    expect(sent).toHaveLength(2);
    expect(sent[0].email.text).toContain("Guests: 2");
    expect(sent.some((s) => s.email.text.includes(`/staff/bookings/${id}`))).toBe(true);
  });

  it("tries again later when Resend refuses, and tells staff why", async () => {
    resend = () =>
      Response.json({ name: "validation_error", message: "The domain is not verified" }, { status: 403 });
    await book();
    await send();
    expect(sent).toHaveLength(2);
    expect((await readUnsent(db, later(6))).map((e) => e.error)).toEqual([
      "The domain is not verified (403)",
      "The domain is not verified (403)",
    ]);
    await send(6);
    expect(sent).toHaveLength(2);

    resend = () => Response.json({ id: "1" });
    await send(20);
    expect(sent).toHaveLength(4);
    // The same key as before, so that Resend cannot send it twice.
    expect(new Set(sent.map((s) => s.once)).size).toBe(2);
    expect(await readUnsent(db, later(21))).toEqual([]);
  });

  it("does not confirm a booking that was cancelled, or one from days ago", async () => {
    const id = await book();
    await cancelBooking(services, id, 0);
    await send();
    await book({ arrive: "2027-03-03", leave: "2027-03-06" });
    await send(4 * 24 * 60);
    expect(sent).toEqual([]);
    expect(await db.select().from(bookingEmails)).toHaveLength(4);
  });

  it("tells the guest and us when the guest cancels, and no longer confirms the stay", async () => {
    await saveRoomType(db, VILLA, { cancelDays: 30 });
    const id = await book();
    const booking = (await readBooking(db, id))!;
    expect(forGuest(booking, "The Villa", URL_HERE).text).toContain(
      "You can cancel on your booking page until Monday, 4 January 2027.",
    );
    const { refundCents } = (await readRefund(services.stripe, booking))!;
    await Promise.all([1, 2].map(() => guestCancels(services, id, refundCents, later(6))));
    await send(7);
    await send(60);
    expect(sent.map((s) => s.email.to[0]).sort()).toEqual(["guest@example.com", "us@villa.example"]);
    for (const { email } of sent) {
      expect(email.subject).toContain("Cancelled");
      expect(email.text).toContain(`Refund: ${money(refundCents, "usd")}`);
    }
  });

  it("keeps what guests type out of the page and the subject", async () => {
    await book({ name: "<b>Eve</b>\nBcc: x@example.com", note: "<script>alert(1)</script>" });
    await send();
    for (const { email } of sent) {
      expect(email.html).not.toMatch(/<b>|<script/);
      expect(email.subject).not.toContain("\n");
    }
  });
});
