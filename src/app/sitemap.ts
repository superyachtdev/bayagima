import type { MetadataRoute } from "next";
import { mainAddress } from "@/lib/address.mjs";

// Read when asked for, so that a new SITE_URL works without a new build.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const url = mainAddress(process.env.SITE_URL);
  if (!url) return [];
  return ["/", "/villa", "/hotel", "/reserve", "/privacy", "/terms"].map((path) => ({ url: new URL(path, url).href }));
}
