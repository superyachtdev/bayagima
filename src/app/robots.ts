import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const url = process.env.SITE_URL;
  return url
    ? { rules: { userAgent: "*", allow: "/", disallow: ["/staff", "/reserve/booking", "/news"] }, sitemap: new URL("/sitemap.xml", url).href }
    : { rules: { userAgent: "*", disallow: "/", allow: "/calendar/" } };
}
