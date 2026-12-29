import { getDb } from "@/db";
import { readAirbnbOnTimer } from "@/lib/availability";
import { isFromTimer, runClock } from "@/lib/clock";

/** Called by Cloudflare's timer, see `worker.mjs`. */
export async function POST(request: Request) {
  if (!isFromTimer(request)) return new Response("Not found", { status: 404 });
  if (new URL(request.url).searchParams.get("do") === "airbnb") {
    await readAirbnbOnTimer(getDb(), process.env.AIRBNB_ICAL_URL);
  } else {
    await runClock(getDb(), null);
  }
  return new Response("Done");
}
