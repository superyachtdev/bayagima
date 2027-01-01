import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";

export const dynamic = "force-dynamic";

/** What the website needs to know that is not in its pages: languages, and tags for ads. */
export async function GET() {
  const { languages, googleTag, adsLabel, metaPixel } = await readSettings(getDb());
  return Response.json(
    { languages, googleTag, adsLabel, metaPixel },
    // Browsers ask again after ten minutes, not on every page.
    { headers: { "Cache-Control": "public, max-age=600" } },
  );
}
