import "server-only";
import { and, asc, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { charges } from "@/db/schema";
import { owedOf } from "./bills";
import { todayInSriLanka } from "./dates";
import { guestsInHouse } from "./front-desk";
import { toRupees } from "./rupees";

/**
 * The food and drinks that guests in the house have ordered so far. It is part of their room bill,
 * without the room and other extras. Outside guests have their own page, see `tables.ts`.
 */
export async function readTabs(db: Db, rate: number, now = new Date()) {
  const stays = await guestsInHouse(db, todayInSriLanka(now));
  if (stays.length === 0) return [];
  const all = await db
    .select()
    .from(charges)
    .where(
      and(
        inArray(charges.bookingId, stays.map((s) => s.booking.id)),
        inArray(charges.kind, ["food", "drinks"]),
      ),
    )
    .orderBy(asc(charges.id));
  const takenOff = new Set(all.map((c) => c.takesOffId));
  return stays.map(({ booking, room }) => {
    const own = all.filter((c) => c.bookingId === booking.id);
    const lines = own
      .filter((c) => c.takesOffId === null && !takenOff.has(c.id))
      .map((c) => ({ id: c.id, what: c.what, at: c.at, who: c.who, orderLine: c.orderLine, cents: c.cents, lkr: c.lkr ?? toRupees(c.cents, rate) }));
    return {
      booking,
      room,
      lines,
      charges: own,
      cents: lines.reduce((sum, l) => sum + l.cents, 0),
      lkr: lines.reduce((sum, l) => sum + l.lkr, 0),
      /** What is left to pay on the whole bill, which can be less when they paid some already. */
      owedCents: owedOf(booking),
    };
  });
}

/** Only the ones with something on them that is still to pay. */
export const openTabs = async (db: Db, rate: number, now?: Date) =>
  (await readTabs(db, rate, now)).filter((t) => t.lines.length > 0 && t.owedCents > 0);
