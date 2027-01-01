import type { MetadataRoute } from "next";
import { mainAddress } from "@/lib/address.mjs";

// Read when asked for, so that a new SITE_URL works without a new build.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const url = mainAddress(process.env.SITE_URL);
  return url
    ? { rules: { userAgent: "*", allow: "/", disallow: ["/staff", "/print", "/menu", "/reserve/booking", "/news", "/messages", "/chat", "/visitors"] }, sitemap: new URL("/sitemap.xml", url).href }
    : { rules: { userAgent: "*", disallow: "/", allow: "/calendar/" } };
}
