import type { dayCloses } from "@/db/schema";
import { incomeOf, type Report } from "./day-close";

const KINDS = ["food", "drinks", "transport", "laundry", "other", "discount"] as const;
const METHODS = ["stripe", "cash", "card machine", "bank transfer"] as const;

function cell(value: string | number): string {
  if (typeof value === "number") return String(value);
  // A spreadsheet would run text that starts like a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export const asCsv = (rows: (string | number)[][]): string =>
  rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";

/** Amounts are in the hotel's currency, not in cents. */
export function reportsAsCsv(closes: (typeof dayCloses.$inferSelect)[]): string {
  const whole = (cents: number) => cents / 100;
  const head = [
    "First day",
    "Last day",
    "Nights sold",
    "Nights available",
    "Rooms",
    ...KINDS,
    "Income",
    "VAT included",
    "Other taxes included",
    "Service charge included",
    ...METHODS.flatMap((m) => [`${m} in`, `${m} back`]),
    "Cash counted",
    "Did not add up",
    "Note",
  ];
  const rows = closes.map(({ report, note }) => {
    const r = report as Report;
    return [
      r.start,
      r.end,
      r.nights.sold,
      r.nights.available,
      whole(r.roomCents),
      ...KINDS.map((kind) => whole(r.extras[kind] ?? 0)),
      whole(incomeOf(r)),
      whole(r.taxes.vat),
      whole(r.taxes.otherTax),
      whole(r.taxes.service),
      ...METHODS.flatMap((m) => [whole(r.payments[m]?.in ?? 0), whole(r.payments[m]?.back ?? 0)]),
      r.countedCents === null ? "" : whole(r.countedCents),
      r.problems.join("; "),
      note,
    ];
  });
  return asCsv([head, ...rows]);
}
