import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireStaff } from "../../../session";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { journalAsCsv, readJournal } from "@/lib/journal";

/** The journal between two days, for a bookkeeping program. */
export async function GET(request: NextRequest) {
  await requireStaff("reports");
  const input = z
    .object({
      from: z.iso.date(),
      to: z.iso.date(),
      for: z.enum(["xero", "quickbooks", "plain"]),
    })
    .refine((i) => i.from <= i.to && Number(new Date(i.to)) - Number(new Date(i.from)) < 370 * 86_400_000)
    .safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!input.success) return new Response("Please choose two days, at most a year apart.", { status: 400 });
  const { from, to, for: format } = input.data;
  const db = getDb();
  const settings = await readSettings(db);
  const entries = await readJournal(db, { start: from, end: to }, settings, todayInSriLanka());
  return new Response(journalAsCsv(entries, settings.accounts, format), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bayagima-journal-${from}-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
