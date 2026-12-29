import "server-only";
import { headers } from "next/headers";
import { mainAddress } from "./address.mjs";

/** The address this site is open at, for links that leave it. */
export async function siteUrl(): Promise<string> {
  const main = mainAddress(process.env.SITE_URL);
  if (main) return main;
  const sent = await headers();
  return `${sent.get("x-forwarded-proto") ?? "https"}://${sent.get("host")}`;
}
