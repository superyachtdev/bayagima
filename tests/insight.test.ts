import { migrate } from "drizzle-orm/d1/migrator";
import { eq } from "drizzle-orm";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings, guests, mailingEmails, mailings } from "@/db/schema";
import { readForecast } from "@/lib/forecast";
import { asQuery, GuestFilter, inWords, readChoicesOf } from "@/lib/guest-filter";
import { findGuests, forgetGuest } from "@/lib/guests";
import { saveSettings } from "@/lib/hotel-settings";
import {
  agree,
  countChosen,
  newsEmail,
  openNews,
  planOwnMailings,
  readMailings,
  readNews,
  startMailing,
  stopNews,
} from "@/lib/news";
import { OwnReport, runReport } from "@/lib/own-reports";
import { addReview, answerReview, OURS, readReviewOf, readReviews, readScores, removeReview, writeReview } from "@/lib/reviews";

const NOW = new Date();
const day = (offset: number) => new Date(NOW.getTime() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

type Extra = Partial<typeof bookings.$inferInsert>;
const stay = (id: string, startsOn: string, endsOn: string, more: Extra = {}) =>
  db.insert(bookings).values({
    id, reference: id.toUpperCase(), roomTypeId: "hotel-1", status: "confirmed", startsOn, endsOn,
    adults: 2, children: 0, name: "Ana", email: "ana@x.example", phone: "", note: "", currency: "usd",
    totalCents: 10000, terms: "", heldUntil: NOW, createdAt: new Date(`${startsOn}T00:00:00Z`), ...more,
  });

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(guests).values([
    { id: "ana", name: "Ana", email: "ana@x.example", country: "Portugal", tags: ["Surfer"], birthday: day(0).slice(5) },
    { id: "ben", name: "Ben", email: "ben@x.example", country: "Norway", tags: ["Honeymoon", "Surfer"], birthday: day(0).slice(5) },
    { id: "cat", name: "Cat", email: "cat@x.example", country: "Portugal" },
  ]);
  await agree(db, "ana@x.example", "test");
  await agree(db, "cat@x.example", "test");
  // Ana was here a little over eleven months ago, and Cat last week.
  await stay("a1", day(-345), day(-343), { guestId: "ana", leftAt: NOW });
  await stay("c1", day(-9), day(-7), { guestId: "cat", email: "cat@x.example", leftAt: NOW, name: "Cat" });
}, 30_000);
afterAll(() => cloudflare.dispose());

const names = async (filter: object) => (await findGuests(db, "", GuestFilter.parse(filter))).map((g) => g.id).sort();

describe("choosing guests", () => {
  it("by tag, country, stays and how long ago", async () => {
    expect(await names({ tag: "Surfer" })).toEqual(["ana", "ben"]);
    expect(await names({ country: "portugal", stays: "1" })).toEqual(["ana", "cat"]);
    expect(await names({ away: "6" })).toEqual(["ana"]);
    expect(await names({ born: String(Number(day(0).slice(5, 7))), tag: "Honeymoon" })).toEqual(["ben"]);
    expect(await names({ stays: "x", tag: "" })).toHaveLength(3);
    const filter = GuestFilter.parse({ tag: "Surfer", away: "6" });
    expect([inWords(filter), asQuery(filter)]).toEqual(["Surfer, not here for 6 months", "tag=Surfer&away=6"]);
    expect(await readChoicesOf(db)).toEqual({ tags: ["Honeymoon", "Surfer"], countries: ["Norway", "Portugal"] });
  });

  it("writes only to those who agreed, and to nobody without a choice", async () => {
    const filter = GuestFilter.parse({ tag: "Surfer" });
    const mail = { audience: "chosen" as const, subject: "Waves", body: "Good waves now", offerCode: "", who: "W" };
    expect([await countChosen(db, filter), await countChosen(db, {})]).toEqual([1, 0]);
    expect(await startMailing(db, mail, NOW, {})).toBe(0);
    expect(await startMailing(db, mail, NOW, filter)).toBe(1);
    const [{ mailing }] = await readMailings(db);
    expect(mailing.about).toBe("Surfer");
    // The button leads through our site, so that we can count it.
    const { key } = (await readNews(db, "ana@x.example"))!;
    expect(newsEmail(mailing, null, "ana@x.example", "https://h.example", key).html).toContain(`/news/${key}/go/${mailing.id}`);
    expect(await openNews(db, "wrong", mailing.id)).toBe("");
    await openNews(db, key, mailing.id, NOW);
    await db.update(mailingEmails).set({ sentAt: NOW });
    await stay("a2", day(20), day(22), { guestId: "ana", createdAt: new Date(NOW.getTime() + 1000) });
    expect(await readMailings(db)).toMatchObject([{ sent: 1, opened: 1, booked: 1 }]);
    await db.delete(bookings).where(eq(bookings.id, "a2"));
    await db.delete(mailings);
  });
});

describe("emails that go by themselves", () => {
  it("go once, only to those who agreed, and only while they are on", async () => {
    await planOwnMailings(db, NOW);
    expect(await db.select().from(mailings)).toEqual([]);
    await saveSettings(db, { mailBirthday: true, mailMissed: true, missedMonths: 11 });
    await planOwnMailings(db, NOW);
    await planOwnMailings(db, NOW);
    const sent = await db
      .select({ kind: mailings.audience, email: mailingEmails.email })
      .from(mailings)
      .innerJoin(mailingEmails, eq(mailingEmails.mailingId, mailings.id));
    // Ben never said yes, and Cat was here last week.
    expect(sent).toEqual([
      { kind: "birthday", email: "ana@x.example" },
      { kind: "missed", email: "ana@x.example" },
    ]);
    // Next month is another mailing, but not another email.
    await planOwnMailings(db, new Date(NOW.getTime() + 10 * 86_400_000));
    expect(await db.select().from(mailingEmails)).toHaveLength(2);
    await stopNews(db, "ana@x.example");
    expect(await countChosen(db, { tag: "Surfer" })).toBe(0);
    await saveSettings(db, { mailBirthday: false, mailMissed: false });
  });
});

describe("reviews", () => {
  it("come once from a guest who has left, and from other sites", async () => {
    await stay("here", day(-1), day(3), { guestId: "ben", arrivedAt: NOW });
    expect(await writeReview(db, "here", { stars: 5, text: "" }, NOW)).toBe(false);
    expect(await writeReview(db, "c1", { stars: 4, text: "Lovely" }, NOW)).toBe(true);
    expect(await writeReview(db, "c1", { stars: 1, text: "Again" }, NOW)).toBe(false);
    const own = await readReviewOf(db, { id: "c1", leftAt: NOW }, NOW);
    expect(own).toMatchObject({ canWrite: false, mine: { stars: 4, text: "Lovely", name: "Cat" } });
    await addReview(db, { site: "Google", day: day(-2), name: "Dee", stars: 1, text: "Loud" });
    expect(await readScores(db, day(0))).toMatchObject({ count: 2, average: 2.5 });
    const open = await readReviews(db, true);
    expect(open.map((r) => r.review.site)).toEqual([OURS, "Google"]);
    expect(await removeReview(db, open[0].review.id)).toEqual([]);
    await answerReview(db, open[1].review.id, "W", NOW);
    expect(await readReviews(db, true)).toHaveLength(1);
    expect(await removeReview(db, open[1].review.id)).toHaveLength(1);
    await db.delete(bookings).where(eq(bookings.id, "here"));
    expect(await forgetGuest(db, "cat", day(0))).toBe("owing");
  });
});

describe("reports", () => {
  it("spread a stay over its nights, and add up to its price", async () => {
    await stay("r1", "2030-01-30", "2030-02-02", { totalCents: 10000, extrasCents: 500, planName: "Breakfast" });
    await stay("r2", "2030-02-01", "2030-02-02", { totalCents: 7000 });
    const run = (more: object) =>
      runReport(db, OwnReport.parse({ from: "2030-01-01", to: "2030-02-28", by: "month", show: "stays,room", ...more }));
    const { rows, total } = await run({});
    expect(rows.map((r) => [r.name, r.values.stays, r.values.nights, r.values.room])).toEqual([
      ["January 2030", 1, 2, 6667],
      ["February 2030", 2, 2, 10333],
    ]);
    expect(total.values).toMatchObject({ stays: 2, nights: 4, room: 17000, extras: 500, total: 17500, guests: 4, night: 4250 });
    expect((await run({ by: "rate" })).rows.map((r) => r.name)).toEqual(["Breakfast", "Usual price"]);
    expect((await run({ to: "2030-01-31" })).total.values.room).toBe(6667);
    expect(OwnReport.safeParse({ from: "2030-02-01", to: "2030-01-01", by: "month", show: "room" }).success).toBe(false);
    expect(OwnReport.safeParse({ from: "2030-01-01", to: "2030-01-02", by: "name", show: "room" }).success).toBe(false);
  });

  it("guess a month from last year only with enough stays", async () => {
    const make = (id: string, start: string, end: string, booked: string) =>
      stay(id, start, end, { createdAt: new Date(`${booked}T00:00:00Z`), totalCents: 100000 });
    await make("f1", "2031-06-01", "2031-06-11", "2031-01-10");
    expect((await readForecast(db, "2032-02-01", 6))[4]).toMatchObject({ now: { nights: 0 }, expected: null });
    await make("f2", "2031-06-11", "2031-06-25", "2031-05-01");
    await make("f3", "2032-06-01", "2032-06-06", "2032-01-05");
    const june = (await readForecast(db, "2032-02-01", 6))[4];
    // Then 10 of the 24 nights were booked by now, and this year there are 5.
    expect(june).toMatchObject({
      name: "June 2032",
      now: { nights: 5, cents: 100000 },
      lastYear: { then: 10, nights: 24 },
      expected: { nights: 12, cents: 240000 },
    });
  });
});
