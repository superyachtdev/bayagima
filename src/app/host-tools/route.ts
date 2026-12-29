import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarFeeds } from "@/db/schema";
import { HOST_FEED, isFromHostTools, readHostReservations, readHostSettings } from "@/lib/host-tools";

/** Host Tools reports new and changed Airbnb bookings here. It tries again when the answer is an error. */
export async function POST(request: Request) {
  const db = getDb();
  const body = await request.text();
  const { on, secret } = await readHostSettings(db);
  if (!(await isFromHostTools(secret, body, request.headers.get("x-hosttools-signature")))) {
    return new Response("Not from Host Tools", { status: 400 });
  }
  const { type } = JSON.parse(body) as { type?: string };
  if (on && type === "reservation") {
    // Whatever the news is, we read the bookings ourselves. The message holds guest details we don't keep.
    await readHostReservations(db, new Date(), 0);
    const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, HOST_FEED));
    if (feed?.lastError) return new Response("Try again later", { status: 503 });
  }
  return new Response("Thank you");
}
