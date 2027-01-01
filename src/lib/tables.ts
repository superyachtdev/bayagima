import "server-only";
import { and, asc, desc, eq, getTableColumns, lte, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, payments, roomTypes } from "@/db/schema";
import { VILLA } from "./availability";
import { isOwing, owedOf, readBills, type Bill } from "./bills";
import { newReference, readBooking, type Booking } from "./bookings";
import { addDays, todayInSriLanka, type Day } from "./dates";
import { HOTEL } from "./hotel";
import { money } from "./rates";
import { inRupees, rupees } from "./rupees";
import { readVillaNights } from "./villa";

/**
 * Outside guests, who eat here without a room. A table has a bill like a booking has, so orders,
 * payments and reports work the same. It is a booking with the status `walk-in`, without nights,
 * and it is open for as long as something is owed.
 *
 * The villa's guests have a tab of the same kind, on the villa's room type. It runs for their
 * whole stay, and its last day is the day they leave.
 */
const isTable = and(eq(bookings.status, "walk-in"), ne(bookings.roomTypeId, VILLA));
const isVillaTab = and(eq(bookings.status, "walk-in"), eq(bookings.roomTypeId, VILLA));
export const isVilla = (b: Pick<Booking, "roomTypeId">) => b.roomTypeId === VILLA;

const NO_NAME = "Villa guests";
/** What staff call it: "Table 5", or "The Villa, Dana Smith". */
export const titleOf = (b: Pick<Booking, "roomTypeId" | "name">) =>
  isVilla(b) && b.name !== NO_NAME ? `The Villa, ${b.name}` : b.name;

/** Starts a bill for a table. Doing it twice with the same id makes one bill. False if there is no room type yet. */
export async function openTable(db: Db, id: string, table: string, now = new Date()) {
  const today = todayInSriLanka(now);
  // A bill belongs to the hotel through its room type, so any of them will do.
  const [type] = await db.select().from(roomTypes).where(eq(roomTypes.propertyId, HOTEL)).limit(1);
  if (!type) return false;
  await open(db, id, type, `Table ${table}`, addDays(today, 1), true, now);
  return true;
}

/**
 * Starts a tab for the guests who are in the villa today. We know the name of those who booked
 * on our website, and only the dates of Airbnb's. If the calendar is empty, it is for one night.
 */
export async function openVillaTab(db: Db, id: string, now = new Date()) {
  const today = todayInSriLanka(now);
  const [[type], nights] = await Promise.all([
    db.select().from(roomTypes).where(eq(roomTypes.id, VILLA)),
    readVillaNights(db, today),
  ]);
  const here = nights.filter((n) => n.reserved && n.startsOn <= today);
  const stay = here.find((n) => n.booking) ?? here[0];
  const until = stay?.endsOn ?? addDays(today, 1);
  await open(db, id, type, stay?.booking?.name || NO_NAME, until, false, now);
}

async function open(
  db: Db,
  id: string,
  type: Pick<typeof roomTypes.$inferSelect, "id" | "currency">,
  name: string,
  endsOn: Day,
  sameDay: boolean,
  now: Date,
) {
  await db
    .insert(bookings)
    .values({
      id,
      reference: newReference(),
      roomTypeId: type.id,
      source: "staff",
      status: "walk-in",
      startsOn: todayInSriLanka(now),
      endsOn,
      sameDay,
      adults: 0,
      children: 0,
      name,
      email: "",
      phone: "",
      note: "",
      currency: type.currency,
      totalCents: 0,
      terms: "",
      heldUntil: now,
      createdAt: now,
      arrivedAt: now,
    })
    .onConflictDoNothing();
}

export async function readTable(db: Db, id: string): Promise<Booking | null> {
  const booking = await readBooking(db, id);
  // The villa's orders from before it had tabs are on one like this too, and it has no bill.
  return booking?.status === "walk-in" && booking.id !== VILLA ? booking : null;
}

/** Tables that still have to pay, the oldest first. */
export const openTables = (db: Db, until: Day = "9999-12-31") =>
  db
    .select()
    .from(bookings)
    .where(and(isTable, isOwing, lte(bookings.startsOn, until)))
    .orderBy(asc(bookings.createdAt));

/** Tabs of the villa that still have to pay, the oldest first. There is one, unless guests left without paying. */
export const openVillaTabs = (db: Db) =>
  db
    .select()
    .from(bookings)
    .where(and(isVillaTab, isOwing))
    .orderBy(asc(bookings.createdAt));

/** The guests of this tab leave today or have left, so an order may be for the next ones. */
export const hasEnded = (tab: Booking, now = new Date()) => tab.endsOn <= todayInSriLanka(now);

/** Bills that are paid, the latest first, to print one again. */
export const paidTables = (db: Db, place: "hotel" | "villa" = "hotel") =>
  db
    .select({
      ...getTableColumns(bookings),
      paidAt: sql<number>`(select max(p.at) from ${payments} as p where p.booking_id = ${bookings}.id)`.mapWith(
        (ms) => new Date(ms),
      ),
    })
    .from(bookings)
    .where(
      and(
        place === "villa" ? isVillaTab : isTable,
        sql`not ${isOwing}`,
        sql`exists (select 1 from ${payments} where ${payments.bookingId} = ${bookings.id})`,
      ),
    )
    .orderBy(desc(bookings.createdAt))
    .limit(15);

/** A table has one bill, until its guests want to split it, see `split.ts`. */
export async function readTableBills(db: Db, table: Booking) {
  const { bills } = await readBills(db, table);
  // One is empty when everything on it was cancelled, or went to other bills.
  const used = bills.filter((b) => b.totalCents !== 0 || b.payments.length > 0);
  return used.length > 0 ? used : bills.slice(0, 1);
}
/** Bill 1 is always there. */
export async function readTableBill(db: Db, table: Booking, number?: 1): Promise<Bill>;
export async function readTableBill(db: Db, table: Booking, number: number): Promise<Bill | undefined>;
export async function readTableBill(db: Db, table: Booking, number = 1) {
  return (await readBills(db, table)).bills.find((b) => b.number === number);
}

/** The bill that a new order goes on: the one they asked for, or the first that is not paid. */
export const billToAdd = (bills: Bill[], asked?: number) =>
  bills.find((b) => b.number === asked && b.owedCents > 0) ?? bills.find((b) => b.owedCents > 0) ?? bills[0];

/** What these owe, to the rupee, in words. */
export const readOwed = (db: Db, tables: Booking[], rate: number) =>
  Promise.all(
    tables.map(async (table) => {
      const bills = await readTableBills(db, table);
      const owed = bills.reduce((sum, bill) => sum + (inRupees(bill, rate)?.owed ?? 0), 0);
      return { table, owed: rate ? rupees(Math.abs(owed)) : money(Math.abs(owedOf(table)), table.currency) };
    }),
  );

export const readOpenBills = async (db: Db, rate: number) =>
  readOwed(db, await openTables(db), rate);
