import type { NextRequest } from "next/server";
import { Month } from "../../forms";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readMonth } from "@/lib/day-close";
import { reportsAsCsv } from "@/lib/report-csv";
import { readSettings } from "@/lib/hotel-settings";

/** The closed days of a month, one row each, for a spreadsheet. */
export async function GET(request: NextRequest) {
  await requireStaff("reports");
  const month = Month.safeParse(request.nextUrl.searchParams.get("month"));
  if (!month.success) return new Response("Which month?", { status: 400 });
  const db = getDb();
  const { closes } = await readMonth(db, month.data, await readSettings(db), todayInSriLanka());
  return new Response(reportsAsCsv(closes), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bayagima-${month.data}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
