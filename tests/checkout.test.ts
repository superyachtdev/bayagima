import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings } from "@/db/schema";
import { isAdClick } from "@/lib/ad-tags";
import { countedSince, countStep, isRobot, readCheckout, Seen } from "@/lib/checkout";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => cloudflare.dispose());

describe("the way to a booking", () => {
  it("adds up visits by day, in Sri Lanka's time", async () => {
    expect(await countedSince(db)).toBe(null);
    const at = new Date("2027-01-10T06:00:00Z");
    await countStep(db, { stay: "site", step: "opened", fromAd: true }, at);
    for (const fromAd of [true, false, false]) await countStep(db, { stay: "villa", step: "opened", fromAd }, at);
    await countStep(db, { stay: "villa", step: "dates", fromAd: true }, at);
    // Already February there.
    await countStep(db, { stay: "villa", step: "opened", fromAd: false }, new Date("2027-01-31T20:00:00Z"));
    const { site, villa, hotel } = await readCheckout(db, "2027-01");
    expect(site).toEqual({ all: 1, fromAd: 1 });
    expect(villa).toMatchObject({ opened: { all: 3, fromAd: 1 }, dates: { all: 1, fromAd: 1 }, details: { all: 0 } });
    expect(hotel.opened.all).toBe(0);
    expect((await readCheckout(db, "2027-02")).villa.opened.all).toBe(1);
    expect(await countedSince(db)).toBe("2027-01-10");
  });

  it("lists who left at the payment once, and not those who paid in the end", async () => {
    const book = (id: string, email: string, hour: number, more: Partial<typeof bookings.$inferInsert> = {}) =>
      db.insert(bookings).values({
        id, reference: id, roomTypeId: "villa", status: "expired", startsOn: "2027-03-01", endsOn: "2027-03-03",
        adults: 0, children: 0, name: id, email, phone: "", note: "", currency: "usd", totalCents: 100, terms: "",
        heldUntil: new Date(), createdAt: new Date(Date.UTC(2027, 0, 12, hour)), ...more,
      });
    await book("left1", "a@x.example", 1, { fromAd: true });
    await book("left2", "A@x.example", 2);
    await book("tried", "b@x.example", 1);
    await book("paid", "b@x.example", 2, { status: "confirmed", paidCents: 100 });
    await book("refunded", "c@x.example", 1, { status: "cancelled", paidCents: 100 });
    await book("staff", "d@x.example", 1, { source: "staff" });
    await book("room1", "e@x.example", 1, { roomTypeId: "hotel-1", groupId: "room1", status: "held" });
    await book("room2", "e@x.example", 1, { roomTypeId: "hotel-1", groupId: "room1", status: "held" });
    const { villa, hotel, left } = await readCheckout(db, "2027-01");
    expect(villa).toMatchObject({ payment: { all: 3, fromAd: 1 }, paid: { all: 2, fromAd: 0 } });
    expect(hotel.payment.all).toBe(1);
    expect(left.map((b) => [b.id, b.how, b.tries, b.fromAd])).toEqual([
      ["left2", "left", 2, true],
      ["room1", "paying", 1, false],
    ]);
  });

  it("knows an ad click and a robot, and takes nothing else", () => {
    expect(["?gclid=x", "?a=1&gbraid=x", "?gad_source=1"].every(isAdClick)).toBe(true);
    expect(["", "?utm_source=ig", "?fbclid=x"].some(isAdClick)).toBe(false);
    expect(isRobot("Mozilla/5.0 (compatible; AdsBot-Google)")).toBe(true);
    expect(isRobot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1")).toBe(false);
    expect(Seen.safeParse({ stay: "site", step: "dates", fromAd: false }).success).toBe(false);
    expect(Seen.safeParse({ stay: "villa", step: "paid", fromAd: false }).success).toBe(false);
  });
});
