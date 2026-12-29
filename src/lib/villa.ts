import "server-only";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, calendarBlocks } from "@/db/schema";
import { OWN_FEED, VILLA } from "./availability";
import type { Day } from "./dates";

/** Nights the villa is taken from today on, and by whom: our website, Airbnb or ourselves. */
export async function readVillaNights(db: Db, today: Day) {
  const [blocks, booked] = await Promise.all([
    db.select().from(calendarBlocks).where(gt(calendarBlocks.endsOn, today)),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.roomTypeId, VILLA),
          eq(bookings.status, "confirmed"),
          gt(bookings.endsOn, today),
        ),
      ),
  ]);
  return [
    ...blocks.map(({ id, startsOn, endsOn, feedId, reserved }) => ({
      key: `block-${id}`,
      startsOn,
      endsOn,
      kind: feedId === OWN_FEED ? ("ours" as const) : ("airbnb" as const),
      reserved,
      /** Only what we blocked ourselves can be opened here. */
      blockId: feedId === OWN_FEED ? id : null,
      booking: null,
    })),
    ...booked.map((booking) => ({
      key: booking.id,
      startsOn: booking.startsOn,
      endsOn: booking.endsOn,
      kind: "website" as const,
      reserved: true,
      blockId: null,
      booking,
    })),
  ].sort((a, b) => (a.startsOn < b.startsOn ? -1 : 1));
}
