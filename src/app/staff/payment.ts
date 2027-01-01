import "server-only";
import { z } from "zod";
import { Money } from "./forms";
import type { Bill } from "@/lib/bills";
import { money } from "@/lib/rates";
import { fromRupees, inRupees, rupees, toRupees } from "@/lib/rupees";
import { localMoney } from "@/lib/place";

const Paid = z.object({
  amount: Money.refine((cents) => cents > 0),
  in: z.enum(["usd", "lkr"]).default("usd"),
  way: z.enum(["in", "back"]),
});

/**
 * Reads what `PayBill` sends: an amount in dollars or rupees. Both come back with a minus when the
 * money goes to the guest. All of the bill in one currency is also all of it in the other, so no
 * cent stays open because of the rate.
 */
export function readPaid(
  form: FormData,
  bill: Bill,
  rate: number,
  currency: string,
): { error: string } | { cents: number; lkr?: number; sum: string } {
  const input = Paid.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: "Please check the amount." };
  const { amount, in: unit, way } = input.data;
  const sign = way === "in" ? 1 : -1;
  const lkr = inRupees(bill, rate);
  if (!lkr && unit === "lkr") return { error: `The exchange rate for ${localMoney()} is missing.` };
  const owed = { usd: bill.owedCents * sign, lkr: (lkr?.owed ?? 0) * sign };
  if (amount > owed[unit]) {
    return {
      error: way === "in" ? "That is more than this bill still owes." : "That is more than we owe the guest.",
    };
  }
  const isAll = amount === owed[unit];
  // A part never settles the bill, even when it is only a rupee short.
  const cents = isAll
    ? owed.usd
    : unit === "usd"
      ? amount
      : Math.min(fromRupees(amount, lkr!.rate), owed.usd - 1);
  if (cents <= 0) return { error: "That is too little. Please take all of it." };
  if (!lkr) return { cents: cents * sign, sum: money(cents, currency) };
  const inLkr = isAll ? owed.lkr : unit === "lkr" ? amount : toRupees(amount, lkr.rate);
  return {
    cents: cents * sign,
    lkr: inLkr * sign,
    sum: `${rupees(inLkr)} (${money(cents, currency)})`,
  };
}
