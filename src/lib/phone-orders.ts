import "server-only";
import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { phoneOrders } from "@/db/schema";
import type { Wanted } from "./dish";

/** What guests at a table send from their phone. Staff look at it before anything is made. */
export type PhoneOrder = typeof phoneOrders.$inferSelect;

/** Anyone with the link can send one, so there is a limit to how many can wait. */
const PER_TABLE = 3;
const IN_ALL = 40;

/** False if too many wait already. Sending the same one twice changes nothing. */
export async function sendFromPhone(
  db: Db,
  order: { id: string; table: string; lines: Wanted[]; note: string },
  now = new Date(),
): Promise<boolean> {
  const { id, table, lines, note } = order;
  const waiting = sql`(select count(*) from ${phoneOrders} where done_at is null)`;
  const here = sql`(select count(*) from ${phoneOrders} where done_at is null and "table" = ${table})`;
  await db
    .insert(phoneOrders)
    .select(
      sql`select ${id}, ${table}, ${JSON.stringify(lines)}, ${note}, ${now.getTime()}, null, null
        where ${waiting} < ${IN_ALL} and ${here} < ${PER_TABLE}`,
    )
    .onConflictDoNothing();
  const [sent] = await db
    .select({ id: phoneOrders.id })
    .from(phoneOrders)
    .where(eq(phoneOrders.id, id));
  return !!sent;
}

export const readFromPhones = (db: Db) =>
  db.select().from(phoneOrders).where(isNull(phoneOrders.doneAt)).orderBy(asc(phoneOrders.at));

/** What became of it, for the guest who waits: null while nobody has looked at it. */
export async function finishPhoneOrder(db: Db, id: string, who: string, now = new Date()) {
  const [done] = await db
    .update(phoneOrders)
    .set({ doneAt: now, doneBy: who })
    .where(and(eq(phoneOrders.id, id), isNull(phoneOrders.doneAt)))
    .returning();
  return done ?? null;
}

/** For the clock. The orders themselves are on the bills. */
export const dropOldPhoneOrders = (db: Db, now = new Date()) =>
  db.delete(phoneOrders).where(lt(phoneOrders.at, new Date(now.getTime() - 7 * 24 * 3600_000)));
