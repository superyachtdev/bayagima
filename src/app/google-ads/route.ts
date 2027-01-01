import { getDb } from "@/db";
import { isAdsKey, saveAds } from "@/lib/ads";
import { readSettings } from "@/lib/hotel-settings";

/** Far more than four months of a small account. */
const LARGEST = 2_000_000;

/** The script in Google Ads brings its numbers here. What we answer shows in its log there. */
export async function POST(request: Request) {
  const db = getDb();
  const { adsKey } = await readSettings(db);
  if (!isAdsKey(request.headers.get("x-ads-key"), adsKey)) {
    return new Response("The key is not right. Copy the script from the backend again.", { status: 403 });
  }
  const body = await request.text();
  if (body.length > LARGEST) return new Response("That is too much at once.", { status: 413 });
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return new Response("We can’t read that.", { status: 400 });
  }
  return (await saveAds(db, sent))
    ? new Response("Thank you")
    : new Response("We can’t read that. Copy the script from the backend again.", { status: 400 });
}
