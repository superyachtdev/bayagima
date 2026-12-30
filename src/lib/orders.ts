import "server-only";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, charges, guests, menuItems, orderItems, orders } from "@/db/schema";
import { addUp, businessDay, isUnlocked, running, takeOff } from "./bills";
import { VILLA } from "./availability";
import { addDays, todayInSriLanka } from "./dates";
import { bringBack, takeForOrder } from "./stock";

/** Food and drinks for guests in the house and at tables. What they order is on their bill at once. */

export type MenuItem = typeof menuItems.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type Status = OrderItem["status"];

export const readMenu = (db: Db) =>
  db
    .select()
    .from(menuItems)
    .where(eq(menuItems.active, true))
    .orderBy(desc(menuItems.kind), asc(menuItems.id));

type NewOrder = Omit<typeof orders.$inferInsert, "at">;
export type NewLine = Pick<OrderItem, "name" | "kind" | "cents" | "count"> & {
  lkr?: number;
  /** Its number on the menu, to take what its recipe says out of the stock. */
  item?: number;
};

/**
 * Sends an order and puts it on the given bill, both or neither. Sending the same id again
 * changes nothing. False if the guest is not in the house, or if the bill has an invoice.
 */
export async function placeOrder(
  db: Db,
  order: NewOrder,
  bill: number,
  lines: NewLine[],
  now = new Date(),
): Promise<boolean> {
  const { id, bookingId, room, place, note, who } = order;
  const items = JSON.stringify(lines.map((item, line) => ({ ...item, line })));
  const isMine = sql`exists (select 1 from ${orders}
    where ${orders.id} = ${id} and ${orders.bookingId} = ${bookingId} and ${orders.at} = ${now.getTime()})`;
  await db.batch([
    db
      .insert(orders)
      .select(
        sql`select ${id}, ${bookingId}, ${room}, ${place}, ${note}, ${now.getTime()}, ${who}
          where ${running(bookingId)} and ${isUnlocked(bookingId, bill)}
          and exists (select 1 from ${bookings} where ${bookings.id} = ${bookingId}
            and ${bookings.arrivedAt} is not null and ${bookings.leftAt} is null)`,
      )
      .onConflictDoNothing(),
    db
      .insert(orderItems)
      .select(
        sql`select ${id}, value ->> 'line', value ->> 'name', value ->> 'kind', value ->> 'cents',
          value ->> 'count', 'new', coalesce(value ->> 'lkr', 0) from json_each(${items}) where ${isMine}`,
      )
      .onConflictDoNothing(),
    db
      .insert(charges)
      .select(
        sql`select null, ${bookingId}, ${bill}, ${businessDay(todayInSriLanka(now))}, ${now.getTime()},
          ${who}, kind, name || case when count > 1 then ' × ' || count else '' end,
          cents * count, null, order_id || ':' || line, nullif(lkr * count, 0)
          from ${orderItems} where ${orderItems.orderId} = ${id} and ${isMine}`,
      )
      .onConflictDoNothing(),
    addUp(db, bookingId),
    ...takeForOrder(db, "hotel", id, items, who, isMine, now),
  ]);
  const [sent] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.bookingId, bookingId)));
  return !!sent;
}

/**
 * Writes down what villa guests ordered. It is served already, so the hotel’s kitchen never sees
 * it, and it goes on no bill. It keeps its prices and takes from the villa’s stock. All of them belong to one standing booking
 * with the status `walk-in`, which owes nothing and so is on no list.
 */
export async function placeVillaOrder(
  db: Db,
  order: Pick<NewOrder, "id" | "note" | "who">,
  lines: NewLine[],
  now = new Date(),
): Promise<boolean> {
  const { id, note, who } = order;
  const today = todayInSriLanka(now);
  const items = JSON.stringify(lines.map((item, line) => ({ ...item, line })));
  const isMine = sql`exists (select 1 from ${orders}
    where ${orders.id} = ${id} and ${orders.bookingId} = ${VILLA} and ${orders.at} = ${now.getTime()})`;
  await db.batch([
    db
      .insert(bookings)
      .values({
        id: VILLA,
        reference: "VILLA-ORDERS",
        roomTypeId: VILLA,
        source: "staff",
        status: "walk-in",
        startsOn: today,
        endsOn: addDays(today, 1),
        adults: 0,
        children: 0,
        name: "Villa guests",
        email: "",
        phone: "",
        note: "",
        currency: "usd",
        totalCents: 0,
        terms: "",
        heldUntil: now,
        createdAt: now,
      })
      .onConflictDoNothing(),
    db
      .insert(orders)
      .values({ id, bookingId: VILLA, room: "The Villa", place: "", note, at: now, who })
      .onConflictDoNothing(),
    db
      .insert(orderItems)
      .select(
        sql`select ${id}, value ->> 'line', value ->> 'name', value ->> 'kind', value ->> 'cents',
          value ->> 'count', 'served', coalesce(value ->> 'lkr', 0) from json_each(${items}) where ${isMine}`,
      )
      .onConflictDoNothing(),
    ...takeForOrder(db, "villa", id, items, who, isMine, now),
  ]);
  const [sent] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.bookingId, VILLA)));
  return !!sent;
}

/** Moves lines on: from new to ready, and from there to served. Skipping a step is fine. */
export async function moveOrder(
  db: Db,
  orderId: string,
  lines: number[],
  status: "new" | "ready" | "served",
): Promise<boolean> {
  const moved = await db
    .update(orderItems)
    .set({ status })
    .where(
      and(
        eq(orderItems.orderId, orderId),
        inArray(orderItems.line, lines),
        inArray(orderItems.status, ["new", "ready", "served"]),
      ),
    )
    .returning({ line: orderItems.line });
  return moved.length > 0;
}

/**
 * Cancels one line and takes it off the bill. Its ingredients go back in the stock, or count as
 * waste if it was made already. For the villa it only corrects what staff typed. False if an invoice has locked the bill.
 */
export async function cancelLine(
  db: Db,
  orderId: string,
  line: number,
  who: string,
  now = new Date(),
): Promise<boolean> {
  const [[order], [charge]] = await Promise.all([
    db.select().from(orders).where(eq(orders.id, orderId)),
    db
      .select()
      .from(charges)
      .where(eq(charges.orderLine, `${orderId}:${line}`)),
  ]);
  // The villa has no bill to take it off.
  const isVilla = order?.bookingId === VILLA;
  if (!charge && !isVilla) return false;
  if (charge) await takeOff(db, charge, who, now);
  // It may also have been taken off the bill before, on the booking’s page.
  const isOff = isVilla
    ? sql`true`
    : sql`exists (select 1 from ${charges} where ${charges.takesOffId} = ${charge.id})`;
  const results = await db.batch([
    ...bringBack(db, orderId, line, who, isOff, !isVilla, now),
    db
      .update(orderItems)
      .set({ status: "cancelled" })
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.line, line), isOff))
      .returning({ line: orderItems.line }),
  ]);
  return results[3].length > 0;
}

/** Orders that someone still waits for, oldest first, and the latest that are done. */
export async function readOrders(db: Db, now = new Date()) {
  const dayAgo = new Date(now.getTime() - 24 * 3600_000);
  const waiting = sql`exists (select 1 from ${orderItems} where ${orderItems.orderId} = ${orders.id}
    and ${orderItems.status} in ('new', 'ready'))`;
  const list = (isOpen: boolean) =>
    db
      .select({ order: orders, name: bookings.name, allergies: guests.allergies })
      .from(orders)
      .innerJoin(bookings, eq(bookings.id, orders.bookingId))
      .leftJoin(guests, eq(guests.id, bookings.guestId))
      .where(
        and(
          ne(orders.bookingId, VILLA),
          isOpen ? waiting : and(gte(orders.at, dayAgo), sql`not ${waiting}`),
        ),
      );
  const [open, done] = await Promise.all([
    list(true).orderBy(asc(orders.at)).limit(60),
    list(false).orderBy(desc(orders.at)).limit(20),
  ]);
  const ids = [...open, ...done].map(({ order }) => order.id);
  const lines =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(orderItems)
          .where(inArray(orderItems.orderId, ids))
          .orderBy(asc(orderItems.line));
  const withLines = (rows: typeof open) =>
    rows.map((row) => ({ ...row, lines: lines.filter((l) => l.orderId === row.order.id) }));
  return { open: withLines(open), done: withLines(done) };
}

/** One key for each order with something to make, for the kitchen and the bar apart. */
export const waitingKeys = (open: OpenOrder[], kind?: OrderItem["kind"]) => [
  ...new Set(
    open.flatMap(({ order, lines }) =>
      lines
        .filter((l) => l.status === "new" && (!kind || l.kind === kind))
        .map((l) => `${order.id}:${l.kind}`),
    ),
  ),
];

/** Cancels what nobody has made yet. Returns how many lines, for the waiter who made a mistake. */
export async function undoOrder(db: Db, orderId: string, who: string): Promise<number> {
  const lines = await db
    .select({ line: orderItems.line })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, "new")));
  let count = 0;
  for (const { line } of lines) if (await cancelLine(db, orderId, line, who)) count++;
  return count;
}

export type OpenOrder = Awaited<ReturnType<typeof readOrders>>["open"][number];
