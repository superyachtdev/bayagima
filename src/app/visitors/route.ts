import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db";
import { mayCountAds } from "@/lib/ad-tags";
import { readSettings } from "@/lib/hotel-settings";

export const dynamic = "force-dynamic";

/**
 * What the website needs to know that is not in its pages: languages, and tags for ads. Visitors
 * from countries where we would have to ask first get no tags, so nothing of them can load.
 */
export async function GET(request: Request) {
  const { languages, googleTag, adsLabel, metaPixel } = await readSettings(getDb());
  // Cloudflare writes this on every visit.
  const country = request.headers.get("cf-ipcountry") ?? getCloudflareContext().cf?.country;
  const tags = mayCountAds(country)
    ? { googleTag, adsLabel, metaPixel }
    : { googleTag: "", adsLabel: "", metaPixel: "" };
  return Response.json(
    { languages, ...tags },
    // Browsers ask again after ten minutes, not on every page. Nothing in between may keep it,
    // because the next visitor can be in another country.
    { headers: { "Cache-Control": "private, max-age=600" } },
  );
}
