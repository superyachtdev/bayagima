import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import {
  bookingEmails,
  bookings,
  charges,
  guests,
  hotelSettings,
  hotelSignups,
  invoices,
  mailingEmails,
  mailings,
  newsList,
  offers,
  payments,
  properties,
} from "@/db/schema";
import { makeInvoice, readBills, takePayment, type InvoiceContent } from "@/lib/bills";
import { readBooking, settle, startBooking, type Services, type Stay } from "@/lib/bookings";
import { isFromTimer, runClock } from "@/lib/clock";
import { deskListPage, readDeskList } from "@/lib/desk-list";
import {
  addStay,
  checkIn,
  checkOut,
  readDay,
  readPeople,
  readRegister,
  saveArrivalTime,
  specialDays,
  type NewStay,
} from "@/lib/front-desk";
import {
  exportGuest,
  findTwins,
  forgetGuest,
  mergeGuests,
  readGuest,
  saveGuest,
  type Guest,
} from "@/lib/guests";
import { VILLA } from "@/lib/availability";
import { HOTEL } from "@/lib/hotel";
import { HotelSettings, saveSettings } from "@/lib/hotel-settings";
import { invoiceEmail } from "@/lib/invoice-email";
import {
  agree,
  countAudiences,
  readMailings,
  readNews,
  sendNews,
  startMailing,
  stopByKey,
  stopMailing,
  stopNews,
} from "@/lib/news";
import { readOffer, readOffers, saveOffer, stopOffer } from "@/lib/offers";
import { saveRoomType } from "@/lib/rate-store";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const SUITE = "hotel-3";
const FIRST = "2027-02-03";
const LAST = "2027-02-06";
const at = (day: string, hour = 6) => new Date(Date.parse(`${day}T00:00:00Z`) + hour * 3_600_000);
const URL_HERE = "https://hotel.example";
const resend = { key: "re_test", from: "Bayagima <b@hotel.example>", us: ["us@hotel.example"] };
const PERSON = {
  name: "Ana Silva",
  nationality: "Portuguese",
  passport: "P123",
  bornOn: "1980-01-01",
  address: "1 Road",
};

type Sent = { to: string[]; subject: string; html: string; text: string; headers?: Record<string, string> };
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
let sent: Sent[];
let answer: () => Response;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
  await db.update(properties).set({ opensOn: "2027-01-15" }).where(eq(properties.id, HOTEL));
  await saveRoomType(db, SUITE, { offPeakCents: 38000, minNights: 1, terms: "Pay.", bookable: true });
}, 30_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await cloudflare.dispose();
});

beforeEach(async () => {
  await db.batch([
    db.delete(invoices),
    db.delete(charges),
    db.delete(payments),
    db.delete(bookings),
    db.delete(guests),
    db.delete(mailings),
    db.delete(newsList),
    db.delete(offers),
    db.delete(hotelSignups),
    db.delete(hotelSettings),
  ]);
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
  sent = [];
  answer = () => Response.json({ id: "1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return answer();
  });
});

const booked = async (more: Partial<NewStay> = {}) =>
  (await addStay(
    db,
    {
      roomTypeId: SUITE,
      stay: { start: FIRST, end: LAST },
      adults: 2,
      children: 0,
      name: "Ana Silva",
      email: "ana@example.com",
      phone: "+351 912 345 678",
      note: "",
      currency: "usd",
      totalCents: 90000,
      terms: "",
      ...more,
    },
    at("2027-01-20"),
  ))!;
const guestOf = async (id: string) => (await readBooking(db, id))!.guestId!;
const stayed = async (more: Partial<NewStay> = {}) => {
  const id = await booked(more);
  await checkIn(db, id, [PERSON], FIRST, at(FIRST));
  const { totalCents } = (await readBooking(db, id))!;
  await takePayment(db, { bookingId: id, bill: 1, cents: totalCents, method: "cash", who: "D" }, at(LAST));
  expect(await checkOut(db, id, LAST, false, at(LAST))).toBe(true);
  return id;
};
const online = (more: Partial<Stay> = {}) =>
  startBooking(
    services,
    {
      arrive: FIRST,
      leave: LAST,
      room: SUITE,
      adults: 2,
      children: 0,
      name: "Web Guest",
      email: "web@example.com",
      phone: "+61 400 000 000",
      note: "",
      total: 3 * 41800,
      ...more,
    },
    URL_HERE,
    at("2027-01-20"),
  );
const details = (g: Guest) => {
  const { id, createdAt, ...rest } = g;
  void id;
  void createdAt;
  return rest;
};

describe("one person, one profile", () => {
  it("finds the same phone number however it is written, and the same name", async () => {
    const first = await guestOf(await booked());
    await booked({ email: "", name: "A. Silva", phone: "00351-912345678" });
    await booked({ email: "other@example.com", name: "ANA SILVA", phone: "1", roomTypeId: "hotel-2" });
    await booked({ email: "no@example.com", name: "Someone Else", phone: "2", roomTypeId: "hotel-2" });
    const { guest } = (await readGuest(db, first))!;
    expect((await findTwins(db, guest)).map((g) => g.name).sort()).toEqual(["A. Silva", "ANA SILVA"]);
  });

  it("merges stays, notes and emails, and the old email still finds them", async () => {
    const keep = await guestOf(await booked());
    const other = await guestOf(await booked({ email: "ana@work.example", phone: "077 999 8888" }));
    const [a, b] = [(await readGuest(db, keep))!.guest, (await readGuest(db, other))!.guest];
    await saveGuest(db, keep, { ...details(a), allergies: "Nuts" });
    await saveGuest(db, other, { ...details(b), allergies: "Shellfish", birthday: "03-12" });

    expect(await mergeGuests(db, keep, keep)).toBe(false);
    expect(await mergeGuests(db, keep, other)).toBe(true);
    expect(await mergeGuests(db, keep, other)).toBe(false);
    const { guest, stays } = (await readGuest(db, keep))!;
    expect(stays).toHaveLength(2);
    expect(guest).toMatchObject({
      email: "ana@example.com",
      allergies: "Nuts; Shellfish",
      birthday: "03-12",
      notes: "Also: 077 999 8888",
    });
    const later = await booked({
      email: "ana@work.example",
      stay: { start: "2027-03-01", end: "2027-03-02" },
    });
    expect(await guestOf(later)).toBe(keep);
    expect(await db.select().from(guests)).toHaveLength(1);
  });

  it("names special days that fall in the stay, also over New Year", () => {
    const on = (birthday: string, startsOn: string, endsOn: string) =>
      specialDays({ birthday, anniversary: null, booking: { startsOn, endsOn } } as never);
    expect(on("02-04", FIRST, LAST)).toEqual(["Birthday on 4 February"]);
    expect(on("02-07", FIRST, LAST)).toEqual([]);
    expect(on("01-01", "2027-12-30", "2028-01-02")).toEqual(["Birthday on 1 January"]);
    expect(on("", FIRST, LAST)).toEqual([]);
  });

  it("tells the desk about earlier stays and when they arrive", async () => {
    await stayed();
    const id = await booked({ stay: { start: "2027-03-01", end: "2027-03-02" } });
    expect(await saveArrivalTime(db, id, "about 15:00")).toBe(true);
    const { arriving } = await readDay(db, "2027-03-01");
    expect(arriving).toMatchObject([{ staysBefore: 1, booking: { arrivalTime: "about 15:00" } }]);
    await checkIn(db, id, [PERSON], "2027-03-01", at("2027-03-01"));
    expect(await saveArrivalTime(db, id, "later")).toBe(false);
  });
});

describe("a guest’s data", () => {
  it("exports everything, and forgets everything except money", async () => {
    const id = await stayed();
    await agree(db, "ana@example.com", "Said so");
    const guest = await guestOf(id);
    const all = (await exportGuest(db, guest))!;
    expect(all.stays).toHaveLength(1);
    expect(all.peopleInTheRoom).toMatchObject([{ passport: "P123" }]);
    expect(all.news).toMatchObject([{ how: "Said so" }]);

    expect(await forgetGuest(db, guest, LAST)).toBeNull();
    expect(await readPeople(db, id)).toEqual([]);
    expect(await db.select().from(guests)).toEqual([]);
    expect(await db.select().from(newsList)).toEqual([]);
    expect(await readBooking(db, id)).toMatchObject({
      name: "Forgotten guest",
      email: "",
      phone: "",
      guestId: null,
      paidCents: 90000,
    });
    // The hourly work does not bring them back.
    await runClock(db, URL_HERE, at("2027-02-07"));
    expect(await db.select().from(guests)).toEqual([]);
  });

  it("keeps guests who are coming, here or still owe something", async () => {
    const id = await booked();
    const guest = await guestOf(id);
    expect(await forgetGuest(db, guest, FIRST)).toBe("coming");
    await checkIn(db, id, [PERSON], FIRST, at(FIRST));
    expect(await forgetGuest(db, guest, "2027-02-20")).toBe("coming");
    await checkOut(db, id, LAST, true, at(LAST));
    expect(await forgetGuest(db, guest, "2027-02-20")).toBe("owing");
  });

  it("lists who stayed for the authorities", async () => {
    await stayed();
    const names = async (start: string, end: string) =>
      (await readRegister(db, { start, end })).map((r) => r.person.name);
    expect(await names("2027-02-05", "2027-02-06")).toEqual(["Ana Silva"]);
    expect(await names("2027-02-07", "2027-02-14")).toEqual([]);
  });
});

describe("offers", () => {
  it("lowers the price on the website, and Stripe asks for the same", async () => {
    await saveOffer(db, HOTEL, { code: "BACK10", percent: 10, until: "2027-01-31" });
    expect(await online({ offer: "nonsense", total: 3 * 37620 })).toMatchObject({ reason: "price" });
    const started = await online({ offer: " back10 ", total: 3 * 37620 });
    if (!started.ok) throw new Error(started.reason);
    fake.guestPays(started.id);
    await settle(services, started.id, at("2027-01-20"));
    expect(fake.charged(started.id)).toBe(3 * 37620);
    expect(await readBooking(db, started.id)).toMatchObject({ offerCode: "BACK10", status: "confirmed" });
    expect(await readOffers(db)).toMatchObject([{ code: "BACK10", used: 1 }]);
  });

  it("gives the larger discount, not both, and ends in time", async () => {
    await saveOffer(db, HOTEL, { code: "BACK10", percent: 10, until: "2027-01-31" });
    await saveRoomType(db, SUITE, { longStayNights: 3, longStayPercent: 20 });
    const started = await online({ offer: "BACK10", total: 3 * 33440 });
    expect(started.ok).toBe(true);
    if (started.ok) expect(await readBooking(db, started.id)).toMatchObject({ offerCode: "" });
    await saveRoomType(db, SUITE, { longStayNights: 0, longStayPercent: 0 });
    expect(await readOffer(db, HOTEL, "BACK10", "2027-01-31")).not.toBeNull();
    expect(await readOffer(db, HOTEL, "BACK10", "2027-02-01")).toBeNull();
    await stopOffer(db, HOTEL, "BACK10");
    expect(await readOffer(db, HOTEL, "BACK10", "2027-01-31")).toBeNull();
  });

  it("keeps the villa's codes and the hotel's apart", async () => {
    await saveOffer(db, HOTEL, { code: "SUN", percent: 10, until: null });
    await saveOffer(db, VILLA, { code: "SUN", percent: 25, until: null });
    await stopOffer(db, HOTEL, "SUN");
    expect(await readOffer(db, HOTEL, "SUN", "2027-01-20")).toBeNull();
    expect(await readOffer(db, VILLA, "sun", "2027-01-20")).toMatchObject({ percent: 25 });
    expect(await readOffers(db, VILLA)).toMatchObject([{ code: "SUN", active: true, used: 0 }]);
  });
});

describe("emails around a stay", () => {
  const tick = async (now: Date) => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await runClock(db, URL_HERE, now);
    vi.stubEnv("RESEND_API_KEY", "");
  };

  it("sends nothing until a manager turns them on", async () => {
    await booked();
    await tick(at("2027-02-02"));
    expect(sent).toEqual([]);
  });

  it("writes once before the stay and once after", async () => {
    await saveSettings(db, { mailBefore: true, mailAfter: true, beforeText: "Bring <sunscreen>." });
    const id = await booked();
    await tick(at("2027-01-30"));
    expect(sent).toEqual([]);
    await tick(at("2027-01-31"));
    await tick(at("2027-02-01"));
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["ana@example.com"]);
    expect(sent[0].text).toContain("Bring <sunscreen>.");
    expect(sent[0].html).not.toContain("<sunscreen>");
    expect(sent[0].text).toContain(`${URL_HERE}/reserve/booking/${id}`);

    await checkIn(db, id, [PERSON], FIRST, at(FIRST));
    await checkOut(db, id, LAST, true, at(LAST));
    await tick(at(LAST, 7));
    expect(sent).toHaveLength(1);
    await tick(at(LAST, 12));
    await tick(at("2027-02-07"));
    expect(sent).toHaveLength(2);
    expect(sent[1].subject).toContain("Thank you");
  });

  it("does not write to guests who are here already, cancelled or without an email", async () => {
    await saveSettings(db, { mailBefore: true });
    const here = await booked({ stay: { start: "2027-02-02", end: LAST } });
    await checkIn(db, here, [PERSON], "2027-02-02", at("2027-02-02"));
    await booked({ email: "", roomTypeId: "hotel-2" });
    const off = await booked({ roomTypeId: "hotel-2" });
    await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, off));
    await tick(at("2027-02-02"));
    expect(sent).toEqual([]);
    expect(await db.select().from(bookingEmails)).toEqual([]);
  });

  it("only shows the offer to guests who agreed to offers", async () => {
    await saveOffer(db, HOTEL, { code: "BACK10", percent: 10, until: null });
    await saveSettings(db, { mailAfter: true, afterOffer: "BACK10" });
    await stayed();
    await stayed({ email: "yes@example.com", name: "Yes Please", roomTypeId: "hotel-2" });
    await agree(db, "yes@example.com", "Said so");
    await tick(at(LAST, 12));
    const to = (email: string) => sent.find((s) => s.to[0] === email)!;
    expect(to("ana@example.com").text).not.toContain("BACK10");
    expect(to("yes@example.com").text).toContain("BACK10");
    expect(to("yes@example.com").text).toContain(`${URL_HERE}/news/`);
  });
});

describe("news", () => {
  const news = (more = {}) =>
    startMailing(
      db,
      { audience: "agreed", subject: "Hello", body: "We are open.", offerCode: "", who: "M", ...more },
      at(FIRST),
    );
  const send = (now = at(FIRST)) => sendNews(db, resend, URL_HERE, now);

  it("only counts a yes from the booking form once the booking is paid", async () => {
    const started = await online({ news: "on" });
    if (!started.ok) throw new Error(started.reason);
    expect(await readNews(db, "web@example.com")).toBeNull();
    fake.guestPays(started.id);
    await settle(services, started.id, at("2027-01-20"));
    expect((await readNews(db, "web@example.com"))!.agreedAt).not.toBeNull();
    // A later booking without the tick changes nothing.
    await booked({ email: "web@example.com", roomTypeId: "hotel-2" });
    expect((await readNews(db, "web@example.com"))!.stoppedAt).toBeNull();
  });

  it("goes to people who agreed, never to those who stopped", async () => {
    await booked({ email: "never-asked@example.com" });
    await agree(db, "a@example.com", "x");
    await agree(db, "b@example.com", "x");
    await agree(db, "c@example.com", "x");
    await stopNews(db, "b@example.com");
    expect(await news()).toBe(2);
    // One more changes their mind after the mailing began.
    await stopByKey(db, (await readNews(db, "c@example.com"))!.key);
    expect(await send()).toBe(1);
    expect(sent.map((s) => s.to[0])).toEqual(["a@example.com"]);
    const { key } = (await readNews(db, "a@example.com"))!;
    expect(sent[0].headers!["List-Unsubscribe"]).toBe(`<${URL_HERE}/news/${key}/stop>`);
    expect(sent[0].text).toContain(`${URL_HERE}/news/${key}`);
    expect(await readMailings(db)).toMatchObject([{ people: 2, sent: 1, failed: 1, waiting: 0 }]);
    expect(await stopByKey(db, "wrong")).toBe(false);
  });

  it("knows who has stayed before, and who only waits for the opening", async () => {
    await stayed();
    await agree(db, "ana@example.com", "x");
    await agree(db, "new@example.com", "x");
    await db.insert(hotelSignups).values([{ email: "early@example.com" }, { email: "gone@example.com" }]);
    await stopNews(db, "gone@example.com");
    expect(await countAudiences(db)).toEqual({ agreed: 2, returning: 1, opening: 1 });
    expect(await news({ audience: "opening" })).toBe(1);
    expect(await send()).toBe(1);
    expect(sent[0].to).toEqual(["early@example.com"]);
    // Asking for the opening is not a yes to everything else.
    expect(await countAudiences(db)).toMatchObject({ agreed: 2 });
  });

  it("leaves in small groups within the day’s limit, and nobody gets it twice", async () => {
    await saveSettings(db, { newsPerDay: 15 });
    for (let i = 0; i < 24; i++) await agree(db, `p${i}@example.com`, "x");
    await news();
    const both = await Promise.all([send(), send()]);
    expect(both[0] + both[1]).toBeLessThanOrEqual(20);
    await send();
    await send();
    const today = sent.length;
    expect(today).toBeGreaterThanOrEqual(15);
    expect(today).toBeLessThanOrEqual(20);
    await send(at("2027-02-04"));
    await send(at("2027-02-04"));
    expect(new Set(sent.map((s) => s.to[0])).size).toBe(24);
    expect(sent).toHaveLength(24);
  });

  it("tries again when Resend is busy, but not a bad address, and can be stopped", async () => {
    await agree(db, "a@example.com", "x");
    await news();
    answer = () => Response.json({ message: "Slow down" }, { status: 429 });
    expect(await send()).toBe(0);
    answer = () => Response.json({ message: "Bad address" }, { status: 422 });
    expect(await send()).toBe(0);
    expect(await send()).toBe(0);
    expect(sent).toHaveLength(2);
    expect(await db.select().from(mailingEmails)).toMatchObject([{ error: "Bad address (422)" }]);

    answer = () => Response.json({ id: "1" });
    await news();
    await stopMailing(db, (await readMailings(db))[0].mailing.id);
    expect(await send()).toBe(0);
  });
});

describe("the desk list, the timer and invoices by email", () => {
  it("has what the desk needs, and no passports", async () => {
    const here = await booked({ note: "<script>alert(1)</script>" });
    await checkIn(db, here, [PERSON], FIRST, at(FIRST));
    const late = await booked({ name: "Late Guest", email: "late@example.com", roomTypeId: "hotel-2" });
    const list = await readDeskList(db, at("2027-02-04"));
    expect(list.inHouse).toHaveLength(1);
    // Should have come yesterday, and their room is not free.
    expect(list.arriving.map((s) => s.booking.id)).toEqual([late]);
    expect(list.rooms.find((r) => r.room.id === list.arriving[0].room.id)!.next).toBe("2027-02-04");
    const page = deskListPage(list, HotelSettings.parse({ outagePerson: "Nimal" }));
    for (const word of ["Ana Silva", "Late Guest", "Nimal", "US$900"]) expect(page).toContain(word);
    expect(page).not.toContain("P123");
    expect(page).not.toContain("<script>");
  });

  it("only lets Cloudflare’s timer in", () => {
    const ask = (key?: string) =>
      isFromTimer(new Request("https://x.example/clock", { headers: key ? { "x-clock": key } : {} }));
    expect(ask()).toBe(false);
    expect(ask("undefined")).toBe(false);
    Object.assign(globalThis, { clockKey: "k" });
    expect(ask("k")).toBe(true);
    expect(ask("wrong")).toBe(false);
  });

  it("writes an invoice as an email", async () => {
    const id = await stayed();
    const booking = (await readBooking(db, id))!;
    const [bill] = (await readBills(db, booking)).bills;
    const made = (await makeInvoice(db, booking, bill, "Suite", HotelSettings.parse({}), "D", at(LAST)))!;
    const email = invoiceEmail(made.serial, made.content as InvoiceContent, "ana@example.com");
    expect(email.subject).toContain(`Your sample invoice ${made.serial}`);
    expect(email.text).toContain("Total: US$900");
    expect(email.text).toContain("not a tax invoice");
  });
});
