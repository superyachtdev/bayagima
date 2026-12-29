import { requireStaff } from "../session";
import { getDb } from "@/db";
import { deskListPage, readDeskList } from "@/lib/desk-list";
import { readSettings } from "@/lib/hotel-settings";

/** The desk list, complete in one file. Browsers of the desk keep a copy, see `SaveDeskList`. */
export async function GET() {
  await requireStaff("bookings");
  const db = getDb();
  const [list, settings] = await Promise.all([readDeskList(db), readSettings(db)]);
  return new Response(deskListPage(list, settings), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Desk-List": list.now.toISOString(),
    },
  });
}
