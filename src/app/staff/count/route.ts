import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "../session";
import { getDb } from "@/db";
import { countStep, isRobot, Seen } from "@/lib/checkout";
import { withinLimit } from "@/lib/limits";
import { isFirst } from "@/lib/place";

/**
 * The website says here that a visit got one step further (`src/components/count-visit.tsx`). It needs
 * no login. The browsers of staff send their cookie along, and are not counted.
 */
export async function POST(request: Request) {
  // A form on another website can't send this type.
  const isJson = request.headers.get("content-type")?.startsWith("application/json");
  const seen = isJson ? Seen.safeParse(await request.json().catch(() => null)) : null;
  if (!seen?.success) return new Response(null, { status: 400 });
  const isOurs = (await cookies()).has(SESSION_COOKIE) || !isFirst();
  if (
    !isOurs &&
    !isRobot(request.headers.get("user-agent")) &&
    (await withinLimit(getCloudflareContext().env.VISIT_LIMIT))
  ) {
    await countStep(getDb(), seen.data);
  }
  return new Response(null, { status: 204 });
}
