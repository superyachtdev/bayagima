import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { nightsBetween, todayInSriLanka } from "@/lib/dates";
import { readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readIncome } from "@/lib/income";
import { incomeAsCsv } from "@/lib/report-csv";

const LONGEST = 366;

/** All income of the hotel and the villa by category, for a spreadsheet. */
export async function GET(request: NextRequest) {
  await requireStaff("reports");
  const query = request.nextUrl.searchParams;
  const input = z
    .object({ from: z.iso.date(), to: z.iso.date() })
    .refine(({ from, to }) => from <= to && nightsBetween(from, to) < LONGEST)
    .safeParse({ from: query.get("from"), to: query.get("to") });
  if (!input.success) {
    return new Response("Please go back and choose a first and a last day, at most a year apart.", {
      status: 400,
    });
  }
  const { from, to } = input.data;
  const db = getDb();
  const [settings, { types }] = await Promise.all([readSettings(db), readHotel(db)]);
  const rows = await readIncome(db, { start: from, end: to }, settings, todayInSriLanka());
  return new Response(incomeAsCsv(rows, (types[0]?.currency ?? "usd").toUpperCase()), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bayagima-income-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
