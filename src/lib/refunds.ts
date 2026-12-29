import "server-only";
import { inArray } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { bookings } from "@/db/schema";
import type { Booking } from "./bookings";

/**
 * `waiting` means that Stripe holds the refund, usually because our balance there is too low. It
 * goes out once the balance covers it, and fails after 45 days. A failed refund never reaches the
 * guest, so we have to pay them in another way.
 */
export type RefundState = "sent" | "waiting" | "failed";

function stateOf(refunds: Stripe.Refund[], refundedCents: number): RefundState {
  const sum = (...states: string[]) =>
    refunds.filter((r) => states.includes(r.status ?? "")).reduce((all, r) => all + r.amount, 0);
  const waiting = sum("pending", "requires_action");
  // Someone may have refunded again in Stripe after the first one failed.
  if (sum("failed", "canceled") > 0 && sum("succeeded") + waiting < refundedCents) return "failed";
  return waiting > 0 ? "waiting" : "sent";
}

/** How the card refund of a cancelled booking is doing, or null if nothing went to a card. */
export async function readRefundState(stripe: Stripe, b: Booking): Promise<RefundState | null> {
  if (!b.stripePayment || b.refundedCents === 0) return null;
  const { data } = await stripe.refunds.list({ payment_intent: b.stripePayment, limit: 100 });
  return data.length > 0 ? stateOf(data, b.refundedCents) : null;
}

/** Long enough for a refund that waits 45 days, fails, and takes a bank a month to send back. */
const LOOK_BACK = 120 * 24 * 60 * 60;

/** Cancelled bookings whose refund has not gone out, for staff to act on. */
export async function readStuckRefunds(stripe: Stripe, db: Db, now = new Date()) {
  const since = Math.floor(now.getTime() / 1000) - LOOK_BACK;
  const { data } = await stripe.refunds.list({ created: { gte: since }, limit: 100 });
  const idOf = (r: Stripe.Refund) =>
    typeof r.payment_intent === "string" ? r.payment_intent : (r.payment_intent?.id ?? "");
  const stuck = [...new Set(data.filter((r) => r.status !== "succeeded").map(idOf))].filter(Boolean);
  if (stuck.length === 0) return [];
  // D1 takes at most 100 values, and Stripe sent at most 100 refunds.
  const found = await db.select().from(bookings).where(inArray(bookings.stripePayment, stuck));
  return found.flatMap((b) => {
    if (b.status !== "cancelled") return [];
    const state = stateOf(data.filter((r) => idOf(r) === b.stripePayment), b.refundedCents);
    return state === "sent" ? [] : [{ booking: b, state }];
  });
}
