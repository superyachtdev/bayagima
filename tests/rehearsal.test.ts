import { and, eq, isNotNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookingNights, bookings, charges, invoices, payments, properties, roomTypes } from "@/db/schema";
import { addCharge, makeInvoice, owedOf, readBills, takePayment } from "@/lib/bills";
import { cancelBooking, readBooking, settle, startBooking, type Booking, type Services } from "@/lib/bookings";
import { cashIn, closeDays, compareWithStripe, incomeOf, readLooseEnds, readMonth, readOpenDays, readReport } from "@/lib/day-close";
import { addDays, type Day } from "@/lib/dates";
import { deskListPage, readDeskList, type DeskList } from "@/lib/desk-list";
import { addStay, checkIn, checkOut, guestsInHouse, moveStay, readDay, readStay } from "@/lib/front-desk";
import { freeUnitsByType, HOTEL, readHotel } from "@/lib/hotel";
import { HotelSettings } from "@/lib/hotel-settings";
import { readRoomsToday, setCleaning } from "@/lib/housekeeping";
import { placeOrder, readMenu } from "@/lib/orders";
import { fromRupees } from "@/lib/rupees";
import { readRoomType, saveRoomType } from "@/lib/rate-store";
import { quote } from "@/lib/rates";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

/**
 * A pretend week with 14 rooms, the way the hotel would live it: bookings from the website and by
 * phone, arrivals, orders, cleaning, bills, departures and closing each day. On the fourth day the
 * internet is down from the evening until the next morning.
 */

const MONDAY = "2027-03-01";
const DAYS = Array.from({ length: 7 }, (_, i) => addDays(MONDAY, i));
const OUTAGE = DAYS[3];
const at = (day: Day, hour = 12) => new Date(Date.parse(`${day}T00:00:00+05:30`) + hour * 3_600_000);
const settings = HotelSettings.parse({ outagePerson: "Nimal, 077 123" });

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
let types: Awaited<ReturnType<typeof readHotel>>["types"];
let guest = 0;
/** What the drawer should hold, counted apart from the system. */
const cash = new Map<Day, number>();
/** What guests agreed to pay, counted apart from the system. */
let agreedCents = 0;

/** The same week every time, but with no pattern to it. */
let seed = 7;
const dice = (sides: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % sides;
};

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
  await db.update(properties).set({ opensOn: "2027-02-01" }).where(eq(properties.id, HOTEL));
  for (const { id } of (await readHotel(db)).types) {
    await saveRoomType(db, id, { minNights: 1, noticeDays: 0, terms: "Pay up front.", bookable: true });
  }
  types = (await readHotel(db)).types;
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
  vi.stubGlobal("fetch", async () => new Response("No network in tests", { status: 500 }));
}, 30_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await cloudflare.dispose();
});

async function priceOf(type: string, arrive: Day, leave: Day) {
  const { rates } = await readRoomType(db, type);
  return quote(rates, arrive, leave).totalCents;
}

async function website(arrive: Day, nights: number, now: Date, type = types[dice(types.length)].id) {
  const leave = addDays(arrive, nights);
  const total = await priceOf(type, arrive, leave);
  const n = ++guest;
  const started = await startBooking(
    services,
    {
      arrive,
      leave,
      room: type,
      adults: 1 + dice(2),
      children: 0,
      name: `Web Guest ${n}`,
      email: `web${n}@example.com`,
      phone: `+61 400 000 ${100 + n}`,
      note: "",
      total,
    },
    "https://hotel.example",
    now,
  );
  if (!started.ok) {
    expect(started.reason).toBe("taken");
    return null;
  }
  fake.guestPays(started.id);
  await settle(services, started.id, now);
  agreedCents += total;
  return started.id;
}

async function phone(arrive: Day, nights: number, now: Date, room?: { type: string; unit: number }) {
  const type = room?.type ?? types[dice(types.length)].id;
  const stay = { start: arrive, end: addDays(arrive, nights) };
  const totalCents = await priceOf(type, stay.start, stay.end);
  const id = await addStay(
    db,
    {
      roomTypeId: type,
      unit: room?.unit,
      stay,
      adults: 2,
      children: 0,
      name: `Phone Guest ${++guest}`,
      email: "",
      phone: `077 555 ${1000 + guest}`,
      note: "",
      currency: "usd",
      totalCents,
      terms: "Pay up front.",
    },
    now,
  );
  if (id) agreedCents += totalCents;
  return id;
}

const person = (b: Booking) => ({
  name: b.name,
  nationality: "Australian",
  passport: `N${b.reference}`,
  bornOn: "1985-05-05",
  address: "1 Road",
});

async function eat(id: string, room: string, now: Date) {
  const menu = await readMenu(db);
  const item = menu[dice(menu.length)];
  const count = 1 + dice(3);
  const { name, kind, lkr } = item;
  const cents = fromRupees(lkr, 300);
  expect(
    await placeOrder(
      db,
      { id: crypto.randomUUID(), bookingId: id, room, place: "Pool", note: "", who: "Pool" },
      1,
      [{ name, kind, cents, lkr, count }],
      now,
    ),
  ).toBe(true);
  agreedCents += cents * count;
}

async function payAll(id: string, day: Day, hour: number) {
  const owed = owedOf((await readBooking(db, id))!);
  if (owed <= 0) return;
  const method = (["cash", "card machine", "bank transfer"] as const)[dice(3)];
  expect(await takePayment(db, { bookingId: id, bill: 1, cents: owed, method, who: "Desk" }, at(day, hour))).toBe(true);
  if (method === "cash") cash.set(day, (cash.get(day) ?? 0) + owed);
}

async function goodbye(id: string, day: Day, hour = 10) {
  await payAll(id, day, hour);
  expect(await checkOut(db, id, day, false, at(day, hour))).toBe(true);
  const booking = (await readBooking(db, id))!;
  const [bill] = (await readBills(db, booking)).bills;
  expect(await makeInvoice(db, booking, bill, "Room", settings, "Desk", at(day, hour))).not.toBeNull();
}

async function clean(day: Day) {
  for (const { room, cleaning } of await readRoomsToday(db, day)) {
    if (cleaning === "dirty") await setCleaning(db, room.id, "checked", day);
  }
}

async function close(day: Day) {
  const { report } = await readReport(db, { start: day, end: day }, settings);
  expect(cashIn(report)).toBe(cash.get(day) ?? 0);
  expect(await compareWithStripe(db, services.stripe, { start: day, end: day })).toEqual([]);
  const closing = { who: "Manager", note: "", countedCents: cashIn(report), problems: [] };
  expect(await closeDays(db, { start: day, end: day }, closing, settings, day, at(day, 23))).toBe(true);
}

/** Nobody shares a room, and every stay has a room for each of its nights. */
async function roomsAddUp() {
  const [{ wrong }] = await db.all<{ wrong: number }>(sql`select count(*) as wrong from ${bookings}
    where ${bookings.status} = 'confirmed' and ${bookings.leftAt} is null
    and julianday(${bookings.endsOn}) - julianday(${bookings.startsOn}) <>
      (select count(*) from ${bookingNights} where ${bookingNights.bookingId} = ${bookings.id})`);
  expect(wrong).toBe(0);
}

describe("a pretend week", () => {
  it("runs from booking to check-out, with an outage in the middle", { timeout: 120_000 }, async () => {
    expect(types.flatMap((t) => t.rooms)).toHaveLength(14);

    // The weeks before: bookings come in until the hotel is nearly full.
    for (let i = 0; i < 90; i++) {
      const arrive = DAYS[dice(6)];
      const now = at(addDays(MONDAY, -14 + dice(13)));
      if (i % 3 === 0) await phone(arrive, 1 + dice(4), now);
      else await website(arrive, 1 + dice(4), now);
    }
    const before = await db.select().from(bookings).where(eq(bookings.status, "confirmed"));
    expect(before.length).toBeGreaterThan(20);

    // Guests who paid ahead did so on days that somebody has to close too.
    const sunday = addDays(MONDAY, -1);
    const open = (await readOpenDays(db, sunday))!;
    const quiet = { who: "Manager", note: "", countedCents: 0, problems: [] };
    expect(await closeDays(db, { ...open, end: sunday }, quiet, settings, sunday, at(sunday, 23))).toBe(true);

    let list: DeskList | null = null;
    let noShow: string | null = null;
    let fullest = 0;

    for (const day of DAYS) {
      const down = day === OUTAGE;
      const { leaving, arriving } = await readDay(db, day);
      for (const { booking } of leaving) if (booking.arrivedAt) await goodbye(booking.id, day);
      await clean(day);

      if (day === DAYS[1] && arriving.length > 0) {
        // One guest never comes.
        noShow = arriving[0].booking.id;
      }

      if (down) {
        // The browser saved this list at four in the afternoon. Then everything goes dark.
        list = await readDeskList(db, at(day, 16));
      } else {
        for (const { booking, room } of arriving) {
          if (booking.id === noShow) continue;
          expect(await checkIn(db, booking.id, [person(booking)], day, at(day, 15))).toBe(true);
          await payAll(booking.id, day, 15);
          if (dice(2)) await eat(booking.id, room.name, at(day, 19));
        }
        // A guest at the door, if there is a room.
        const free = await freeUnitsByType(db, types.map((t) => t.id), day, addDays(day, 1));
        const [type, units] = [...free].find(([, u]) => u.length > 0) ?? [];
        if (type && units) {
          const id = (await phone(day, 1, at(day, 17), { type, unit: units[0] }))!;
          const booking = (await readBooking(db, id))!;
          expect(await checkIn(db, id, [person(booking)], day, at(day, 17))).toBe(true);
        }
      }

      if (day === DAYS[2] && noShow) {
        // The manager calls off the guest who never came, and keeps the money.
        expect((await readLooseEnds(db, DAYS[1])).map((b) => b.id)).toContain(noShow);
        const lost = (await readBooking(db, noShow))!;
        agreedCents -= lost.totalCents - lost.paidCents;
        const done = await cancelBooking({ db, stripe: services.stripe }, noShow, 0, { who: "Manager", method: "cash" }, at(day));
        expect(done).not.toBeNull();
      }

      fullest = Math.max(fullest, (await guestsInHouse(db, day)).length);
      if (down) {
        await theNightWithoutInternet(day, list!);
      } else {
        await close(day);
      }
      await roomsAddUp();
    }

    expect(fullest).toBeGreaterThanOrEqual(12);

    // Everyone who is still here goes home over the next days.
    for (let day = addDays(DAYS[6], 1); day < addDays(MONDAY, 14); day = addDays(day, 1)) {
      const { leaving, arriving } = await readDay(db, day);
      for (const { booking } of leaving) if (booking.arrivedAt) await goodbye(booking.id, day);
      for (const { booking } of arriving) {
        expect(await checkIn(db, booking.id, [person(booking)], day, at(day, 15))).toBe(true);
      }
      await close(day);
    }

    await theWeekAddsUp();
  });
});

/**
 * From four in the afternoon the desk only has the list. What happens goes on paper, while the
 * website keeps selling. Next morning everything is entered.
 */
async function theNightWithoutInternet(day: Day, list: DeskList) {
  const page = deskListPage(list, settings);
  expect(page).toContain("Nimal, 077 123");
  expect(page).not.toContain("Passport");
  expect(page).not.toMatch(/N[A-Z0-9]{6}</);
  for (const s of [...list.inHouse, ...list.arriving]) {
    expect(page).toContain(s.booking.name);
    expect(page).toContain(s.booking.reference);
  }
  // Everyone the system expects is on the list, in the right room.
  const { arriving } = await readDay(db, day);
  expect(list.arriving.filter((s) => s.booking.startsOn === day).map((s) => s.room.id).sort()).toEqual(
    arriving.map((s) => s.room.id).sort(),
  );
  expect(list.inHouse).toHaveLength((await guestsInHouse(db, day)).length);

  // The desk gives a walk-in a room that the list calls empty and does not need tonight.
  const empty = list.rooms.filter(
    (r) => !r.hasGuest && !r.closed && !r.arrivesToday && (!r.next || r.next > day),
  );
  // In the same hours the website sells rooms too, so it may sell that very one.
  const sold: string[] = [];
  for (let i = 0; i < 3; i++) {
    const id = await website(day, 1, at(day, 18 + i));
    if (id) sold.push(id);
  }

  // The next morning, from the top of the paper down. New bookings come first.
  const next = addDays(day, 1);
  const walkIn = empty[0];
  let walkInId: string | null = null;
  if (walkIn) {
    const room = { type: walkIn.room.roomTypeId, unit: walkIn.room.unit };
    walkInId = await phone(day, 1, at(next, 8), room);
    for (const id of walkInId ? [] : sold) {
      // The website sold it. That guest gets another room, or nobody can be given theirs.
      const web = (await readStay(db, id))!;
      if (web.room?.id !== walkIn.room.id) continue;
      const stay = { start: web.booking.startsOn, end: web.booking.endsOn };
      const free = await freeUnitsByType(db, types.map((t) => t.id), stay.start, stay.end);
      const other = [...free].find(([, units]) => units.length > 0);
      if (!other) break;
      expect(await moveStay(db, id, { room: { roomTypeId: other[0], unit: other[1][0] }, stay }, next)).toBe(true);
      walkInId = await phone(day, 1, at(next, 8), room);
    }
  }
  // Then arrivals of last night, also those who leave again this morning.
  for (const { booking, room } of [...arriving, ...(await Promise.all(sold.map((id) => readStay(db, id)))).map((s) => s!)]) {
    expect(await checkIn(db, booking.id, [person(booking)], next, at(next, 8))).toBe(true);
    await eat(booking.id, room!.name, at(next, 8));
  }
  if (walkInId) {
    const booking = (await readBooking(db, walkInId))!;
    expect(await checkIn(db, walkInId, [person(booking)], next, at(next, 8))).toBe(true);
    agreedCents += 1500;
    expect(
      await addCharge(db, { bookingId: walkInId, bill: 1, cents: 1500, kind: "drinks", what: "Bar", who: "Desk" }, at(next, 8)),
    ).toBe(true);
  }
  // Yesterday is closed in the morning. What was entered today counts for today.
  const { report } = await readReport(db, { start: day, end: day }, settings);
  expect(cashIn(report)).toBe(cash.get(day) ?? 0);
  const closing = { who: "Manager", note: "Internet down", countedCents: cashIn(report), problems: [] };
  expect(await closeDays(db, { start: day, end: day }, closing, settings, next, at(next, 9))).toBe(true);
}

async function theWeekAddsUp() {
  const all = await db
    .select({ booking: bookings })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)));
  const stayed = all.map((a) => a.booking).filter((b) => b.status === "confirmed");
  // Everyone came, left and paid.
  expect(stayed.filter((b) => !b.arrivedAt || !b.leftAt)).toEqual([]);
  expect(stayed.filter((b) => owedOf(b) !== 0)).toEqual([]);

  // The books of the closed days hold all of the income and all of the money, to the cent.
  const { closes } = await readMonth(db, "2027-03", settings, addDays(MONDAY, 13));
  const reports = closes.map((c) => c.report as Parameters<typeof incomeOf>[0]);
  expect(closes).toHaveLength(14);
  expect(reports.reduce((sum, r) => sum + incomeOf(r), 0)).toBe(agreedCents);

  const [[paid], [extra], [taxed]] = await db.batch([
    db.select({ cents: sql<number>`sum(${payments.cents})` }).from(payments),
    db.select({ cents: sql<number>`sum(${charges.cents})` }).from(charges),
    db.select({ count: sql<number>`count(*)`, last: sql<number>`max(${invoices.number})` }).from(invoices),
  ]);
  expect(paid.cents).toBe(agreedCents);
  expect(extra.cents).toBe(stayed.reduce((sum, b) => sum + b.extrasCents, 0));
  // One invoice for each stay, without gaps in the numbers.
  expect(taxed).toEqual({ count: stayed.length, last: stayed.length });
  const [{ left }] = await db
    .select({ left: sql<number>`count(*)` })
    .from(bookings)
    .where(and(isNotNull(bookings.arrivedAt), sql`${bookings.leftAt} is null`));
  expect(left).toBe(0);
}
