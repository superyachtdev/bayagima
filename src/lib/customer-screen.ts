import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { billAccepts, customerScreen } from "@/db/schema";
import { readBills, type Bill } from "./bills";
import type { Booking } from "./bookings";
import type { ScreenView } from "./customer-view";
import { formatTime } from "./dates";
import { readSettings } from "./hotel-settings";
import { money } from "./rates";
import { inRupees, rupees } from "./rupees";
import { shownLines } from "./shown-lines";
import { readTable, readTableBill } from "./tables";

/**
 * The iPad that outside guests see. Staff put the bill of a table on it, the guest accepts it there
 * and the staff member on their own screen, and only then can staff take the money. Without an
 * iPad that is set up, there is nothing to accept.
 */
export const SCREEN_COOKIE = "customer-screen";
const ONE = 1;
const THANKS_MS = 30_000;
/** A bill that nobody accepted or paid does not stay on the iPad for longer than this. */
const LONGEST_MS = 3 * 3600_000;

const hash = (key: string) => createHash("sha256").update(key).digest("hex");
/** A number for the lines on a bill. Splitting can take a line away, so the last one is not enough. */
const linesOf = (bill: Bill) => bill.charges.reduce((sum, c) => (sum * 31 + c.id) % 2_147_483_647, 7);

export const readScreen = async (db: Db) => (await db.select().from(customerScreen))[0] ?? null;

/** Makes a device the customer screen. The one before it stops working. */
export async function setUpScreen(db: Db, key: string, who: string, now = new Date()) {
  const row = { key: hash(key), at: now, who, bookingId: null, bill: 1, shownAt: null };
  await db
    .insert(customerScreen)
    .values({ id: ONE, ...row })
    .onConflictDoUpdate({ target: customerScreen.id, set: row });
}

export const removeScreen = (db: Db) => db.delete(customerScreen);

export const showOnScreen = (db: Db, tableId: string, now = new Date(), bill = 1) =>
  db.update(customerScreen).set({ bookingId: tableId, bill, shownAt: now });

/** Who has agreed to this bill as it is now. */
export async function readAccepts(db: Db, bill: Bill, tableId: string) {
  const [screen, [row]] = await Promise.all([
    readScreen(db),
    db
      .select()
      .from(billAccepts)
      .where(and(eq(billAccepts.bookingId, tableId), eq(billAccepts.bill, bill.number))),
  ]);
  const seen = linesOf(bill);
  // Once it is paid, it was the bill they agreed to.
  const now = row && (row.lastLine === seen || bill.owedCents === 0) ? row : null;
  const [guest, staff, skipped] = [!!now?.guestAt, !!now?.staffAt, !!now?.skippedAt];
  return {
    seen,
    guest,
    staff,
    skipped,
    /** When, and by whom, for this bill. */
    guestAt: now?.guestAt ?? null,
    staffAt: now?.staffAt ?? null,
    staffWho: now?.staffWho ?? "",
    skippedAt: now?.skippedAt ?? null,
    skippedWho: now?.skippedWho ?? "",
    isShown: screen?.bookingId === tableId && screen.bill === bill.number,
    isReady: !screen || skipped || (guest && staff),
  };
}
export type Accepts = Awaited<ReturnType<typeof readAccepts>>;

/** False if the bill is no longer the one they saw, so that nobody accepts something else. */
export async function acceptBill(
  db: Db,
  table: Booking,
  side: "guest" | "staff" | "skipped",
  seen: number,
  now = new Date(),
  who?: string,
  number = 1,
): Promise<boolean> {
  const bill = await readTableBill(db, table, number);
  if (!bill || linesOf(bill) !== seen) return false;
  const mine = { [`${side}At`]: now, ...(side !== "guest" && { [`${side}Who`]: who ?? "" }) };
  // What was accepted for an older bill does not count any more.
  const keep = (column: "guestAt" | "staffAt" | "staffWho" | "skippedAt" | "skippedWho") =>
    sql`case when ${billAccepts.lastLine} = ${seen} then ${billAccepts[column]} end`;
  await db
    .insert(billAccepts)
    .values({ bookingId: table.id, bill: number, lastLine: seen, ...mine })
    .onConflictDoUpdate({
      target: [billAccepts.bookingId, billAccepts.bill],
      set: {
        lastLine: seen,
        guestAt: keep("guestAt"),
        staffAt: keep("staffAt"),
        staffWho: keep("staffWho"),
        skippedAt: keep("skippedAt"),
        skippedWho: keep("skippedWho"),
        ...mine,
      },
    });
  return true;
}

/** The bill on this iPad, or why there is none. */
async function tableOn(db: Db, key: string | undefined, now: Date) {
  const screen = await readScreen(db);
  if (!key || screen?.key !== hash(key)) return "setup";
  if (!screen.bookingId || now.getTime() - screen.shownAt!.getTime() > LONGEST_MS) return "idle";
  const table = await readTable(db, screen.bookingId);
  const bills = table ? (await readBills(db, table)).bills : [];
  // It is gone when staff put the bills together again.
  const bill = bills.find((b) => b.number === screen.bill);
  return table && bill ? { table, bill, isSplit: bills.length > 1 } : "idle";
}

/** The guest pressed Accept on the iPad. */
export async function acceptAsGuest(db: Db, key: string | undefined, seen: number, now = new Date()) {
  const on = await tableOn(db, key, now);
  return typeof on !== "string" && acceptBill(db, on.table, "guest", seen, now, undefined, on.bill.number);
}

/** What the iPad shows now. */
export async function readView(db: Db, key: string | undefined, now = new Date()): Promise<ScreenView> {
  const on = await tableOn(db, key, now);
  if (typeof on === "string") return { show: on } as ScreenView;
  const { table, bill, isSplit } = on;
  const { rupees: rate } = await readSettings(db);
  const { guest, staff, skipped, seen } = await readAccepts(db, bill, table.id);
  if (bill.owedCents <= 0 || skipped) {
    const paidAt = bill.payments.at(-1)?.at.getTime() ?? 0;
    if (!skipped && now.getTime() - paidAt < THANKS_MS) return { show: "thanks" };
    // Then it need not read this bill again every few seconds.
    await db
      .update(customerScreen)
      .set({ bookingId: null, shownAt: null })
      .where(and(eq(customerScreen.id, ONE), eq(customerScreen.bookingId, table.id)));
    return { show: "idle" };
  }
  if (guest && staff) return { show: "thanks" };
  const lkr = inRupees(bill, rate);
  const price = (cents: number, own = 0) => {
    const usd = money(cents, table.currency);
    return lkr ? { main: rupees(own), small: usd } : { main: usd, small: "" };
  };
  return {
    show: "bill",
    seen,
    accepted: guest,
    name: isSplit ? `${table.name}, bill ${bill.number}` : table.name,
    lines: shownLines(bill.charges).map((c) => ({ id: c.id, what: c.what, when: formatTime(c.at), ...price(c.cents, lkr?.of(c)) })),
    paid: bill.paidCents > 0 ? price(bill.paidCents, lkr?.paid) : null,
    toPay: price(bill.owedCents, lkr?.owed),
  };
}
