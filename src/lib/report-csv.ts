import type { dayCloses } from "@/db/schema";
import { incomeOf, type Report } from "./day-close";
import type { IncomeRow } from "./income";

const KINDS = ["food", "drinks", "tours", "transport", "laundry", "other", "discount"] as const;
const METHODS = ["stripe", "cash", "card machine", "bank transfer", "booking site"] as const;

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

/** Income by category, a row for each day and the total at the end. */
export function incomeAsCsv(rows: IncomeRow[], currency: string): string {
  const columns: [string, (r: IncomeRow) => number][] = [
    ["Hotel rooms", (r) => r.roomCents],
    ["Food and beverages", (r) => (r.extras.food ?? 0) + (r.extras.drinks ?? 0)],
    ["Tours", (r) => r.extras.tours ?? 0],
    ["Transfers", (r) => r.extras.transport ?? 0],
    ["Laundry", (r) => r.extras.laundry ?? 0],
    ["Other", (r) => r.extras.other ?? 0],
    ["Discounts on bills", (r) => r.extras.discount ?? 0],
    ["Hotel total", incomeOf],
    ["Villa", (r) => r.villaCents],
    ["Hotel and villa total", (r) => incomeOf(r) + r.villaCents],
    ["VAT inside the hotel total", (r) => r.taxes.vat],
    ["Other taxes inside the hotel total", (r) => r.taxes.otherTax],
    ["Service charge inside the hotel total", (r) => r.taxes.service],
  ];
  const head = ["First day", "Last day", "Currency", ...columns.map(([name]) => name)];
  const sum = (of: (r: IncomeRow) => number) => rows.reduce((cents, r) => cents + of(r), 0) / 100;
  return asCsv([
    head,
    ...rows.map((r) => [r.start, r.end, currency, ...columns.map(([, of]) => of(r) / 100)]),
    ["Total", "", currency, ...columns.map(([, of]) => sum(of))],
  ]);
}
