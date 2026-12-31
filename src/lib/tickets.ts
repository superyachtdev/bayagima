import "server-only";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, guests, orderItems, orders, printedTickets } from "@/db/schema";
import { formatTime } from "./dates";

/**
 * Tickets for a printer in the kitchen or at the bar. The printer asks our site for the next one,
 * the way Star's CloudPRNT works, so nothing has to be installed.
 */
type Kind = "food" | "drinks";
const WIDTH = 42;
/** After an outage nobody wants the orders of the whole day. */
const PATIENCE = 2 * 3600_000;

const wrap = (text: string, indent = "") => {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const line = lines.at(-1)!;
    const next = line ? `${line} ${word}` : word;
    if (indent.length + next.length > WIDTH && line) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines.map((line, n) => (n > 0 ? "    " : indent) + line);
};

/** The oldest order that has something to make and no ticket yet. */
export async function nextTicket(db: Db, kind: Kind, now = new Date()) {
  const [next] = await db
    .select({ order: orders, name: bookings.name, allergies: guests.allergies })
    .from(orders)
    .innerJoin(bookings, eq(bookings.id, orders.bookingId))
    .leftJoin(guests, eq(guests.id, bookings.guestId))
    .where(
      and(
        gte(orders.at, new Date(now.getTime() - PATIENCE)),
        sql`exists (select 1 from ${orderItems} where ${orderItems.orderId} = ${orders.id}
          and ${orderItems.kind} = ${kind} and ${orderItems.status} = 'new')`,
        sql`not exists (select 1 from ${printedTickets}
          where ${printedTickets.orderId} = ${orders.id} and ${printedTickets.kind} = ${kind})`,
      ),
    )
    .orderBy(asc(orders.at))
    .limit(1);
  if (!next) return null;
  const { order: o, name, allergies } = next;
  const lines = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orderId, o.id), eq(orderItems.kind, kind), eq(orderItems.status, "new")))
    .orderBy(asc(orderItems.line));
  const text = [
    ...wrap((o.place || o.room).toUpperCase()),
    ...wrap(`${o.room}, ${name}`),
    `${formatTime(o.at)}, ${o.who}`,
    "-".repeat(WIDTH),
    ...(allergies ? [...wrap(`ALLERGIES: ${allergies}`), "-".repeat(WIDTH)] : []),
    ...lines.flatMap((l) => [
      ...wrap(`${l.count} x ${l.name}`),
      ...(l.note ? wrap(`! ${l.note}`, "    ") : []),
    ]),
    ...(o.note ? ["-".repeat(WIDTH), ...wrap(o.note)] : []),
    "",
  ].join("\n");
  return { id: o.id, text };
}

export const markPrinted = (db: Db, orderId: string, kind: Kind, now = new Date()) =>
  db
    .insert(printedTickets)
    .select(sql`select ${orderId}, ${kind}, ${now.getTime()} where exists
      (select 1 from ${orders} where ${orders.id} = ${orderId})`)
    .onConflictDoNothing();
