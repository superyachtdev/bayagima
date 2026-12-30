import "server-only";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { orderItems, orders, orderSteps } from "@/db/schema";

/** When each line of an order became ready, was served or was cancelled, and who did it. */

type Status = (typeof orderItems.$inferSelect)["status"];
/** `at` is empty for what happened before we kept the time. */
export type Step = { status: Status; at: Date | null; who: string };

/**
 * Writes down when these lines get another status, and who did it. It goes before the change, in
 * the same batch, so a second tap on the same button adds nothing.
 */
export const addStep = (db: Db, status: Status, who: string, lines: SQL, now: Date) =>
  db.insert(orderSteps).select(
    sql`select null, ${orderItems.orderId}, ${orderItems.line}, ${status}, ${now.getTime()}, ${who}
      from ${orderItems} where ${lines} and ${orderItems.status} <> ${status}`,
  );

/** What happened to each line of these orders, by "order:line". */
async function readSteps(db: Db, which: SQL): Promise<Map<string, Step[]>> {
  const rows = await db
    .select({ item: orderItems, step: orderSteps })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(
      orderSteps,
      and(eq(orderSteps.orderId, orderItems.orderId), eq(orderSteps.line, orderItems.line)),
    )
    .where(which)
    .orderBy(asc(orderSteps.id));
  const all = new Map<string, Step[]>();
  const now = new Map<string, Status>();
  for (const { item, step } of rows) {
    const ref = `${item.orderId}:${item.line}`;
    now.set(ref, item.status);
    all.set(ref, [...(all.get(ref) ?? []), ...(step ? [step] : [])]);
  }
  // An older order says what it is, without a time.
  for (const [ref, steps] of all) {
    const status = now.get(ref)!;
    if ((steps.at(-1)?.status ?? "new") !== status) steps.push({ status, at: null, who: "" });
  }
  return all;
}

export const readStepsOf = (db: Db, orderIds: string[]) =>
  readSteps(db, sql`${orders.id} in (select value from json_each(${JSON.stringify(orderIds)}))`);
export const readStepsOn = (db: Db, bookingId: string) =>
  readSteps(db, eq(orders.bookingId, bookingId));
