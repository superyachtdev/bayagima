import type { Bill } from "./bills";
import { place } from "./place";
import { money } from "./rates";

/**
 * Our books are in dollars, and the menu and the card machine are in rupees. The rate is the
 * rupees for one dollar, which comes from the internet every morning (`exchange-rate.ts`). 0 means
 * that we have none yet. Like all money here, rupees are in cents. This file also runs in the browser.
 *
 * Properties in other countries have their own money instead of rupees. It is still called rupees
 * and `lkr` here and in the database.
 */
export const toRupees = (cents: number, rate: number) => Math.round((cents * rate) / 100) * 100;

/** Never nothing, because a bill line needs a price. */
export const fromRupees = (lkr: number, rate: number) => Math.max(Math.round(lkr / rate), 1);

export const rupees = (lkr: number) => money(lkr, place().currency);

/** "US$45 (LKR 13,500)", or only the dollars without a rate. */
export const both = (cents: number, currency: string, rate: number) =>
  rate > 0 && place().currency.toLowerCase() !== currency.toLowerCase()
    ? `${money(cents, currency)} (${rupees(toRupees(cents, rate))})`
    : money(cents, currency);

/**
 * A bill in rupees. Food and drinks keep their price from the menu, so nothing is off by a rupee.
 * A settled bill keeps the rate of its last payment. Null without a rate.
 */
export function inRupees(bill: Bill, today: number) {
  const settled = bill.owedCents === 0;
  const rate = (settled && bill.payments.findLast((p) => p.rate)?.rate) || today;
  if (!rate) return null;
  const of = (x: { cents: number; lkr: number | null }) => x.lkr ?? toRupees(x.cents, rate);
  const room = toRupees(bill.roomCents, rate);
  const total = bill.charges.reduce((sum, c) => sum + of(c), room);
  const left = total - bill.payments.reduce((sum, p) => sum + of(p), 0);
  // After a change of the rate the two can point different ways, and then the dollars decide.
  const fits = Math.sign(left) === Math.sign(bill.owedCents);
  const owed = settled ? 0 : fits ? left : toRupees(bill.owedCents, rate);
  return { rate, of, room, total, paid: total - owed, owed };
}
