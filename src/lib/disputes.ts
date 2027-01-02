import "server-only";
import { eq, notInArray, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { bookings, disputes, laterPayments, payments } from "@/db/schema";
import { tellPhones } from "./push";

/**
 * Card payments that a guest told their bank to take back. We answer them in Stripe, before a
 * date, with proof. This keeps the news, and `/staff/bookings/[id]/evidence` has the proof.
 */

export type Dispute = typeof disputes.$inferSelect;
const OVER = ["won", "lost", "warning_closed", "prevented"];
/** Stripe's words for what the guest told their bank. */
const REASONS: Record<string, string> = {
  fraudulent: "they say they did not pay it themselves",
  product_not_received: "they say they did not get the stay",
  product_unacceptable: "they say the stay was not as described",
  duplicate: "they say they paid twice",
  credit_not_processed: "they say we owe them a refund",
  subscription_canceled: "they say they had cancelled",
  unrecognized: "they don’t recognise the payment",
};
export const reasonOf = (d: Pick<Dispute, "reason">) => REASONS[d.reason] ?? "their bank gave no clear reason";
export const needsAnswer = (d: Pick<Dispute, "status">) =>
  ["needs_response", "warning_needs_response"].includes(d.status);

/** Saves what Stripe says about one. News can come twice, or in the wrong order. */
export async function saveDispute(db: Db, d: Stripe.Dispute, now = new Date()): Promise<void> {
  const payment = typeof d.payment_intent === "string" ? d.payment_intent : d.payment_intent?.id;
  const [booking] = payment
    ? await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          or(
            eq(bookings.stripePayment, payment),
            sql`exists (select 1 from ${payments} where ${payments.bookingId} = ${bookings.id}
              and ${payments.stripePayment} = ${payment})`,
            sql`${bookings.id} in (select ${laterPayments.bookingId} from ${laterPayments}
              where ${laterPayments.stripePayment} = ${payment})`,
          ),
        )
        .orderBy(bookings.createdAt)
        .limit(1)
    : [];
  const due = d.evidence_details?.due_by;
  const row = { status: d.status, reason: d.reason, cents: d.amount, dueBy: due ? new Date(due * 1000) : null };
  const [before] = await db.select().from(disputes).where(eq(disputes.id, d.id));
  // Once it is over, older news about it no longer counts.
  if (before && OVER.includes(before.status)) return;
  await db
    .insert(disputes)
    .values({ id: d.id, bookingId: booking?.id ?? null, currency: d.currency, at: now, ...row })
    .onConflictDoUpdate({ target: disputes.id, set: row });
  if (!before) await tellPhones(db, "hotel-refunds");
}

export const readOpenDisputes = (db: Db) =>
  db
    .select({ dispute: disputes, booking: bookings })
    .from(disputes)
    .leftJoin(bookings, eq(bookings.id, disputes.bookingId))
    .where(notInArray(disputes.status, OVER))
    .orderBy(sql`${disputes.dueBy} is null`, disputes.dueBy);

export const readDisputesOf = (db: Db, bookingId: string) =>
  db.select().from(disputes).where(eq(disputes.bookingId, bookingId));
