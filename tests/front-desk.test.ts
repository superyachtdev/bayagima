import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import {
  billAccepts,
  billNames,
  bookingNights,
  bookings,
  charges,
  customerScreen,
  dayCloses,
  guests,
  invoices,
  orderItems,
  orderSteps,
  orders,
  payments,
  properties,
  repairs,
  roomIncome,
  rooms,
} from "@/db/schema";
import {
  addCharge,
  creditInvoice,
  makeInvoice,
  nameBill,
  readBills,
  shareBill,
  takeOff,
  takePayment,
  type InvoiceContent,
} from "@/lib/bills";
import { cancelBooking, readBooking, settle, startBooking, type Services } from "@/lib/bookings";
import {
  cashIn,
  closeDays,
  compareWithStripe,
  incomeOf,
  readClosing,
  readLooseEnds,
  readMonth,
  readOpenDays,
  readReport,
} from "@/lib/day-close";
import {
  addStay,
  checkIn,
  checkOut,
  closeRoom,
  countNightsSold,
  findBookings,
  forgetPassports,
  guestsInHouse,
  moveStay,
  readDay,
  readPeople,
  readStay,
  staysBetween,
  undoDesk,
  type NewStay,
} from "@/lib/front-desk";
import {
  acceptAsGuest,
  acceptBill,
  readAccepts,
  readView,
  setUpScreen,
  showOnScreen,
} from "@/lib/customer-screen";
import { addDays } from "@/lib/dates";
import { HOTEL } from "@/lib/hotel";
import { HotelSettings, readSettings, saveSettings } from "@/lib/hotel-settings";
import {
  isJpeg,
  readPhoto,
  readRepairs,
  readRoomsToday,
  reportFault,
  setCleaning,
  setFixed,
} from "@/lib/housekeeping";
import {
  cancelLine,
  moveOrder,
  placeOrder,
  readMenu,
  readMenuPhoto,
  removeMenuPhoto,
  saveMenuPhoto,
  readOrders,
  readStepsOn,
  undoOrder,
  waitingKeys,
} from "@/lib/orders";
import { saveRoomType } from "@/lib/rate-store";
import { inRupees, rupees } from "@/lib/rupees";
import { openTable, openTables, paidTables, readOpenBills, readTable, readTableBill } from "@/lib/tables";
import { readPaid } from "@/app/staff/payment";
import { openTabs, readTabs } from "@/lib/running-tabs";
import { taxesInside } from "@/lib/taxes";
import { readIncome } from "@/lib/income";
import { incomeAsCsv } from "@/lib/report-csv";
import { FakeStripe } from "./fake-stripe";
import { plainPrices } from "./plain-prices";

const SUITE = "hotel-3";
const ROOM = { roomTypeId: SUITE, unit: 1 };
const STAY = { start: "2027-02-03", end: "2027-02-06" };
const FIRST = "2027-02-03";
const SECOND = "2027-02-04";
const at = (day: string) => new Date(`${day}T06:00:00Z`);
const NOW = at(FIRST);
const PERSON = {
  name: "Phone Guest",
  nationality: "Australian",
  passport: "P123",
  bornOn: "1980-01-01",
  address: "1 Road",
};

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let fake: FakeStripe;
let services: Services;
const settings = HotelSettings.parse({});

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
  await db.update(properties).set({ opensOn: "2027-01-15" }).where(eq(properties.id, HOTEL));
  await saveRoomType(db, SUITE, { offPeakCents: 38000, minNights: 1, terms: "Pay.", bookable: true });
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.batch([
    db.delete(customerScreen),
    db.delete(billAccepts),
    db.delete(roomIncome),
    db.delete(dayCloses),
    db.delete(invoices),
    db.delete(billNames),
    db.delete(orderItems),
    db.delete(orders),
    db.delete(charges),
    db.delete(payments),
    db.delete(bookings),
    db.delete(guests),
    db.delete(repairs),
    db.update(rooms).set({ cleaning: "checked", cleanedOn: null }),
  ]);
  fake = new FakeStripe();
  services = { db, stripe: fake as unknown as Stripe, airbnbUrl: undefined };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const booked = async (more: Partial<NewStay> = {}) =>
  (await addStay(db, {
    roomTypeId: SUITE,
    unit: 1,
    stay: STAY,
    adults: 2,
    children: 0,
    name: "Phone Guest",
    email: "",
    phone: "123456",
    note: "",
    currency: "usd",
    totalCents: 90000,
    terms: "",
    ...more,
  }))!;
const NEXT: NewStay = {
  roomTypeId: SUITE,
  unit: 1,
  stay: STAY,
  adults: 1,
  children: 0,
  name: "Next Guest",
  email: "",
  phone: "",
  note: "",
  currency: "usd",
  totalCents: 100,
  terms: "",
};
const arrived = async (more?: Partial<NewStay>) => {
  const id = await booked(more);
  await checkIn(db, id, [PERSON], FIRST, NOW);
  return id;
};
const add = (bookingId: string, cents: number, bill = 1, now = NOW) =>
  addCharge(db, { bookingId, bill, cents, kind: "food", what: "Dinner", who: "Desk" }, now);
const pay = (bookingId: string, cents: number, bill = 1, now = NOW) =>
  takePayment(db, { bookingId, bill, cents, method: "cash", who: "Desk" }, now);
const billsOf = async (id: string) => (await readBills(db, (await readBooking(db, id))!)).bills;
const paidOnline = async () => {
  const result = await startBooking(
    services,
    {
      arrive: STAY.start,
      leave: STAY.end,
      room: SUITE,
      adults: 2,
      children: 0,
      name: "Web Guest",
      email: "guest@example.com",
      phone: "+61 400 000 000",
      note: "",
      total: 3 * 41800,
    },
    "https://hotel.example",
    at("2027-02-01"),
  );
  if (!result.ok) throw new Error(result.reason);
  fake.guestPays(result.id);
  await settle(services, result.id, at("2027-02-01"));
  await settle(services, result.id, at("2027-02-01"));
  return result.id;
};

describe("taxes and settings", () => {
  it("finds the taxes inside a price, and the parts add up", () => {
    // 100 + 10% service = 110, + 18% VAT = 129.80.
    expect(taxesInside(12980, { service: 10, otherTax: 0, vat: 18 })).toEqual({
      net: 10000,
      service: 1000,
      otherTax: 0,
      vat: 1980,
    });
    for (const cents of [1, 99, 12345, -5000]) {
      const parts = taxesInside(cents, { service: 10, otherTax: 2.5, vat: 18 });
      expect(Object.values(parts).reduce((a, b) => a + b)).toBe(cents);
    }
  });

  it("keeps what was saved and fills in the rest", async () => {
    await saveSettings(db, { company: "Ours" });
    await saveSettings(db, { vat: 15 });
    expect(await readSettings(db)).toMatchObject({ company: "Ours", vat: 15, confirmed: false });
  });
});

describe("a stay from arrival to departure", () => {
  it("checks in, adds extras, takes payment, checks out and makes one invoice", async () => {
    const id = await booked();
    expect(await checkIn(db, id, [PERSON], "2027-02-02")).toBe(false);
    expect(await checkIn(db, id, [PERSON], FIRST)).toBe(true);
    expect(await add(id, 5000)).toBe(true);
    expect(await checkOut(db, id, "2027-02-06")).toBe(false);
    expect(await pay(id, 95001)).toBe(false);
    expect(await pay(id, 95000)).toBe(true);
    expect(await checkOut(db, id, "2027-02-06", false, at("2027-02-06"))).toBe(true);
    const booking = (await readBooking(db, id))!;
    expect(booking).toMatchObject({ extrasCents: 5000, paidCents: 95000 });

    const [bill] = await billsOf(id);
    const make = () => makeInvoice(db, booking, bill, "Suite, 3 nights", settings, "D", at("2027-02-06"));
    const made = await Promise.all([make(), make()]);
    const invoice = made.find((m) => m)!;
    expect(made.filter((m) => m)).toHaveLength(1);
    expect(invoice.serial).toBe("27FEB_HOTEL_00001");
    const content = invoice.content as InvoiceContent;
    expect(content).toMatchObject({ totalCents: 95000, confirmed: false, suppliedOn: "2027-02-06" });
    expect(content.lines.map((l) => l.cents)).toEqual([90000, 5000]);
  });

  it("locks an invoiced bill until a credit note calls the invoice off", async () => {
    const id = await arrived();
    const booking = (await readBooking(db, id))!;
    const [bill] = await billsOf(id);
    const invoice = (await makeInvoice(db, booking, bill, "Room", settings, "D", NOW))!;
    expect(await add(id, 100)).toBe(false);
    expect(await nameBill(db, { bookingId: id, bill: 1, name: "X", address: "", taxNumber: "" })).toBe(false);
    expect(await moveStay(db, id, { room: ROOM, stay: STAY, totalCents: 1 }, FIRST)).toBe(false);
    expect(await moveStay(db, id, { room: ROOM, stay: STAY, totalCents: 90000 }, FIRST)).toBe(true);
    // Other bills are still open, and so is paying.
    expect(await add(id, 100, 2)).toBe(true);
    expect(await pay(id, 90000)).toBe(true);
    const credit = await creditInvoice(db, invoice, "Wrong name", settings, "D", NOW);
    expect(credit).toMatchObject({ serial: "27FEB_HOTEL_00002", creditsNumber: invoice.number });
    expect(await creditInvoice(db, invoice, "Again", settings, "D", NOW)).toBeNull();
    expect(await creditInvoice(db, credit!, "Again", settings, "D", NOW)).toBeNull();
    expect(await add(id, 100)).toBe(true);
  });

  it("refuses an invoice for a bill that changed in the meantime", async () => {
    const id = await arrived();
    const [bill] = await billsOf(id);
    await add(id, 100);
    expect(await makeInvoice(db, (await readBooking(db, id))!, bill, "Room", settings, "D")).toBeNull();
  });

  it("takes a wrong line off once, however often it is clicked", async () => {
    const id = await arrived();
    await add(id, 5000);
    const [{ charges: lines }] = await billsOf(id);
    const all = await Promise.all([1, 2, 3].map(() => takeOff(db, lines[0], "Desk", NOW)));
    expect(all.filter(Boolean)).toHaveLength(1);
    expect(await readBooking(db, id)).toMatchObject({ extrasCents: 0 });
    const [bill] = await billsOf(id);
    expect(await takeOff(db, bill.charges[1], "Desk", NOW)).toBe(false);
  });

  it("splits a bill, and each part is paid by itself", async () => {
    const id = await arrived();
    const share = (cents: number) =>
      shareBill(db, { bookingId: id, from: 1, to: 2, cents, what: "Half", who: "D" }, NOW);
    expect(await share(90001)).toBe(false);
    expect(await share(45000)).toBe(true);
    expect((await billsOf(id)).map((b) => b.totalCents)).toEqual([45000, 45000]);
    expect(await pay(id, 45001, 2)).toBe(false);
    expect(await pay(id, 45000, 2)).toBe(true);
    expect((await billsOf(id)).map((b) => b.owedCents)).toEqual([45000, 0]);
    expect(await readBooking(db, id)).toMatchObject({ extrasCents: 0, paidCents: 45000 });
  });

  it("never lets a discount go below nothing", async () => {
    const id = await arrived();
    expect(await add(id, -90001)).toBe(false);
    expect(await add(id, -10000)).toBe(true);
  });

  it("frees the nights of a guest who leaves early, and the room needs cleaning", async () => {
    const id = await arrived({ totalCents: 0 });
    expect(await checkOut(db, id, SECOND)).toBe(true);
    expect(await readBooking(db, id)).toMatchObject({ endsOn: SECOND });
    expect(await staysBetween(db, { start: SECOND, end: STAY.end })).toEqual([]);
    const room = (await readRoomsToday(db, SECOND)).find((r) => r.room.roomTypeId === SUITE)!;
    expect(room).toMatchObject({ cleaning: "dirty", hasGuest: false });
    expect(await undoDesk(db, id, SECOND)).toBe("out");
    expect(await undoDesk(db, id, SECOND)).toBeNull();
  });

  it("lets a guest leave with something to pay only when told to", async () => {
    const id = await arrived();
    expect(await checkOut(db, id, STAY.end)).toBe(false);
    expect(await checkOut(db, id, STAY.end, true)).toBe(true);
    expect((await readDay(db, "2027-03-01")).owing).toHaveLength(1);
    expect(await pay(id, 90000)).toBe(true);
  });

  it("moves a guest who is in the house from today on only", async () => {
    const id = await arrived();
    const other = { roomTypeId: SUITE, unit: 2 };
    expect(await moveStay(db, id, { room: other, stay: STAY }, SECOND)).toBe(true);
    const nights = await db.select().from(bookingNights).where(eq(bookingNights.bookingId, id));
    expect(nights.map((n) => [n.night, n.unit]).sort()).toEqual([
      [FIRST, 1],
      [SECOND, 2],
      ["2027-02-05", 2],
    ]);
    const parts = await staysBetween(db, STAY);
    expect(parts.map((p) => [p.room.unit, p.from, p.until]).sort()).toEqual([
      [1, FIRST, SECOND],
      [2, SECOND, STAY.end],
    ]);
    expect((await readStay(db, id))?.room?.unit).toBe(2);
    const day = await readDay(db, SECOND);
    expect(day.staying.map((s) => s.room.unit)).toEqual([2]);
    expect(day.owing).toHaveLength(1);
    const now = await readRoomsToday(db, SECOND);
    expect(now.find((r) => r.room.roomTypeId === SUITE && r.room.unit === 1)?.cleaning).toBe("dirty");
  });

  it("does not cancel or undo a guest who is in the house", async () => {
    const id = await arrived();
    expect(await cancelBooking(services, id, 0)).toBeNull();
    expect(await undoDesk(db, id, SECOND)).toBeNull();
    expect(await undoDesk(db, id, FIRST)).toBe("in");
    expect(await cancelBooking(services, id, 0)).toEqual({ byHand: 0 });
  });

  it("deletes passport details when their time is over", async () => {
    const id = await arrived();
    await forgetPassports(db, 0, "2030-01-01");
    await forgetPassports(db, 30, "2027-03-08");
    expect(await readPeople(db, id)).toMatchObject([PERSON]);
    await forgetPassports(db, 30, "2027-03-09");
    expect(await readPeople(db, id)).toMatchObject([{ name: "Phone Guest", passport: "", address: "" }]);
  });
});

describe("a guest who leaves on the day they arrive", () => {
  const day = { stay: { start: FIRST, end: SECOND }, sameDay: true };

  it("is on both lists that day, keeps the room for the night, and can check out", async () => {
    const id = await booked(day);
    const { arriving, leaving, overdue } = await readDay(db, FIRST);
    expect([arriving.length, leaving.length, overdue.length]).toEqual([1, 1, 0]);
    expect(await addStay(db, { ...NEXT, stay: day.stay })).toBeNull();
    await checkIn(db, id, [PERSON], FIRST, NOW);
    await pay(id, 90000);
    expect(await checkOut(db, id, FIRST)).toBe(true);
    expect(await undoDesk(db, id, FIRST)).toBe("out");
  });

  it("is late from the next day on, and not leaving again", async () => {
    await arrived(day);
    const { leaving, overdue } = await readDay(db, SECOND);
    expect([leaving.length, overdue.length]).toEqual([0, 1]);
    expect(await readLooseEnds(db, FIRST)).toHaveLength(1);
  });

  it("can be made from a longer stay, and back", async () => {
    const id = await booked();
    const move = { room: ROOM, stay: day.stay, sameDay: true };
    expect(await moveStay(db, id, move, FIRST)).toBe(true);
    expect((await readBooking(db, id))!).toMatchObject({ endsOn: SECOND, sameDay: true });
    expect(await moveStay(db, id, { room: ROOM, stay: STAY }, FIRST)).toBe(true);
    expect((await readBooking(db, id))!).toMatchObject({ endsOn: STAY.end, sameDay: false });
  });
});

describe("the lists", () => {
  it("finds bookings by name, reference, email or phone, and by where they stand", async () => {
    const here = await arrived({ name: "Ana Silva", email: "ana@example.com" });
    const coming = await booked({ unit: 2, name: "Ben O'Neil", phone: "+94 77 555" });
    await closeRoom(db, { roomTypeId: SUITE, unit: 3 }, STAY, "Paint");
    const ids = async (ask: Parameters<typeof findBookings>[1]) =>
      (await findBookings(db, ask)).map((found) => found.booking.id);

    expect((await ids({})).toSorted()).toEqual([here, coming].toSorted());
    expect(await ids({ search: " ana@EXAMPLE " })).toEqual([here]);
    expect(await ids({ search: "o'neil" })).toEqual([coming]);
    expect(await ids({ search: "77 555" })).toEqual([coming]);
    const { reference } = (await readBooking(db, here))!;
    expect(await ids({ search: reference.toLowerCase() })).toEqual([here]);
    expect(await ids({ show: "in" })).toEqual([here]);
    expect(await ids({ show: "coming" })).toEqual([coming]);
    expect(await ids({ show: "out" })).toEqual([]);
    expect(await ids({ page: 2 })).toEqual([]);
    expect((await findBookings(db, { show: "in" }))[0].room).toBe("Room 11");
  });

  it("counts the rooms sold and closed on each night", async () => {
    await booked();
    await booked({ unit: 2, stay: { start: STAY.start, end: addDays(STAY.start, 1) } });
    await closeRoom(db, { roomTypeId: SUITE, unit: 3 }, STAY, "Paint");
    const nights = await countNightsSold(db, { start: STAY.start, end: addDays(STAY.start, 2) });
    expect(nights).toEqual([
      { night: STAY.start, sold: 2, closed: 1 },
      { night: addDays(STAY.start, 1), sold: 1, closed: 1 },
    ]);
  });
});

describe("housekeeping", () => {
  it("follows a room from departure to ready", async () => {
    const id = await arrived({ totalCents: 0 });
    await booked({ stay: { start: STAY.end, end: "2027-02-08" } });
    const look = async () =>
      (await readRoomsToday(db, STAY.end)).find((r) => r.room.roomTypeId === SUITE && r.room.unit === 1)!;
    expect(await look()).toMatchObject({ hasGuest: true, leavesToday: true, arrivesToday: true });
    await checkOut(db, id, STAY.end);
    expect(await look()).toMatchObject({ hasGuest: false, cleaning: "dirty", arrivesToday: true });
    const { room } = await look();
    for (const cleaning of ["clean", "checked"] as const) {
      await setCleaning(db, room.id, cleaning, STAY.end);
      expect((await look()).cleaning).toBe(cleaning);
    }
  });

  it("wants a guest's room cleaned again every day", async () => {
    await arrived();
    const look = async (day: string) => {
      const all = await readRoomsToday(db, day);
      return all.find((r) => r.room.roomTypeId === SUITE && r.room.unit === 1)!;
    };
    expect((await look(FIRST)).cleaning).toBe("checked");
    expect((await look(SECOND)).cleaning).toBe("dirty");
    await setCleaning(db, (await look(SECOND)).room.id, "clean", SECOND);
    expect((await look(SECOND)).cleaning).toBe("clean");
    expect((await look("2027-02-05")).cleaning).toBe("dirty");
  });

  it("keeps faults with their photo until they are fixed", async () => {
    const photo = Buffer.from([0xff, 0xd8, 0xff, 1]);
    expect(isJpeg(photo)).toBe(true);
    await reportFault(db, { roomId: null, what: "Pool pump", urgent: false, who: "H", photo: null });
    await reportFault(db, { roomId: 1, what: "Tap drips", urgent: true, who: "H", photo });
    const { open } = await readRepairs(db);
    expect(open.map((r) => [r.repair.what, !!r.photo])).toEqual([
      ["Tap drips", true],
      ["Pool pump", false],
    ]);
    expect([...(await readPhoto(db, open[0].repair.id))!]).toEqual([...photo]);
    await setFixed(db, open[0].repair.id, "M");
    expect(await readRepairs(db)).toMatchObject({ open: [{}], fixed: [{ repair: { fixedBy: "M" } }] });
  });
});

describe("food and drinks", () => {
  const LINES = [
    { name: "Sandwich", kind: "food" as const, cents: 1200, count: 2 },
    { name: "Beer", kind: "drinks" as const, cents: 500, count: 1 },
  ];
  const order = (bookingId: string, id = "o1", bill = 1) =>
    placeOrder(db, { id, bookingId, room: "Room 1", place: "Pool", note: "", who: "W" }, bill, LINES, NOW);

  it("has a sample menu", async () => {
    expect((await readMenu(db)).map((m) => m.kind)).toContain("food");
  });

  it("puts an order on the bill once, however often it is sent", async () => {
    const id = await arrived();
    const sent = await Promise.all([order(id), order(id), order(id)]);
    expect(sent).toEqual([true, true, true]);
    const [bill] = await billsOf(id);
    expect(bill.charges.map((c) => [c.what, c.kind, c.cents])).toEqual([
      ["Sandwich × 2", "food", 2400],
      ["Beer", "drinks", 500],
    ]);
    expect(await readBooking(db, id)).toMatchObject({ extrasCents: 2900 });
    expect((await readOrders(db, NOW)).open).toMatchObject([
      { name: "Phone Guest", lines: [{ status: "new" }, { status: "new" }] },
    ]);
  });

  it("only takes orders for guests in the house, on an open bill", async () => {
    const early = await booked();
    expect(await order(early)).toBe(false);
    await checkIn(db, early, [PERSON], FIRST, NOW);
    expect((await guestsInHouse(db, FIRST)).map((s) => s.booking.id)).toEqual([early]);
    const [bill] = await billsOf(early);
    await makeInvoice(db, (await readBooking(db, early))!, bill, "Room", settings, "D", NOW);
    expect(await order(early)).toBe(false);
    expect(await order(early, "o2", 2)).toBe(true);
    await checkOut(db, early, SECOND, true);
    expect(await order(early, "o3", 2)).toBe(false);
    expect(await guestsInHouse(db, SECOND)).toEqual([]);
  });

  it("goes from new to served, and a cancelled line comes off the bill once", async () => {
    const id = await arrived();
    await order(id);
    expect(await moveOrder(db, "o1", [0], "ready", "W", NOW)).toBe(true);
    expect(await moveOrder(db, "o1", [0], "served", "W", NOW)).toBe(true);
    await Promise.all([cancelLine(db, "o1", 1, "W", NOW), cancelLine(db, "o1", 1, "W", NOW)]);
    expect(await moveOrder(db, "o1", [1], "served", "W", NOW)).toBe(false);
    expect(await readBooking(db, id)).toMatchObject({ extrasCents: 2400 });
    const { open, done } = await readOrders(db, NOW);
    expect(open).toEqual([]);
    expect(done[0].lines.map((l) => l.status)).toEqual(["served", "cancelled"]);
  });

  it("keeps when each step happened and who did it, once however often it is tapped", async () => {
    const id = await arrived();
    await order(id);
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    await Promise.all([
      moveOrder(db, "o1", [0], "ready", "Cook", at(5)),
      moveOrder(db, "o1", [0], "ready", "Cook", at(5)),
    ]);
    await moveOrder(db, "o1", [0], "served", "Waiter", at(9));
    await moveOrder(db, "o1", [0], "ready", "Waiter", at(10));
    await Promise.all([cancelLine(db, "o1", 1, "W", at(3)), cancelLine(db, "o1", 1, "W", at(3))]);
    const steps = await readStepsOn(db, id);
    expect(steps.get("o1:0")).toMatchObject([
      { status: "ready", at: at(5), who: "Cook" },
      { status: "served", at: at(9), who: "Waiter" },
      { status: "ready", at: at(10), who: "Waiter" },
    ]);
    expect(steps.get("o1:1")).toMatchObject([{ status: "cancelled", at: at(3), who: "W" }]);
    expect((await readOrders(db, NOW)).open[0].lines[0].steps).toHaveLength(3);

    // From before the times were kept: what it is, and no time.
    await db.delete(orderSteps);
    expect((await readStepsOn(db, id)).get("o1:0")).toEqual([{ status: "ready", at: null, who: "" }]);
  });

  it("rings only for what is new, for the kitchen and the bar apart", async () => {
    const id = await arrived();
    await order(id);
    const waiting = async (kind?: "food" | "drinks") =>
      waitingKeys((await readOrders(db, NOW)).open, kind);
    expect(await waiting()).toEqual(["o1:food", "o1:drinks"]);
    expect(await waiting("drinks")).toEqual(["o1:drinks"]);
    await moveOrder(db, "o1", [0], "ready", "W", NOW);
    expect(await waiting()).toEqual(["o1:drinks"]);
  });

  it("undoes an order that was just sent, but not what is made already", async () => {
    const id = await arrived();
    await order(id);
    await moveOrder(db, "o1", [0], "ready", "W", NOW);
    expect(await undoOrder(db, "o1", "W")).toBe(1);
    expect(await undoOrder(db, "o1", "W")).toBe(0);
    expect(await readBooking(db, id)).toMatchObject({ extrasCents: 2400 });
    expect((await readOrders(db, NOW)).open[0].lines.map((l) => l.status)).toEqual([
      "ready",
      "cancelled",
    ]);
  });

  it("does not cancel a line that is on an invoice", async () => {
    const id = await arrived();
    await order(id);
    const [bill] = await billsOf(id);
    await makeInvoice(db, (await readBooking(db, id))!, bill, "Room", settings, "D", NOW);
    expect(await cancelLine(db, "o1", 0, "W", NOW)).toBe(false);
    expect((await readOrders(db, NOW)).open).toHaveLength(1);
  });
});

describe("tables and rupees", () => {
  const RATE = 300;
  const rich = { ...settings, rupees: RATE };
  // 1,250 rupees are 4 dollars and 16.67 cents.
  const LINES = [{ name: "Rice", kind: "food" as const, cents: 417, lkr: 125000, count: 2 }];
  const order = (bookingId: string, id: string) =>
    placeOrder(
      db,
      { id, bookingId, room: "Outside guest", place: "Table 5", note: "", who: "W" },
      1,
      LINES,
      NOW,
    );
  const table = async (id = "t1") => {
    await openTable(db, id, "5", NOW);
    expect(await order(id, id)).toBe(true);
    return (await readTable(db, id))!;
  };

  it("keeps a photo for the menu, and what a guest wants different about a dish", async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const [first] = await readMenu(db);
    expect(first).toMatchObject({ category: "Light meals", photo: "" });
    await saveMenuPhoto(db, first.id, jpeg, NOW);
    await saveMenuPhoto(db, first.id, jpeg, new Date(NOW.getTime() + 1));
    expect((await readMenu(db))[0].photo).toBe(`/staff/orders/photo/${first.id}?v=${NOW.getTime() + 1}`);
    expect(Buffer.from((await readMenuPhoto(db, first.id))!)).toEqual(jpeg);
    await removeMenuPhoto(db, first.id);
    expect([(await readMenu(db))[0].photo, await readMenuPhoto(db, first.id)]).toEqual(["", null]);

    await openTable(db, "t9", "9", NOW);
    const to = { id: "n1", bookingId: "t9", room: "Outside guest", place: "Table 9", note: "", who: "W" };
    expect(await placeOrder(db, to, 1, [{ ...LINES[0], note: "No onion" }, LINES[0]], NOW)).toBe(true);
    const sent = (await readOrders(db, NOW)).open.find((o) => o.order.id === "n1")!;
    expect(sent.lines.map((l) => l.note)).toEqual(["No onion", ""]);
    // The bill does not repeat it.
    const bill = await readTableBill(db, (await readTable(db, "t9"))!);
    expect(bill.charges.map((c) => c.what)).toEqual(["Rice × 2", "Rice × 2"]);
  });

  it("has a sample menu in rupees", async () => {
    const [first] = await readMenu(db);
    expect(first).toMatchObject({ name: "Club sandwich", lkr: 360000 });
  });

  it("gives a table one bill, priced as on the menu", async () => {
    const t = await table();
    await table();
    await order(t.id, "second");
    const bill = await readTableBill(db, t);
    expect(bill.charges).toHaveLength(2);
    expect(inRupees(bill, RATE)).toMatchObject({ total: 500000, owed: 500000 });
    expect((await readOpenBills(db, RATE)).map((b) => b.owed)).toEqual([rupees(500000)]);
    expect((await readOrders(db, NOW)).open).toMatchObject([{ name: "Table 5" }, {}]);
  });

  it("stays out of everything that is about rooms", async () => {
    const t = await table();
    expect(await readStay(db, t.id)).toBeNull();
    expect(await findBookings(db, {})).toEqual([]);
    expect(await guestsInHouse(db, FIRST)).toEqual([]);
    const { arriving, leaving, owing } = await readDay(db, FIRST);
    expect([...arriving, ...leaving, ...owing]).toEqual([]);
    expect(await readLooseEnds(db, SECOND)).toEqual([]);
  });

  it("lets the guest and staff accept a bill on the iPad before it is paid", async () => {
    const t = await table();
    const state = async () => readAccepts(db, await readTableBill(db, t), t.id);
    const show = async (key = "ipad", now = NOW) => (await readView(db, key, now)).show;
    expect((await state()).isReady).toBe(true); // No iPad yet.

    await setUpScreen(db, "old", "W", NOW);
    await setUpScreen(db, "ipad", "W", NOW);
    expect([await show("old"), await show("ipad"), (await state()).isReady]).toEqual(["setup", "idle", false]);
    await showOnScreen(db, t.id, NOW);
    expect(await show("someone else")).toBe("setup");
    expect(await readView(db, "ipad", NOW)).toMatchObject({ show: "bill", accepted: false, name: "Table 5" });

    // Another order in between: what the guest saw is not the bill any more, and all are asked again.
    const { seen } = await state();
    expect(await acceptBill(db, t, "staff", seen, NOW)).toBe(true);
    await order(t.id, "more");
    expect(await acceptAsGuest(db, "ipad", seen, NOW)).toBe(false);
    const next = (await state()).seen;
    expect(await acceptAsGuest(db, "someone else", next, NOW)).toBe(false);
    expect(await acceptAsGuest(db, "ipad", next, NOW)).toBe(true);
    expect(await state()).toMatchObject({ guest: true, staff: false, isReady: false });
    expect(await acceptBill(db, t, "staff", next, NOW, "W")).toBe(true);
    expect(await state()).toMatchObject({ guestAt: NOW, staffAt: NOW, staffWho: "W", skippedAt: null });
    expect([(await state()).isReady, await show()]).toEqual([true, "thanks"]);

    const p = { bookingId: t.id, bill: 1, method: "card machine" as const, who: "W" };
    await takePayment(db, { ...p, cents: 1000 }, NOW);
    expect((await state()).isReady).toBe(true);
    await takePayment(db, { ...p, cents: 668 }, NOW);
    const later = new Date(NOW.getTime() + 60_000);
    expect([await show(), await show("ipad", later)]).toEqual(["thanks", "idle"]);
  });

  it("goes on without the iPad when staff say so", async () => {
    const t = await table();
    await setUpScreen(db, "ipad", "W", NOW);
    await showOnScreen(db, t.id, NOW);
    const read = async () => readAccepts(db, await readTableBill(db, t), t.id);
    await acceptBill(db, t, "skipped", (await read()).seen, NOW);
    expect((await read()).isReady).toBe(true);
    expect((await readView(db, "ipad", NOW)).show).toBe("idle");
  });

  it("shows what a room ordered as a running tab, until it is paid", async () => {
    const id = await arrived();
    await table();
    expect(await openTabs(db, RATE, NOW)).toEqual([]);
    await order(id, "o1");
    await order(id, "o2");
    await cancelLine(db, "o2", 0, "W", NOW);
    await addCharge(db, { bookingId: id, bill: 1, kind: "tours", what: "Safari", cents: 5000, who: "D" }, NOW);
    await addCharge(db, { bookingId: id, bill: 2, kind: "drinks", what: "Wine", cents: 1000, who: "D" }, NOW);
    const open = await openTabs(db, RATE, NOW);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ booking: { id }, cents: 1834, lkr: 550000 });
    expect(open[0].lines.map((l) => l.what)).toEqual(["Rice × 2", "Wine"]);
    for (const bill of await billsOf(id)) {
      const p = { bookingId: id, bill: bill.number, method: "card machine" as const, who: "W" };
      if (bill.owedCents) await takePayment(db, { ...p, cents: bill.owedCents }, NOW);
    }
    expect(await openTabs(db, RATE, NOW)).toEqual([]);
    expect(await readTabs(db, RATE, NOW)).toMatchObject([{ cents: 1834, owedCents: 0 }]);
  });

  it("closes with the payment, keeps that rate, and counts in the report", async () => {
    const t = await table();
    const problems = async () => (await readClosing(db, null, { start: FIRST, end: FIRST }, rich)).problems;
    expect(await problems()).toEqual([`Table 5 (${t.reference}) has not paid`]);
    const p = { bookingId: t.id, bill: 1, method: "card machine" as const, who: "W" };
    const all = { ...p, cents: 834, lkr: 250000, rate: RATE };
    const paid = await Promise.all([takePayment(db, all, NOW), takePayment(db, all, NOW)]);
    expect(paid.filter(Boolean)).toHaveLength(1);
    expect(await problems()).toEqual([]);
    expect([await openTables(db), (await paidTables(db)).map((p) => p.paidAt)]).toEqual([[], [NOW]]);
    expect(inRupees(await readTableBill(db, t), 400)).toMatchObject({ rate: 300, total: 250000, owed: 0 });
    const { report } = await readReport(db, { start: FIRST, end: FIRST }, rich);
    expect(report).toMatchObject({
      roomCents: 0,
      extras: { food: 834 },
      payments: { "card machine": { in: 834 } },
    });
  });

  it("owes money back when something paid is taken off", async () => {
    const t = await table();
    const p = { bookingId: t.id, bill: 1, method: "card machine" as const, who: "W" };
    await takePayment(db, { ...p, cents: 834, lkr: 250000, rate: RATE }, NOW);
    expect(await cancelLine(db, "t1", 0, "W", NOW)).toBe(true);
    const bill = await readTableBill(db, t);
    expect([bill.owedCents, inRupees(bill, RATE)!.owed]).toEqual([-834, -250000]);
  });

  it("reads all of a bill or a part of it, in either currency", async () => {
    const bill = await readTableBill(db, await table());
    const read = (amount: string, unit: string, way = "in", rate = RATE) => {
      const form = new FormData();
      Object.entries({ amount, in: unit, way }).forEach(([k, v]) => form.set(k, v));
      return readPaid(form, bill, rate, "usd");
    };
    expect(read("8.34", "usd")).toMatchObject({ cents: 834, lkr: 250000 });
    expect(read("2,500", "lkr")).toMatchObject({ cents: 834, lkr: 250000 });
    expect(read("2499", "lkr")).toMatchObject({ cents: 833, lkr: 249900 });
    expect(read("3", "usd")).toMatchObject({ cents: 300, lkr: 90000 });
    for (const wrong of [read("2501", "lkr"), read("9", "usd"), read("1", "usd", "back"), read("5", "lkr", "in", 0)]) {
      expect(wrong).toHaveProperty("error");
    }
  });

  it("puts the menu’s price and the room on an invoice in rupees", async () => {
    const id = await arrived();
    await order(id, "o9");
    const [bill] = await billsOf(id);
    const made = await makeInvoice(db, (await readBooking(db, id))!, bill, "Room", rich, "D", NOW);
    expect(made!.content).toMatchObject({ rupees: RATE, totalLkr: 27000000 + 250000 });
  });
});

describe("closing the day", () => {
  const closing = { who: "M", note: "", countedCents: null, problems: [] };
  const one = (day: string) => ({ start: day, end: day });

  it("earns the room night by night, and the parts add up to the price", async () => {
    const id = await arrived({ totalCents: 100000 });
    await add(id, 5000);
    await pay(id, 105000);
    let sum = 0;
    for (const day of [FIRST, SECOND, "2027-02-05"]) {
      const { report } = await readReport(db, one(day), settings);
      expect(report.nights.sold).toBe(1);
      sum += report.roomCents;
      expect(await closeDays(db, one(day), closing, settings, day, at(day))).toBe(true);
    }
    expect(sum).toBe(100000);
    const { total, live } = await readMonth(db, "2027-02", settings, "2027-02-06");
    expect(live).toMatchObject({ roomCents: 0, start: "2027-02-06" });
    expect(incomeOf(total!)).toBe(105000);
    expect(cashIn(total!)).toBe(105000);
    expect(total!.nights.sold).toBe(3);
  });

  it("closes a day once, and what comes later counts for the next day", async () => {
    const id = await arrived();
    const close = () => closeDays(db, one(FIRST), closing, settings, FIRST, NOW);
    const results = await Promise.all([close(), close()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await readOpenDays(db, FIRST)).toBeNull();
    await add(id, 700);
    await pay(id, 700);
    expect((await billsOf(id))[0].charges[0].day).toBe(SECOND);
    expect((await readReport(db, one(SECOND), settings)).report).toMatchObject({
      extras: { food: 700 },
      payments: { cash: { in: 700, back: 0 } },
    });
  });

  it("counts a changed price, and what is kept of a cancelled stay", async () => {
    const id = await booked({ stay: { start: FIRST, end: "2027-02-05" }, totalCents: 1000 });
    await pay(id, 1000);
    await closeDays(db, one(FIRST), closing, settings, FIRST, NOW);
    expect(await cancelBooking({ db, stripe: null }, id, 300, undefined, at(SECOND))).toEqual({
      byHand: 300,
    });
    const { report } = await readReport(db, one(SECOND), settings);
    // 500 was counted for the first night, and 700 stays with us.
    expect(report).toMatchObject({ roomCents: 200, payments: { "card machine": { in: 0, back: 300 } } });
  });

  it("stops at the end of a month", async () => {
    const id = await booked();
    await pay(id, 100, 1, at("2027-01-30"));
    expect(await readOpenDays(db, "2027-02-05")).toEqual({ start: "2027-01-30", end: "2027-01-31" });
  });

  it("lists all income by category, and agrees with the reports", async () => {
    const extra = (id: string, kind: "tours" | "transport" | "discount", cents: number, day: string) =>
      addCharge(db, { bookingId: id, bill: 1, cents, kind, what: "x", who: "Desk" }, at(day));
    const id = await arrived({ totalCents: 100000 });
    await add(id, 5000);
    await extra(id, "tours", 7001, FIRST);
    await closeDays(db, one(FIRST), closing, settings, FIRST, NOW);
    await extra(id, "transport", 9000, SECOND);
    await extra(id, "discount", -333, SECOND);
    const gone = await booked({ unit: 2, stay: { start: "2027-02-10", end: "2027-02-12" }, totalCents: 1000 });
    await pay(gone, 1000, 1, at(SECOND));
    await cancelBooking({ db, stripe: null }, gone, 300, undefined, at("2027-02-05"));
    const [stay] = await db.select().from(bookings).where(eq(bookings.id, id));
    // The villa from the last day of January, so that part of it falls outside the month.
    await db.insert(bookings).values({
      ...stay,
      id: crypto.randomUUID(),
      reference: "VILLA",
      roomTypeId: "villa",
      startsOn: "2027-01-31",
      endsOn: "2027-02-03",
      totalCents: 100000,
      extrasCents: 0,
    });

    const today = "2027-02-08";
    const month = { start: "2027-02-01", end: "2027-02-28" };
    const rows = await readIncome(db, month, settings, today);
    expect(rows.map((r) => r.end)).toHaveLength(8);
    const { total } = await readMonth(db, "2027-02", settings, today);
    const sum = (of: (r: (typeof rows)[number]) => number) => rows.reduce((all, r) => all + of(r), 0);
    expect(sum(incomeOf)).toBe(incomeOf(total!));
    expect(sum((r) => r.roomCents)).toBe(100000 + 700);
    expect(sum((r) => r.taxes.vat)).toBe(total!.taxes.vat);
    expect(sum((r) => r.taxes.service)).toBe(total!.taxes.service);
    expect(sum((r) => r.villaCents)).toBe(100000 - 33333);
    expect(rows.find((r) => r.end === "2027-02-05")?.roomCents).toBe(100000 - 66667 + 700);

    // Two halves are as much as the whole, also when one starts in the middle of the open days.
    const halves = [
      ...(await readIncome(db, { start: "2027-02-01", end: SECOND }, settings, today)),
      ...(await readIncome(db, { start: "2027-02-05", end: "2027-02-28" }, settings, today)),
    ];
    expect(halves).toEqual(rows);

    const csv = incomeAsCsv(rows, "USD").trim().split("\r\n");
    expect(csv[0]).toContain('"Hotel rooms","Food and beverages","Tours","Transfers"');
    expect(csv.at(-1)).toContain(
      '"Total","","USD",1007,50,70.01,90,0,0,-3.33,1213.68,666.67,1880.35,',
    );
  });

  it("lists guests nobody checked in or out", async () => {
    await arrived();
    await booked({ unit: 2, name: "No Show" });
    expect((await readLooseEnds(db, FIRST)).map((b) => b.name)).toEqual(["No Show"]);
    expect(await readLooseEnds(db, STAY.end)).toHaveLength(2);
  });

  it("matches Stripe, and catches a mistake on either side", async () => {
    const days = { start: "2027-02-01", end: "2027-02-02" };
    const compare = () => compareWithStripe(db, services.stripe, days);
    const id = await paidOnline();
    expect(await db.select().from(payments)).toMatchObject([{ method: "stripe", cents: 125400 }]);
    expect(await compare()).toEqual([]);

    await db.update(payments).set({ cents: 124400 });
    expect(await compare()).toMatchObject([{ oursCents: 124400, stripeCents: 125400 }]);
    await db.delete(payments);
    expect(await compare()).toMatchObject([{ oursCents: 0, stripeCents: 125400 }]);
    fake.down = true;
    await expect(compare()).rejects.toThrow();
    expect((await readBooking(db, id))?.status).toBe("confirmed");
  });

  it("notices a refund made in Stripe itself, also for an older payment", async () => {
    const id = await paidOnline();
    fake.olderPayments.add(`pi_${id}`);
    await services.stripe.refunds.create({ payment_intent: `pi_${id}`, amount: 4000 });
    const days = { start: "2027-02-10", end: "2027-02-10" };
    expect(await compareWithStripe(db, services.stripe, days)).toMatchObject([
      { oursCents: 125400, stripeCents: 121400 },
    ]);
    // Cancelling counts what went back already.
    expect(await cancelBooking(services, id, 125400)).toEqual({ byHand: 0 });
    expect(fake.refunded).toBe(125400);
    expect(await compareWithStripe(db, services.stripe, days)).toEqual([]);
  });
});
