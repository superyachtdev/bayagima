import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingEmails, bookings, mailingEmails, mailings, sentEmails } from "@/db/schema";
import { keepSent, sendWaiting } from "@/lib/booking-emails";
import { readBooking } from "@/lib/bookings";
import { readComms } from "@/lib/comms";
import { exportGuest, forgetGuest, linkGuests } from "@/lib/guests";
import { receive, reply, writeFromPage } from "@/lib/inbox";

const NOW = new Date("2027-01-10T06:00:00Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const URL_HERE = "https://villa.example";
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

const add = (id: string, name: string, more: Partial<typeof bookings.$inferInsert> = {}) =>
  db.insert(bookings).values({
    id, reference: id.toUpperCase(), roomTypeId: "hotel-1", status: "confirmed", startsOn: "2027-01-12",
    endsOn: "2027-01-14", adults: 2, children: 0, name, email: `${name}@x.example`, phone: "", note: "",
    currency: "usd", totalCents: 0, terms: "", heldUntil: NOW, createdAt: NOW, ...more,
  });
const comms = async (id: string) => readComms(db, (await readBooking(db, id))!);

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  vi.stubGlobal("fetch", async () => Response.json({ id: "1" }));
  await add("a1", "Ana", { phone: "+94 77-123 4567" });
  await add("b1", "Ben");
}, 30_000);
afterAll(() => {
  vi.unstubAllGlobals();
  return cloudflare.dispose();
});

describe("guest comms", () => {
  it("shows emails, chat and WhatsApp of one guest in order, both ways", async () => {
    // They asked by email before they had a booking, so that one is linked to nothing.
    await receive(db, { channel: "email", address: "ana@x.example", name: "Ana", text: "Is there a pool?", subject: "Pool", isSure: false }, at(-60));
    await db.insert(bookingEmails).values([
      { bookingId: "a1", kind: "guest", createdAt: NOW },
      { bookingId: "a1", kind: "us", createdAt: NOW },
    ]);
    await sendWaiting(db, { key: "k", from: "b@x.example", us: ["us@x.example"] }, URL_HERE, at(1));
    await writeFromPage(db, "a1", "We land at 9", at(2));
    await receive(db, { channel: "whatsapp", address: "94771234567", name: "Ana", text: "Hello" }, at(3));
    await writeFromPage(db, "b1", "Not for Ana", at(4));
    await keepSent(db, { bookingId: "a1", kind: "invoice", at: at(5), who: "Tim" }, {
      to: ["ana@x.example"], replyTo: "", subject: "Your invoice 7", html: "", text: "Total",
    });

    const { list, conversation } = await comms("a1");
    expect(list.map((c) => [c.how, c.isOurs, c.isLetter ? c.subject.split(",")[0] : c.text])).toEqual([
      ["Email", false, "Is there a pool?"],
      ["Email", true, expect.any(String)],
      ["Website chat", false, "We land at 9"],
      ["WhatsApp", false, "Hello"],
      ["Email", true, "Your invoice 7"],
    ]);
    expect(list[1].text).toContain("A1");
    expect(list[4].who).toBe("Tim");
    // The email about a new booking that goes to us is not something the guest got.
    expect(await db.$count(sentEmails)).toBe(2);

    await reply(db, conversation!, { text: "Hi", who: "Tim", url: URL_HERE }, at(6)).catch(() => {});
    expect((await comms("b1")).list.map((c) => c.text)).toEqual(["Not for Ana"]);
  });

  it("shows older emails without their text, and says when one did not arrive", async () => {
    await db.insert(bookingEmails).values([
      { bookingId: "b1", kind: "guest", createdAt: at(-90), sentAt: at(-89) },
      { bookingId: "b1", kind: "before", createdAt: at(-50), triedAt: at(-49), error: "No such address" },
    ]);
    const [{ id }] = await db
      .insert(mailings)
      .values({ at: at(-20), who: "Tim", audience: "agreed", subject: "News", body: "The pool is open", offerCode: "" })
      .returning();
    await db.insert(mailingEmails).values({ mailingId: id, email: "ben@x.example", sentAt: at(-20) });
    const { list } = await comms("b1");
    expect(list.slice(0, 3)).toMatchObject([
      { subject: "Booking confirmation", text: "", problem: undefined },
      { subject: "Before the stay", problem: "Not delivered: No such address" },
      { subject: "News", text: "The pool is open" },
    ]);
  });

  it("puts rooms booked together in one place", async () => {
    await add("c1", "Cy", { groupId: "c1" });
    await add("c2", "Cy", { groupId: "c1" });
    await writeFromPage(db, "c1", "Two rooms", at(1));
    expect((await comms("c2")).list.map((c) => c.text)).toEqual(["Two rooms"]);
  });

  it("gives the guest their copies, and deletes them with the guest", async () => {
    await linkGuests(db);
    const { guestId } = (await readBooking(db, "a1"))!;
    expect((await exportGuest(db, guestId!))?.emailsToThem).toHaveLength(2);
    expect(await forgetGuest(db, guestId!, "2027-02-01")).toBeNull();
    expect(await db.select().from(sentEmails).where(eq(sentEmails.bookingId, "a1"))).toEqual([]);
    expect((await comms("a1")).list.filter((c) => c.text)).toEqual([]);
  });
});
