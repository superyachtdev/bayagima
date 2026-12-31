import "server-only";
import { and, gte, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { payments } from "@/db/schema";
import { formatDay, type Day } from "./dates";
import { incomeOf } from "./day-close";
import type { HotelSettings } from "./hotel-settings";
import { readIncome } from "./income";
import { asCsv } from "./report-csv";
import { taxesInside } from "./taxes";

/**
 * The hotel's days as double entries, for a bookkeeping program. What guests owe grows with what
 * they get, and shrinks with what they pay. The villa has its own column in the income file.
 */

/** Our accounts, with the names we use until the accountant gives us theirs. */
export const ACCOUNTS = {
  guests: "Owed by guests",
  rooms: "Rooms",
  food: "Food",
  drinks: "Drinks",
  tours: "Tours",
  transport: "Transfers",
  laundry: "Laundry",
  other: "Other extras",
  discount: "Discounts",
  service: "Service charge",
  vat: "VAT",
  otherTax: "Other taxes",
  stripe: "Card on the website (Stripe)",
  "card machine": "Card machine",
  cash: "Cash",
  "bank transfer": "Bank",
  "booking site": "Booking sites",
} as const;
export type Account = keyof typeof ACCOUNTS;
export const ACCOUNT_NAMES = Object.keys(ACCOUNTS) as Account[];

/** More than nothing is a debit, less is a credit. The lines of a day add up to nothing. */
export type Entry = { day: Day; about: string; lines: { account: Account; cents: number }[] };

export async function readJournal(
  db: Db,
  range: { start: Day; end: Day },
  settings: HotelSettings,
  today: Day,
): Promise<Entry[]> {
  const [rows, paid] = await Promise.all([
    readIncome(db, range, settings, today),
    db
      .select({ day: payments.day, method: payments.method, cents: sql<number>`sum(${payments.cents})` })
      .from(payments)
      .where(and(gte(payments.day, range.start), lte(payments.day, range.end)))
      .groupBy(payments.day, payments.method)
      .orderBy(payments.day),
  ]);
  const entries: Entry[] = [];
  for (const row of rows) {
    const extras = Object.entries(row.extras) as [Account, number][];
    const net = extras.map(([account, cents]) => ({ account, cents: -taxesInside(cents, settings).net }));
    // Taxes were worked out on the whole day, so the rooms take the odd cent.
    const roomsNet = -row.taxes.net - net.reduce((sum, l) => sum + l.cents, 0);
    const lines = [
      { account: "guests" as const, cents: incomeOf(row) },
      { account: "rooms" as const, cents: roomsNet },
      ...net,
      { account: "service" as const, cents: -row.taxes.service },
      { account: "otherTax" as const, cents: -row.taxes.otherTax },
      { account: "vat" as const, cents: -row.taxes.vat },
    ].filter((l) => l.cents !== 0);
    if (lines.length > 0) entries.push({ day: row.end, about: "Income", lines });
  }
  for (const day of new Set(paid.map((p) => p.day))) {
    const lines = paid
      .filter((p) => p.day === day && p.cents !== 0)
      .map((p) => ({ account: p.method as Account, cents: p.cents }));
    const all = lines.reduce((sum, l) => sum + l.cents, 0);
    if (lines.length > 0) {
      entries.push({ day, about: "Payments", lines: [...lines, { account: "guests", cents: -all }] });
    }
  }
  return entries.sort((a, b) => a.day.localeCompare(b.day));
}

export const FORMATS = { xero: "Xero", quickbooks: "QuickBooks", plain: "Any other" } as const;
export type Format = keyof typeof FORMATS;

/** In the columns that each program asks for when it takes in a journal. */
export function journalAsCsv(entries: Entry[], accounts: Record<string, string>, format: Format): string {
  const code = (account: Account) => accounts[account] || ACCOUNTS[account];
  const whole = (cents: number) => cents / 100;
  const date = (day: Day) => formatDay(day, { day: "2-digit", month: "2-digit", year: "numeric" });
  if (format === "xero") {
    return asCsv([
      ["*Narration", "*Date", "Description", "*AccountCode", "*TaxRate", "*Amount"],
      ...entries.flatMap((e) =>
        // The taxes have lines of their own already.
        e.lines.map((l) => [`${e.about} ${e.day}`, date(e.day), ACCOUNTS[l.account], code(l.account), "Tax Exempt", whole(l.cents)]),
      ),
    ]);
  }
  return asCsv([
    format === "quickbooks"
      ? ["JournalNo", "JournalDate", "AccountName", "Debits", "Credits", "Description"]
      : ["Entry", "Date", "Account", "Debit", "Credit", "About"],
    ...entries.flatMap((e, i) =>
      e.lines.map((l) => [
        `${e.day.replaceAll("-", "")}-${i + 1}`,
        format === "quickbooks" ? date(e.day) : e.day,
        code(l.account),
        l.cents > 0 ? whole(l.cents) : "",
        l.cents < 0 ? whole(-l.cents) : "",
        `${e.about}, ${ACCOUNTS[l.account]}`,
      ]),
    ),
  ]);
}
