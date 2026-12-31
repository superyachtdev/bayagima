import type { NextRequest } from "next/server";
import { requireStaff } from "../../../session";
import { getDb } from "@/db";
import { COLUMNS, MONEY, OwnReport, ROWS, runReport } from "@/lib/own-reports";
import { asCsv } from "@/lib/report-csv";

export async function GET(request: NextRequest) {
  await requireStaff("reports");
  const input = OwnReport.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!input.success) return new Response("Please go back and check the report.", { status: 400 });
  const { rows, total } = await runReport(getDb(), input.data);
  const { by, show, from, to } = input.data;
  const csv = asCsv([
    [ROWS[by], ...show.map((c) => (c === "full" ? `${COLUMNS[c]}, percent` : COLUMNS[c]))],
    ...[...rows, total].map((r) => [
      r.name,
      ...show.map((c) => (MONEY.has(c) ? r.values[c] / 100 : r.values[c])),
    ]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bayagima-${by}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
