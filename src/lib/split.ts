import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "@/db";
import {
  billAccepts,
  billNames,
  bookings,
  charges,
  customerScreen,
  orderItems,
  orders,
  payments,
  phoneOrders,
} from "@/db/schema";
import { addUp, businessDay, isOwing, readBills, running, type Bill, type Charge } from "./bills";
import type { Booking } from "./bookings";
import { todayInSriLanka } from "./dates";
import { inRupees } from "./rupees";
import { billName } from "./table-plan";
import { openTables } from "./tables";

/**
 * Splitting the bill of a table, and guests who sit down at another one. A split table has more
 * than one bill, as rooms can have. What was ordered moves to another bill as it is. Only a part
 * of a line, such as one of two beers, and an equal share are written as two `share` lines that
 * add up to nothing, so the books never change.
 */

/** Something that a guest can pay for, out of a bill. */
export type Piece = {
  id: number;
  what: string;
  /** How many are on this bill, and the price of one. */
  count: number;
  cents: number;
  lkr: number | null;
};

const isGone = (line: Charge, all: Charge[]) =>
  line.takesOffId !== null || all.some((c) => c.takesOffId === line.id);

/** What is on each of these bills, without what went to another one. */
export async function readPieces(db: Db, bills: Bill[]): Promise<Map<number, Piece[]>> {
  const all = bills.flatMap((b) => b.charges);
  const refs = all.flatMap((c) => c.orderLine ?? []);
  const items = await db
    .select()
    .from(orderItems)
    .where(
      sql`${orderItems.orderId} || ':' || ${orderItems.line} in (select value from json_each(${JSON.stringify(refs)}))`,
    );
  const ordered = new Map(items.map((i) => [`${i.orderId}:${i.line}`, i]));
  const pieceOf = (line: Charge): Piece[] => {
    if (isGone(line, all) || line.cents <= 0) return [];
    const item = ordered.get(line.orderLine ?? "");
    const of = item?.count ?? 1;
    const cents = line.cents / of;
    const away = all
      .filter((c) => c.partOfId === line.id && c.cents < 0 && !isGone(c, all))
      .reduce((sum, c) => sum - c.cents / cents, 0);
    const count = of - Math.round(away);
    const lkr = line.lkr === null ? null : line.lkr / of;
    return count > 0 ? [{ id: line.id, what: item?.name ?? line.what, count, cents, lkr }] : [];
  };
  return new Map(bills.map((b) => [b.number, b.charges.flatMap(pieceOf)]));
}

/** Bills that nobody has started to pay. What is on them can still go anywhere. */
export const isUntouched = (bill: Bill) => bill.owedCents > 0 && bill.payments.length === 0;

// ---------------------------------------------------------------- writing

/** True while this booking has exactly these lines, on these bills, and these payments. */
function unchanged(id: string, bills: Bill[]): SQL {
  const lines = bills
    .flatMap((b) => b.charges)
    .sort((a, b) => a.id - b.id)
    .map((c) => `${c.id}:${c.bill}`)
    .join();
  const paid = Math.max(0, ...bills.flatMap((b) => b.payments.map((p) => p.id)));
  return sql`(${running(id)}
    and ${lines} = (select coalesce(group_concat(id || ':' || bill), '') from
      (select id, bill from ${charges} where ${charges.bookingId} = ${id} order by id))
    and ${paid} = (select coalesce(max(${payments.id}), 0) from ${payments} where ${payments.bookingId} = ${id}))`;
}

/** Writes all of it, or nothing if `when` does not hold: reading broken JSON ends the batch. */
async function writeIf(db: Db, when: SQL, writes: BatchItem<"sqlite">[]): Promise<boolean> {
  try {
    const check = db.select({ ok: sql`case when ${when} then 1 else json('{') end` }).from(sql`(select 1)`);
    await db.batch([check, ...writes]);
    return true;
  } catch (error) {
    const { message, cause } = error as Error;
    if (/malformed JSON/i.test(`${message} ${cause}`)) return false;
    throw error;
  }
}

type Share = Pick<Charge, "what" | "cents" | "lkr"> & { from: number; to: number; rest: string; partOfId?: number };

/** Takes a share off one bill and puts it on another. `rest` is what the first one says. */
function shareRows(db: Db, table: Booking, s: Share, who: string, now: Date) {
  const row = {
    bookingId: table.id,
    day: businessDay(todayInSriLanka(now)) as unknown as string,
    at: now,
    who,
    kind: "share" as const,
    partOfId: s.partOfId,
    splitId: randomUUID(),
  };
  return db.insert(charges).values([
    { ...row, bill: s.from, what: s.rest, cents: -s.cents, lkr: s.lkr === null ? null : -s.lkr },
    { ...row, bill: s.to, what: s.what, cents: s.cents, lkr: s.lkr },
  ]);
}

const nextBill = (bills: Bill[]) => Math.max(...bills.map((b) => b.number)) + 1;

/**
 * Moves what someone had to a new bill, or to one of the others. Gives the number of that bill, or
 * what is wrong.
 */
export async function splitByItems(
  db: Db,
  table: Booking,
  s: { from: number; to: number | "new"; picks: { id: number; count: number }[] },
  who: string,
  now = new Date(),
): Promise<number | "changed" | "everything"> {
  const bills = (await readBills(db, table)).bills;
  const from = bills.find((b) => b.number === s.from);
  const to = s.to === "new" ? nextBill(bills) : s.to;
  if (!from || to === s.from) return "changed";
  if (s.to !== "new" && !bills.some((b) => b.number === to && isUntouched(b))) return "changed";
  const pieces = (await readPieces(db, bills)).get(s.from)!;
  const whole: number[] = [];
  const parts: Share[] = [];
  let moved = 0;
  for (const { id, count } of s.picks) {
    const piece = pieces.find((p) => p.id === id);
    if (!piece || count < 1 || count > piece.count) return "changed";
    const cents = piece.cents * count;
    moved += cents;
    const line = from.charges.find((c) => c.id === id)!;
    if (cents === line.cents) {
      whole.push(id);
      continue;
    }
    const what = count > 1 ? `${piece.what} × ${count}` : piece.what;
    const lkr = piece.lkr === null ? null : piece.lkr * count;
    parts.push({ from: s.from, to, what, rest: `${what}, on another bill`, cents, lkr, partOfId: id });
  }
  if (moved === 0) return "changed";
  if (moved >= from.owedCents) return "everything";
  const done = await writeIf(db, unchanged(table.id, bills), [
    ...(whole.length > 0 ? [db.update(charges).set({ bill: to }).where(inArray(charges.id, whole))] : []),
    ...parts.map((p) => shareRows(db, table, p, who, now)),
  ]);
  return done ? to : "changed";
}

/** Splits what a bill still owes into equal parts, to the rupee. The first one keeps the rest. */
export async function splitEqually(
  db: Db,
  table: Booking,
  s: { from: number; people: number; rate: number },
  who: string,
  now = new Date(),
): Promise<boolean> {
  const bills = (await readBills(db, table)).bills;
  const from = bills.find((b) => b.number === s.from);
  if (!from || s.people < 2) return false;
  const cents = Math.floor(from.owedCents / s.people);
  const owed = inRupees(from, s.rate)?.owed;
  const lkr = owed === undefined ? null : Math.floor(owed / s.people / 100) * 100;
  if (cents <= 0 || lkr === 0) return false;
  const first = nextBill(bills);
  const shares = Array.from({ length: s.people - 1 }, (_, n) => ({
    from: s.from,
    to: first + n,
    what: `Equal share, 1 of ${s.people}`,
    rest: "Equal shares, on the other bills",
    cents,
    lkr,
  }));
  return writeIf(
    db,
    unchanged(table.id, bills),
    shares.map((share) => shareRows(db, table, share, who, now)),
  );
}

/** The bills that `joinBills` puts together: one that owes, and all others that nobody has paid. */
export function joinable(bills: Bill[]): { to: number; from: number[] } | null {
  const [to, ...others] = bills.filter((b) => b.owedCents !== 0);
  const from = others.filter((b) => b.payments.length === 0).map((b) => b.number);
  return to && from.length > 0 ? { to: to.number, from } : null;
}

/** Undoes the split, except for bills that were paid. */
export async function joinBills(db: Db, table: Booking, who: string, now = new Date()): Promise<boolean> {
  const bills = (await readBills(db, table)).bills;
  const join = joinable(bills);
  if (!join) return false;
  const numbers = [join.to, ...join.from];
  const all = bills.flatMap((b) => b.charges);
  // Shares between these bills are taken off. Those of a paid bill stay.
  const shares = all.filter(
    (c) =>
      c.splitId &&
      !isGone(c, all) &&
      all.filter((o) => o.splitId === c.splitId && numbers.includes(o.bill)).length === 2,
  );
  const day = businessDay(todayInSriLanka(now)) as unknown as string;
  const row = ({ bookingId, kind, what, cents, lkr, id, partOfId }: Charge) =>
    db.insert(charges).values({
      ...{ bookingId, kind, what, partOfId, day, who },
      bill: join.to,
      at: now,
      cents: -cents,
      lkr: lkr === null ? null : -lkr,
      takesOffId: id,
    });
  const ours = eq(charges.bookingId, table.id);
  return writeIf(db, unchanged(table.id, bills), [
    ...shares.map(row),
    db.update(charges).set({ bill: join.to }).where(and(ours, inArray(charges.bill, join.from))),
    db.delete(billNames).where(and(eq(billNames.bookingId, table.id), inArray(billNames.bill, join.from))),
    db.delete(billAccepts).where(and(eq(billAccepts.bookingId, table.id), inArray(billAccepts.bill, join.from))),
  ]);
}

// ---------------------------------------------------------------- another table

/** Where the kitchen has to bring what these guests still wait for. */
const sendTo = (db: Db, bookingId: string, place: string) =>
  db.update(orders).set({ place }).where(
    and(
      eq(orders.bookingId, bookingId),
      sql`exists (select 1 from ${orderItems} where ${orderItems.orderId} = ${orders.id}
        and ${orderItems.status} in ('new', 'ready'))`,
    ),
  );

const bare = (name: string) => name.replace(/^table\s*/i, "");

/** What these guests sent from a phone, unless others sit at their old table too. */
async function movePhones(db: Db, table: Booking, to: string) {
  const same = (await openTables(db)).filter((t) => t.name.toLowerCase() === table.name.toLowerCase());
  if (same.some((t) => t.id !== table.id)) return [];
  const old = bare(table.name).toLowerCase();
  return [
    db
      .update(phoneOrders)
      .set({ table: to })
      .where(sql`lower(${phoneOrders.table}) = ${old} and ${phoneOrders.doneAt} is null`),
  ];
}

/** The guests of a table sit down at another one and keep their bills. */
export async function moveTable(db: Db, table: Booking, to: string): Promise<boolean> {
  return writeIf(db, sql`exists (select 1 from ${bookings} where ${bookings.id} = ${table.id} and ${isOwing})`, [
    db.update(bookings).set({ name: billName(to) }).where(eq(bookings.id, table.id)),
    sendTo(db, table.id, billName(to)),
    ...(await movePhones(db, table, to)),
  ]);
}

/** Only a table with one bill, with nothing paid on it, can go on the bill of another table. */
export const canJoin = (bills: Bill[]) => bills.length === 1 && isUntouched(bills[0]);

/** They sit down with the guests of another table, and everything goes on that bill. */
export async function joinTable(db: Db, table: Booking, other: Booking): Promise<boolean> {
  if (table.id === other.id || table.roomTypeId !== other.roomTypeId) return false;
  const [{ bills: mine }, { bills: theirs }] = await Promise.all([readBills(db, table), readBills(db, other)]);
  const bill = theirs.find((b) => b.owedCents > 0);
  if (!canJoin(mine) || !bill) return false;
  return writeIf(db, sql`${unchanged(table.id, mine)} and ${unchanged(other.id, theirs)}`, [
    db.update(charges).set({ bookingId: other.id, bill: bill.number }).where(eq(charges.bookingId, table.id)),
    sendTo(db, table.id, other.name),
    ...(await movePhones(db, table, bare(other.name))),
    db.update(orders).set({ bookingId: other.id }).where(eq(orders.bookingId, table.id)),
    db.delete(billAccepts).where(eq(billAccepts.bookingId, table.id)),
    db.update(customerScreen).set({ bookingId: null, shownAt: null }).where(eq(customerScreen.bookingId, table.id)),
    addUp(db, table.id),
    addUp(db, other.id),
  ]);
}
