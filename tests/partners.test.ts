import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { billNames, bookingNights, bookings, charges, payments, roomGroups, rooms } from "@/db/schema";
import { readBills, takePayment } from "@/lib/bills";
import { cancelBooking, readBooking, readGroup } from "@/lib/bookings";
import { readReport } from "@/lib/day-close";
import { addStay, checkIn, checkOut, cleanAfterChange, planRoomChange, readStay } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { readShares } from "@/lib/later-payments";
import { billCompany, commissionOf, isDue, payCommission, readOpen, readPartner, savePartner } from "@/lib/partners";
import { addGroup, addRooms, nameRoom, readLateGroups, readRoomGroup, releaseUnnamed } from "@/lib/room-groups";
import { plainPrices } from "./plain-prices";

const NOW = new Date("2027-01-10T06:00:00Z");
const TODAY = "2027-01-10";
const [SMALL, SUITE] = ["hotel-1", "hotel-3"];

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await plainPrices(db);
}, 30_000);
afterAll(() => cloudflare.dispose());
beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  await db.batch([
    db.delete(payments),
    db.delete(charges),
    db.delete(billNames),
    db.delete(bookings),
    db.delete(roomGroups),
    db.update(rooms).set({ cleaning: "checked" }),
  ]);
});

const stay = (more: Partial<Parameters<typeof addStay>[1]> = {}) =>
  addStay(
    db,
    {
      roomTypeId: SMALL,
      stay: { start: TODAY, end: "2027-01-13" },
      adults: 2,
      children: 0,
      name: "Nimal",
      email: "nimal@example.com",
      phone: "",
      note: "",
      currency: "usd",
      totalCents: 30000,
      terms: "",
      ...more,
    },
    NOW,
  ) as Promise<string>;
const pay = (bookingId: string, cents: number) =>
  takePayment(db, { bookingId, bill: 1, cents, method: "card machine", who: "Test" }, NOW);

it("ends a booking whose guest did not come, and keeps the money as income", async () => {
  const id = await stay();
  await pay(id, 30000);
  const done = await cancelBooking(
    { db, stripe: null },
    id,
    20000,
    { who: "Test", method: "card machine", noShow: true },
    NOW,
  );
  expect(done).toEqual({ byHand: 20000 });
  expect(await readBooking(db, id)).toMatchObject({ status: "cancelled", noShowAt: NOW });
  expect(await db.select().from(bookingNights)).toEqual([]);
  const { report } = await readReport(db, { start: TODAY, end: TODAY }, await readSettings(db));
  expect(report.roomCents).toBe(10000);
});

it("owes an agent commission once the stay is over, and only once", async () => {
  const agent = await savePartner(db, null, { kind: "agent", name: "Lanka Tours", commissionPercent: 15 });
  const id = await stay({ partnerId: agent, commissionPercent: 15, cameFrom: "agent" });
  expect(isDue((await readBooking(db, id))!)).toBe(false);
  expect(await payCommission(db, agent, [id], TODAY)).toBe(0);
  await checkIn(db, id, [], TODAY, NOW);
  await checkOut(db, id, "2027-01-13", true, NOW);
  const after = (await readBooking(db, id))!;
  expect(commissionOf(after)).toBe(4500);
  expect((await readOpen(db)).get(agent)).toEqual({ stays: 1, owedCents: 30000, commissionCents: 4500 });
  expect(await payCommission(db, agent, [id], TODAY)).toBe(1);
  expect(await payCommission(db, agent, [id], TODAY)).toBe(0);
});

it("makes the bill out to the company", async () => {
  const id = await stay();
  const company = await savePartner(db, null, { kind: "company", name: "Ceylon Tea Ltd", taxNumber: "123" });
  await billCompany(db, id, (await readPartner(db, company))!);
  const { bills } = await readBills(db, (await readBooking(db, id))!);
  expect(bills[0]).toMatchObject({ name: "Ceylon Tea Ltd", taxNumber: "123" });
});

it("plans another room for the second part of a stay", async () => {
  const id = await stay();
  const [suite] = await db.select().from(rooms).where(eq(rooms.roomTypeId, SUITE));
  expect(await planRoomChange(db, id, suite, TODAY, TODAY)).toBe(false);
  expect(await planRoomChange(db, id, suite, "2027-01-12", TODAY)).toBe(true);
  const planned = (await readStay(db, id))!;
  expect(planned.rooms).toHaveLength(2);
  expect(planned.room?.id).toBe(suite.id);
  // The nights before stay in the first room, which is cleaned on the day of the move.
  await checkIn(db, id, [], TODAY, NOW);
  const dirty = () => db.select().from(rooms).where(eq(rooms.cleaning, "dirty"));
  await cleanAfterChange(db, "2027-01-11");
  expect(await dirty()).toEqual([]);
  await cleanAfterChange(db, "2027-01-12");
  expect((await dirty()).map((r) => r.roomTypeId)).toEqual([SMALL]);
  // Taken by someone else, so nothing changes.
  const other = await stay({ email: "", name: "Kamal" });
  expect(await planRoomChange(db, other, suite, "2027-01-12", TODAY)).toBe(false);
  expect((await readStay(db, other))!.rooms).toHaveLength(1);
});

it("keeps rooms for a wedding, names them, and gives the rest back", async () => {
  const dates = { start: "2027-02-01", end: "2027-02-04" };
  const organiser = {
    name: "Perera wedding",
    organiser: "Saman Perera",
    email: "saman@example.com",
    phone: "+94 77 000 0000",
    percentOff: 10,
    releaseOn: TODAY,
    notes: "",
  };
  const wanted = [{ roomTypeId: SMALL, count: 3 }];
  expect(await addGroup(db, { ...organiser, stay: dates, wanted: [{ roomTypeId: SMALL, count: 20 }] }, NOW)).toBeNull();
  expect(await db.select().from(roomGroups)).toEqual([]);

  const id = (await addGroup(db, { ...organiser, stay: dates, wanted }, NOW))!;
  const read = async () => (await readRoomGroup(db, id))!;
  const { group, rooms: before } = await read();
  expect(before).toHaveLength(3);
  expect(new Set(before.map((r) => r.booking.groupId)).size).toBe(1);
  expect(await addRooms(db, group, dates, [{ roomTypeId: SUITE, count: 1 }], NOW)).toBe(true);
  const kept = (await read()).rooms;
  expect(new Set(kept.map((r) => r.booking.groupId)).size).toBe(1);

  // One guest pays for their own room, even though it was the first one.
  const first = kept.find((r) => r.booking.id === r.booking.groupId)!.booking;
  const others = kept.filter((r) => r.booking.id !== first.id).map((r) => r.booking);
  const who = { name: "Ama", email: "ama@example.com", phone: "" };
  expect(await nameRoom(db, group, first.id, who)).toBe(true);
  expect(await readBooking(db, first.id)).toMatchObject({ groupId: null, name: "Ama" });
  expect(await readGroup(db, first.id)).toHaveLength(1);
  // The organiser pays for this one.
  expect(await nameRoom(db, group, others[0].id, { name: "Ravi", email: "", phone: "" })).toBe(true);
  const together = await readGroup(db, others[0].id);
  expect(together).toHaveLength(3);
  expect(await readShares(db, together)).toHaveLength(3);

  expect((await readLateGroups(db, TODAY)).map((g) => g.unnamed)).toEqual([2]);
  expect(await releaseUnnamed(db, id, "Test")).toBe(2);
  expect((await readRoomGroup(db, id))!.rooms.filter((r) => r.booking.status === "confirmed")).toHaveLength(2);
  expect((await readGroup(db, others[0].id)).filter((b) => b.status === "confirmed")).toMatchObject([{ id: others[0].id, name: "Ravi" }]);
  expect(await readLateGroups(db, TODAY)).toEqual([]);
});
