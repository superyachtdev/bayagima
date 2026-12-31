import { getDb } from "@/db";
import { syncSites } from "@/lib/channels";
import { readAirbnbOnTimer } from "@/lib/availability";
import { tellHostToolsOnTimer } from "@/lib/host-tools";
import { updateRate } from "@/lib/exchange-rate";
import { readMailbox } from "@/lib/mailbox";
import { isFromTimer, runClock } from "@/lib/clock";

/** Called by Cloudflare's timer, see `worker.mjs`. */
export async function POST(request: Request) {
  if (!isFromTimer(request)) return new Response("Not found", { status: 404 });
  if (new URL(request.url).searchParams.get("do") === "airbnb") {
    await readAirbnbOnTimer(getDb(), process.env.AIRBNB_ICAL_URL);
    await tellHostToolsOnTimer(getDb());
    await syncSites(getDb());
    await readMailbox(getDb());
  } else {
    await updateRate(getDb());
    await runClock(getDb(), null);
  }
  return new Response("Done");
}
