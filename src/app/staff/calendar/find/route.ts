import { z } from "zod";
import { requireStaff } from "../../session";
import { lookOf } from "@/components/staff/state";
import type { Found } from "@/components/staff/board-find";
import { getDb } from "@/db";
import { leavesOn, todayInSriLanka } from "@/lib/dates";
import { findOnCalendar } from "@/lib/front-desk";

/** Bookings for the search on the calendar, while someone types. */
export async function GET(request: Request) {
  await requireStaff("bookings");
  const query = new URL(request.url).searchParams.get("q");
  const search = z.string().trim().min(2).max(120).safeParse(query);
  const rows = search.success ? await findOnCalendar(getDb(), search.data, todayInSriLanka()) : [];
  const found = rows.map(
    ({ booking: b, room }): Found => ({
      id: b.id,
      name: b.name || "Unfinished booking",
      reference: b.reference,
      room,
      arrive: b.startsOn,
      leave: leavesOn(b),
      look: lookOf(b),
    }),
  );
  return Response.json(found, { headers: { "Cache-Control": "no-store" } });
}
