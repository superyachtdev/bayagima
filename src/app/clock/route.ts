import { getDb } from "@/db";
import { isFromTimer, runClock } from "@/lib/clock";

/** Called by Cloudflare's timer, see `worker.mjs`. */
export async function POST(request: Request) {
  if (!isFromTimer(request)) return new Response("Not found", { status: 404 });
  await runClock(getDb(), null);
  return new Response("Done");
}
