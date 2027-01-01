import "server-only";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, charges, guests, menuItems, menuPhotos, orderItems, orders } from "@/db/schema";
import { addUp, businessDay, isUnlocked, running, takeOff } from "./bills";
import { VILLA } from "./availability";
import { todayInSriLanka } from "./dates";
import { addStep, readStepsOf, type Step } from "./order-steps";
import { bringBack, takeForOrder, type Place } from "./stock";

/** Food and drinks for guests in the house, at tables and in the villa. What they order is on their bill at once. */

export type MenuItem = typeof menuItems.$inferSelect;
export { readStepsOn, type Step } from "./order-steps";
export type OrderItem = typeof orderItems.$inferSelect;
export type OrderLine = OrderItem & { steps: Step[] };
export type Status = OrderItem["status"];

/** What can be ordered at the hotel or in the villa. */
export const readMenu = (db: Db, place: Place = "hotel") =>
  db
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.active, true), eq(menuItems.propertyId, place)))
    .orderBy(desc(menuItems.kind), asc(menuItems.id));

/** Saves an uploaded photo. Its address changes with it, so that browsers can keep it. */
export async function saveMenuPhoto(db: Db, id: number, jpeg: Buffer, now = new Date()) {
  await db.batch([
    db
      .insert(menuPhotos)
      .values({ menuItemId: id, jpeg })
      .onConflictDoUpdate({ target: menuPhotos.menuItemId, set: { jpeg } }),
    db
      .update(menuItems)
      .set({ photo: `/staff/orders/photo/${id}?v=${now.getTime()}` })
      .where(eq(menuItems.id, id)),
  ]);
}

export const removeMenuPhoto = (db: Db, id: number) =>
  db.batch([
    db.delete(menuPhotos).where(eq(menuPhotos.menuItemId, id)),
    db.update(menuItems).set({ photo: "" }).where(eq(menuItems.id, id)),
  ]);

export async function readMenuPhoto(db: Db, id: number): Promise<Buffer | null> {
  const [row] = await db.select().from(menuPhotos).where(eq(menuPhotos.menuItemId, id));
  return row?.jpeg ?? null;
}

type NewOrder = Omit<typeof orders.$inferInsert, "at">;
export type NewLine = Pick<OrderItem, "name" | "kind" | "cents" | "count"> & {
  lkr?: number;
  /** What the guest wants different about it. */
  note?: string;
  /** Its number on the menu, to take what its recipe says out of the stock. */
  item?: number;
  /** The names of what they chose about it, for the same. */
  options?: string[];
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
  const [payer] = await db
    .select({ type: bookings.roomTypeId })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  const stock = payer?.type === VILLA ? "villa" : "hotel";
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
          value ->> 'count', 'new', coalesce(value ->> 'lkr', 0),
          coalesce(value ->> 'note', '') from json_each(${items}) where ${isMine}`,
      )
      .onConflictDoNothing(),
    db
      .insert(charges)
      .select(
        sql`select null, ${bookingId}, ${bill}, ${businessDay(todayInSriLanka(now))}, ${now.getTime()},
          ${who}, kind, name || case when count > 1 then ' × ' || count else '' end,
          cents * count, null, order_id || ':' || line, nullif(lkr * count, 0), null, null
          from ${orderItems} where ${orderItems.orderId} = ${id} and ${isMine}`,
      )
      .onConflictDoNothing(),
    addUp(db, bookingId),
    ...takeForOrder(db, stock, id, items, who, isMine, now),
  ]);
  const [sent] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.bookingId, bookingId)));
  return !!sent;
}

/** Moves lines on: from new to ready, and from there to served. Skipping a step is fine. */
export async function moveOrder(
  db: Db,
  orderId: string,
  lines: number[],
  status: "new" | "ready" | "served",
  who: string,
  now = new Date(),
): Promise<boolean> {
  const mine = and(
    eq(orderItems.orderId, orderId),
    inArray(orderItems.line, lines),
    inArray(orderItems.status, ["new", "ready", "served"]),
  )!;
  const [, moved] = await db.batch([
    addStep(db, status, who, mine, now),
    db.update(orderItems).set({ status }).where(mine).returning({ line: orderItems.line }),
  ]);
  return moved.length > 0;
}

/**
 * Cancels one line and takes it off the bill. Its ingredients go back in the stock, or count as
 * waste if it was made already. False if an invoice has locked the bill.
 */
export async function cancelLine(
  db: Db,
  orderId: string,
  line: number,
  who: string,
  now = new Date(),
): Promise<boolean> {
  const [charge] = await db
    .select()
    .from(charges)
    .where(eq(charges.orderLine, `${orderId}:${line}`));
  if (!charge) return false;
  await takeOff(db, charge, who, now);
  // It may also have been taken off the bill before, on the booking’s page.
  const isOff = sql`exists (select 1 from ${charges} where ${charges.takesOffId} = ${charge.id})`;
  const mine = and(eq(orderItems.orderId, orderId), eq(orderItems.line, line), isOff)!;
  const results = await db.batch([
    ...bringBack(db, orderId, line, who, isOff, now),
    addStep(db, "cancelled", who, mine, now),
    db
      .update(orderItems)
      .set({ status: "cancelled" })
      .where(mine)
      .returning({ line: orderItems.line }),
  ]);
  return results[4].length > 0;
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
          // What was once written down for the villa without a bill. Nobody waits for it.
          ne(orders.bookingId, VILLA),
          isOpen ? waiting : and(gte(orders.at, dayAgo), sql`not ${waiting}`),
        ),
      );
  const [open, done] = await Promise.all([
    list(true).orderBy(asc(orders.at)).limit(60),
    list(false).orderBy(desc(orders.at)).limit(20),
  ]);
  const ids = [...open, ...done].map(({ order }) => order.id);
  const [items, steps] =
    ids.length === 0
      ? [[], new Map<string, Step[]>()]
      : await Promise.all([
          db
            .select()
            .from(orderItems)
            .where(inArray(orderItems.orderId, ids))
            .orderBy(asc(orderItems.line)),
          readStepsOf(db, ids),
        ]);
  const lines = items.map(
    (l): OrderLine => ({ ...l, steps: steps.get(`${l.orderId}:${l.line}`) ?? [] }),
  );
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
