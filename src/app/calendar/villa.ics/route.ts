import { getDb } from "@/db";
import { readOwnBlocks } from "@/lib/availability";
import { writeCalendar } from "@/lib/ical";

export const dynamic = "force-dynamic";

/** The calendar link we give Airbnb. */
export async function GET() {
  try {
    const calendar = writeCalendar(await readOwnBlocks(getDb()));
    return new Response(calendar, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="villa.ics"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    // An empty calendar would tell Airbnb to free our nights, so send an error instead.
    console.error("Villa calendar link failed:", error);
    return new Response("The calendar is not available right now.", { status: 503 });
  }
}
