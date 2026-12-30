import "server-only";
import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, payments, roomTypes } from "@/db/schema";
import { VILLA } from "./availability";
import { isOwing, readBills } from "./bills";
import { newReference, readBooking, type Booking } from "./bookings";
import { addDays, todayInSriLanka, type Day } from "./dates";
import { HOTEL } from "./hotel";
import { money } from "./rates";
import { inRupees, rupees } from "./rupees";

/**
 * Outside guests, who eat here without a room. A table has a bill like a booking has, so orders,
 * payments and reports work the same. It is a booking with the status `walk-in`, without nights,
 * and it is open for as long as something is owed.
 */
const isTable = eq(bookings.status, "walk-in");

/** Starts a bill for a table. Doing it twice with the same id makes one bill. */
export async function openTable(db: Db, id: string, table: string, now = new Date()) {
  const today = todayInSriLanka(now);
  // A bill belongs to the hotel through its room type, so any of them will do.
  const [type] = await db.select().from(roomTypes).where(eq(roomTypes.propertyId, HOTEL)).limit(1);
  await db
    .insert(bookings)
    .values({
      id,
      reference: newReference(),
      roomTypeId: type.id,
      source: "staff",
      status: "walk-in",
      startsOn: today,
      endsOn: addDays(today, 1),
      sameDay: true,
      adults: 0,
      children: 0,
      name: `Table ${table}`,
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
  // All orders for the villa are on one like this too, and it has no bill.
  return booking?.status === "walk-in" && booking.id !== VILLA ? booking : null;
}

/** Tables that still have to pay, the oldest first. */
export const openTables = (db: Db, until: Day = "9999-12-31") =>
  db
    .select()
    .from(bookings)
    .where(and(isTable, isOwing, lte(bookings.startsOn, until)))
    .orderBy(asc(bookings.createdAt));

/** Tables that have paid, the latest first, to print a bill again. */
export const paidTables = (db: Db) =>
  db
    .select()
    .from(bookings)
    .where(
      and(
        isTable,
        sql`not ${isOwing}`,
        sql`exists (select 1 from ${payments} where ${payments.bookingId} = ${bookings.id})`,
      ),
    )
    .orderBy(desc(bookings.createdAt))
    .limit(15);

/** A table has one bill. */
export const readTableBill = async (db: Db, table: Booking) => (await readBills(db, table)).bills[0];

/** What open tables owe, to the rupee, in words. */
export const readOpenBills = async (db: Db, rate: number) =>
  Promise.all(
    (await openTables(db)).map(async (table) => {
      const bill = await readTableBill(db, table);
      const owed = Math.abs(inRupees(bill, rate)?.owed ?? 0);
      return { table, owed: rate ? rupees(owed) : money(Math.abs(bill.owedCents), table.currency) };
    }),
  );
