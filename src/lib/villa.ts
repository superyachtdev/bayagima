import "server-only";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, calendarBlocks } from "@/db/schema";
import { AIRBNB_FEED, isEcho, OWN_FEED, VILLA } from "./availability";
import type { Day } from "./dates";
import { HOST_FEED, isHostOn } from "./host-tools";

/** Nights the villa is taken from today on, and by whom: our website, Airbnb or ourselves. */
export async function readVillaNights(db: Db, today: Day) {
  const [all, booked, hostOn] = await Promise.all([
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
    isHostOn(db),
  ]);
  const same = (a: (typeof all)[number], b: (typeof all)[number]) =>
    a.startsOn === b.startsOn && a.endsOn === b.endsOn;
  // Both Airbnb and Host Tools list Airbnb's bookings, and we show each one once.
  const blocks = all.filter(
    (b) =>
      !(hostOn && isEcho(b)) &&
      !(b.feedId === AIRBNB_FEED && all.some((o) => o.feedId === HOST_FEED && same(o, b))),
  );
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
