import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const url = process.env.SITE_URL;
  if (!url) return [];
  return ["/", "/villa", "/hotel", "/reserve"].map((path) => ({ url: new URL(path, url).href }));
}
