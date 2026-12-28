import "server-only";
import { headers } from "next/headers";

/** The address this site is open at, for links that leave it. */
export async function siteUrl(): Promise<string> {
  if (process.env.SITE_URL) return process.env.SITE_URL;
  const sent = await headers();
  return `${sent.get("x-forwarded-proto") ?? "https"}://${sent.get("host")}`;
}
