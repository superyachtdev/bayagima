import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { outsideState } from "@/db/schema";

/** How far we are with another company, kept as text under a key. */
export async function readState(db: Db, key: string) {
  const [row] = await db.select().from(outsideState).where(eq(outsideState.key, key));
  return row ?? null;
}

export const writeState = (db: Db, key: string, value: string, at = new Date()) =>
  db
    .insert(outsideState)
    .values({ key, value, at })
    .onConflictDoUpdate({ target: outsideState.key, set: { value, at } });
