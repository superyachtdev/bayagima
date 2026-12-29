import type { NextRequest } from "next/server";
import { Period } from "../../forms";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { readRegister } from "@/lib/front-desk";
import { asCsv } from "@/lib/report-csv";
import { log } from "@/lib/staff";
import { leavesOn } from "@/lib/dates";

/** The guest register for a spreadsheet, one row for each person. */
export async function GET(request: NextRequest) {
  const who = await requireStaff("register");
  const query = Object.fromEntries(request.nextUrl.searchParams);
  const period = Period.safeParse(query);
  if (!period.success) return new Response("Which days?", { status: 400 });
  const db = getDb();
  const rows = await readRegister(db, period.data);
  await log(db, who, `Downloaded the guest register, ${query.first} to ${query.last}`);
  const csv = asCsv([
    ["Name", "Nationality", "Passport", "Born on", "Address", "Arrived", "Left", "Booking"],
    ...rows.map(({ person: p, booking: b }) => [
      p.name,
      p.nationality,
      p.passport,
      p.bornOn,
      p.address,
      b.startsOn,
      b.leftAt ? leavesOn(b) : "",
      b.reference,
    ]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bayagima-guests-${query.first}-${query.last}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
