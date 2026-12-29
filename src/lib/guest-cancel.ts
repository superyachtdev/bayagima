import "server-only";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { cancelBooking, readBooking, type Booking } from "./bookings";
import { lastDayToCancel } from "./cancel-days";
import { todayInSriLanka } from "./dates";

/**
 * What Stripe kept of a payment, in the currency the guest paid in. Stripe takes its fee in the
 * currency of our bank account, so the fee is turned back at the rate of that same payment. Null
 * while Stripe has not worked it out yet.
 */
export async function readCardFee(stripe: Stripe, stripePayment: string) {
  const payment = await stripe.paymentIntents.retrieve(stripePayment, {
    expand: ["latest_charge.balance_transaction"],
  });
  const charge = payment.latest_charge as Stripe.Charge | null;
  const kept = charge?.balance_transaction as Stripe.BalanceTransaction | null | undefined;
  if (!charge || !kept || kept.amount <= 0) return null;
  // Rounded up, so that we never pay a part of it ourselves.
  const feeCents = Math.ceil((charge.amount_captured * kept.fee) / kept.amount);
  return { paidCents: charge.amount_captured, feeCents };
}

/**
 * Whether the guest's page has a cancel button. `late` shows it greyed out. `no` is for bookings
 * under other terms, and for those that only staff can work out, such as a stay with a bar bill.
 */
export function canCancel(b: Booking, now = new Date()): "yes" | "late" | "no" {
  const last = lastDayToCancel(b);
  if (!last || b.status !== "confirmed" || b.arrivedAt) return "no";
  if (!b.stripePayment || b.extrasCents !== 0 || b.paidCents !== b.totalCents) return "no";
  return todayInSriLanka(now) <= last ? "yes" : "late";
}

/** What the guest gets back, or null if that is not known now. */
export async function readRefund(stripe: Stripe, b: Booking) {
  const fee = b.stripePayment ? await readCardFee(stripe, b.stripePayment) : null;
  // Paid in some other way as well, so staff must look at it.
  if (!fee || fee.paidCents !== b.paidCents) return null;
  return { feeCents: fee.feeCents, refundCents: Math.max(b.paidCents - fee.feeCents, 0) };
}

/**
 * The guest cancels. `agreedCents` is the refund they were shown, so they never get another amount
 * than the one they said yes to.
 */
export async function guestCancels(
  { db, stripe }: { db: Db; stripe: Stripe },
  id: string,
  agreedCents: number,
  now = new Date(),
): Promise<"done" | "no" | "changed"> {
  const booking = await readBooking(db, id);
  if (booking?.status === "cancelled") return "done";
  if (!booking || canCancel(booking, now) !== "yes") return "no";
  const refund = await readRefund(stripe, booking);
  if (refund?.refundCents !== agreedCents) return "changed";
  const by = { who: "The guest, online", method: "bank transfer" as const, byGuest: true };
  if (await cancelBooking({ db, stripe }, id, agreedCents, by, now)) return "done";
  // A second press can come second here too.
  return (await readBooking(db, id))?.status === "cancelled" ? "done" : "no";
}
