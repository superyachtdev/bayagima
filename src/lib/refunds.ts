import "server-only";
import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { bookings, laterPayments, payments } from "@/db/schema";
import { restPayments, type Booking } from "./bookings";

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
export async function readRefundState(
  { db, stripe }: { db: Db; stripe: Stripe },
  b: Booking,
): Promise<RefundState | null> {
  if (!b.stripePayment || b.refundedCents === 0) return null;
  const back = await readBack(db, b);
  const lists = await Promise.all(
    back.ids.map((id) => stripe.refunds.list({ payment_intent: id, limit: 100 })),
  );
  const own = lists.flatMap(({ data }) => data).filter((r) => isFor(r, b));
  return own.length > 0 ? stateOf(own, back.cents) : null;
}

/** One payment can be for several rooms. Refunds that someone made in Stripe itself don't say for which. */
const isFor = (r: Stripe.Refund, b: Booking) => !r.metadata?.booking || r.metadata.booking === b.id;

/** The card payments that a cancelled booking was refunded from, and how much went back to them. */
async function readBack(db: Db, b: Booking) {
  const rows = await db
    .select({ id: payments.stripePayment, cents: sql<number>`-sum(${payments.cents})` })
    .from(payments)
    .where(
      sql`${payments.bookingId} = ${b.id} and ${payments.method} = 'stripe' and ${payments.cents} < 0`,
    )
    .groupBy(payments.stripePayment);
  // The villa's refunds are not written down one by one.
  if (rows.length === 0) {
    const rest = await restPayments(db, b.id);
    return { ids: [b.stripePayment!, ...rest.map((r) => r.stripePayment)], cents: b.refundedCents };
  }
  return {
    ids: rows.flatMap((r) => (r.id ? [r.id] : [])),
    cents: rows.reduce((sum, r) => sum + r.cents, 0),
  };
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
  const ids = sql`(select value from json_each(${JSON.stringify(stuck)}))`;
  const found = await db
    .select()
    .from(bookings)
    .where(
      sql`${bookings.status} = 'cancelled' and (${bookings.stripePayment} in ${ids} or ${bookings.id} in
        (select ${payments.bookingId} from ${payments} where ${payments.stripePayment} in ${ids}) or ${bookings.id} in
        (select ${laterPayments.bookingId} from ${laterPayments} where ${laterPayments.stripePayment} in ${ids}))`,
    );
  const states = await Promise.all(
    found.map(async (booking) => {
      const back = await readBack(db, booking);
      const own = data.filter((r) => back.ids.includes(idOf(r)) && isFor(r, booking));
      return { booking, state: own.length > 0 ? stateOf(own, back.cents) : ("sent" as const) };
    }),
  );
  return states.flatMap(({ booking, state }) => (state === "sent" ? [] : [{ booking, state }]));
}
