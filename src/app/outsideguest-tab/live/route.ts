import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db";
import { acceptAsGuest, readView, SCREEN_COOKIE } from "@/lib/customer-screen";

/**
 * What the customer iPad asks for every few seconds. It is an address of its own and not a server
 * action, because the iPad stays open for weeks and actions change with each new version.
 */
async function answer() {
  const key = (await cookies()).get(SCREEN_COOKIE)?.value;
  const view = await readView(getDb(), key);
  return Response.json(
    { view, version: process.env.PAGE_VERSION },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = answer;

export async function POST(request: Request) {
  const input = z.object({ seen: z.number().int() }).safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response("Bad request", { status: 400 });
  const key = (await cookies()).get(SCREEN_COOKIE)?.value;
  // If the bill has just changed, the answer is the new bill, not accepted.
  await acceptAsGuest(getDb(), key, input.data.seen);
  return answer();
}
