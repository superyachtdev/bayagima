import { requireStaff } from "../../../session";
import { getDb } from "@/db";
import { exportGuest } from "@/lib/guests";
import { log } from "@/lib/staff";

/** Everything we keep about one guest, for when they ask. */
export async function GET(_: Request, { params }: RouteContext<"/staff/guests/[id]/download">) {
  const who = await requireStaff("guest-delete");
  const db = getDb();
  const everything = await exportGuest(db, (await params).id);
  if (!everything) return new Response("That guest no longer exists.", { status: 404 });
  await log(db, who, "Downloaded everything about a guest");
  return new Response(JSON.stringify(everything, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bayagima-guest.json"',
      "Cache-Control": "no-store",
    },
  });
}
