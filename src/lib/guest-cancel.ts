import "server-only";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { cancelBooking, cardPayments, readGroup, type Booking } from "./bookings";
import { lastDayToCancel } from "./cancel-days";
import { todayInSriLanka } from "./dates";
import { sumOf } from "./rates";

type Services = { db: Db; stripe: Stripe };

/**
 * What Stripe kept of a payment, in the currency the guest paid in. Stripe takes its fee in the
 * currency of our bank account, so the fee is turned back at the rate of that same payment. Null
 * while Stripe has not worked it out yet.
 */
async function readCardFee(stripe: Stripe, stripePayment: string) {
  const payment = await stripe.paymentIntents.retrieve(stripePayment, {
    expand: ["latest_charge.balance_transaction"],
  });
  const charge = payment.latest_charge as Stripe.Charge | null;
  const kept = charge?.balance_transaction as Stripe.BalanceTransaction | null | undefined;
  if (!charge || !kept || kept.amount <= 0) return null;
  return { capturedCents: charge.amount_captured, part: kept.fee / kept.amount };
}

/** Stripe's fee for what a guest paid on the website for one booking, or null if not known yet. */
export async function readFee({ db, stripe }: Services, b: Booking) {
  const paid = await cardPayments(db, b);
  let feeCents = 0;
  for (const { stripePayment, cents } of paid) {
    const fee = await readCardFee(stripe, stripePayment);
    // Someone may have changed the payment in Stripe itself, so staff must look at it.
    if (!fee || fee.capturedCents < cents) return null;
    // Rounded up, so that we never pay a part of it ourselves.
    feeCents += Math.ceil(cents * fee.part);
  }
  return { feeCents, onlineCents: sumOf(paid) };
}

/**
 * Whether the guest's page has a cancel button. `late` shows it greyed out. `no` is for bookings
 * under other terms, and for those that only staff can work out, such as a stay with a bar bill.
 */
export function canCancel(b: Booking, now = new Date()): "yes" | "late" | "no" {
  const last = lastDayToCancel(b);
  if (!last || b.status !== "confirmed" || b.arrivedAt) return "no";
  // Extras that the guest chose while booking are part of what they cancel.
  if (!b.stripePayment || b.extrasCents !== sumOf(b.chosenExtras)) return "no";
  const all = b.totalCents + b.extrasCents;
  if (b.depositCents === null ? b.paidCents !== all : b.paidCents <= 0 || b.paidCents > all) return "no";
  return todayInSriLanka(now) <= last ? "yes" : "late";
}

/** The same for rooms that were booked together, which a guest can only cancel together. */
export function canCancelAll(rooms: Booking[], now = new Date()): "yes" | "late" | "no" {
  const each = rooms.filter((b) => b.status !== "cancelled").map((b) => canCancel(b, now));
  if (each.length === 0 || each.includes("no")) return "no";
  return each.includes("late") ? "late" : "yes";
}

/** What the guest gets back, for each room and in all, or null if that is not known now. */
export async function readRefund(services: Services, rooms: Booking[]) {
  const each: { id: string; feeCents: number; refundCents: number }[] = [];
  for (const b of rooms) {
    if (b.status === "cancelled") continue;
    const fee = await readFee(services, b);
    // Paid in some other way as well, so staff must look at it.
    if (!fee || fee.onlineCents !== b.paidCents) return null;
    each.push({ id: b.id, feeCents: fee.feeCents, refundCents: Math.max(b.paidCents - fee.feeCents, 0) });
  }
  return {
    each,
    feeCents: each.reduce((sum, e) => sum + e.feeCents, 0),
    refundCents: each.reduce((sum, e) => sum + e.refundCents, 0),
  };
}

/**
 * The guest cancels, with every room they booked together. `agreedCents` is the refund they were
 * shown, so they never get another amount than the one they said yes to.
 */
export async function guestCancels(
  services: Services,
  id: string,
  agreedCents: number,
  now = new Date(),
): Promise<"done" | "no" | "changed"> {
  const rooms = await readGroup(services.db, id);
  if (rooms.length > 0 && rooms.every((b) => b.status === "cancelled")) return "done";
  if (canCancelAll(rooms, now) !== "yes") return "no";
  const refund = await readRefund(services, rooms);
  if (refund?.refundCents !== agreedCents) return "changed";
  for (const [i, room] of refund.each.entries()) {
    const by = {
      who: "The guest, online",
      method: "card machine" as const,
      // One email for all of the rooms.
      byGuest: i === 0,
    };
    if (await cancelBooking(services, room.id, room.refundCents, by, now)) continue;
    // A second press can come second here too.
    const after = (await readGroup(services.db, room.id)).find((b) => b.id === room.id);
    if (after?.status !== "cancelled") return "no";
  }
  return "done";
}
