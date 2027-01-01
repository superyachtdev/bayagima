import "server-only";
import { headers } from "next/headers";

type Limit = { limit(options: { key: string }): Promise<{ success: boolean }> };

declare global {
  interface CloudflareEnv {
    /** They are set in wrangler.jsonc. */
    SIGN_IN_LIMIT?: Limit;
    BOOKING_LIMIT?: Limit;
    CODE_LIMIT?: Limit;
    VISIT_LIMIT?: Limit;
  }
}

/** False when this visitor has tried too often in the last minute. */
export async function withinLimit(limit: Limit | undefined): Promise<boolean> {
  if (!limit) return true;
  const visitor = (await headers()).get("cf-connecting-ip") ?? "unknown";
  return (await limit.limit({ key: visitor })).success;
}
