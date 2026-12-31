import "server-only";
import { and, eq, lt, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { bookings, laterPayments } from "@/db/schema";
import { addUp, paymentRow, readBills, running } from "./bills";
import { nameOf, readGroup, type Booking, type Services } from "./bookings";
import { VILLA } from "./availability";
import { sumOf } from "./rates";

/**
 * Paying on the website for a hotel booking that stands: the rest after a deposit, or what staff
 * booked for a guest who pays later. The nights are safe already, so only the money moves here.
 */

export type LaterPayment = typeof laterPayments.$inferSelect;

const MINUTE = 60_000;
/** Stripe allows no less than half an hour. */
const PAY_WITHIN = 31 * MINUTE;

/** What each room still owes on its first bill. Other bills are for someone else. */
export async function readShares(db: Db, rooms: Booking[]) {
  const all = await Promise.all(
    rooms
      .filter((b) => b.status === "confirmed" && b.roomTypeId !== VILLA && !b.leftAt)
      .map(async (b) => {
        const [first] = (await readBills(db, b)).bills;
        return { bookingId: b.id, cents: first.owedCents };
      }),
  );
  return all.filter((s) => s.cents > 0);
}

/** Opens a payment page for everything that is still owed. Null if that is nothing. */
export async function startLaterPayment(
  { db, stripe }: Pick<Services, "db" | "stripe">,
  bookingId: string,
  siteUrl: string,
  now = new Date(),
): Promise<string | null> {
  const before = await db
    .select()
    .from(laterPayments)
    .where(and(eq(laterPayments.bookingId, bookingId), eq(laterPayments.status, "open")));
  // Nobody can pay twice, because the page from before is closed first.
  for (const { id, stripeSession } of before) {
    if (stripeSession) await stripe.checkout.sessions.expire(stripeSession).catch(() => {});
    await settleLater({ db, stripe }, id, now);
  }
  const rooms = await readGroup(db, bookingId);
  const shares = await readShares(db, rooms);
  const cents = sumOf(shares);
  // Stripe takes no less than half a dollar.
  if (cents < 50) return null;
  const [booking] = rooms;
  const id = crypto.randomUUID();
  const until = new Date(now.getTime() + PAY_WITHIN);
  await db
    .insert(laterPayments)
    .values({ id, bookingId, status: "open", cents, shares, until, createdAt: now });
  const metadata = { booking: booking.id, later: id };
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        ui_mode: "elements",
        allowed_payment_method_types: ["card"],
        adaptive_pricing: { enabled: false },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: booking.currency,
              unit_amount: cents,
              product_data: { name: `Your stay, booking ${booking.reference}` },
            },
          },
        ],
        ...(booking.email && { customer_email: booking.email }),
        client_reference_id: id,
        metadata,
        payment_intent_data: {
          // Charged after a last look at the bill, which the front desk can change at any time.
          capture_method: "manual",
          description: `Bayagima ${booking.reference}: the rest of the stay`,
          ...(booking.email && { receipt_email: booking.email }),
          metadata,
        },
        expires_at: Math.floor(until.getTime() / 1000),
        return_url: new URL(`/reserve/booking/${bookingId}?pay=${id}`, siteUrl).href,
      },
      { idempotencyKey: `later-${id}` },
    );
    await db
      .update(laterPayments)
      .set({ stripeSession: session.id })
      .where(eq(laterPayments.id, id));
    return id;
  } catch (error) {
    await end(db, id);
    throw error;
  }
}

const isOpen = (id: string) =>
  sql`exists (select 1 from ${laterPayments} where ${laterPayments.id} = ${id} and ${laterPayments.status} = 'open')`;

const end = (db: Db, id: string) =>
  db
    .update(laterPayments)
    .set({ status: "ended" })
    .where(and(eq(laterPayments.id, id), eq(laterPayments.status, "open")));

/** Brings it in line with what Stripe says. Safe to call at any time and more than once. */
export async function settleLater(
  { db, stripe }: Pick<Services, "db" | "stripe">,
  id: string,
  now = new Date(),
): Promise<void> {
  const [later] = await db.select().from(laterPayments).where(eq(laterPayments.id, id));
  if (later?.status !== "open") return;
  const late = later.until < now;
  if (!later.stripeSession) {
    if (late) await end(db, id);
    return;
  }
  let session = await stripe.checkout.sessions.retrieve(later.stripeSession, {
    expand: ["payment_intent"],
  });
  if (session.status === "open" && late) {
    session = await stripe.checkout.sessions.expire(session.id, { expand: ["payment_intent"] });
  }
  let payment = session.payment_intent as Stripe.PaymentIntent | null;
  if (payment?.status === "requires_capture") {
    // The desk may have taken the money in the meantime, or the booking was called off.
    const owed = await readShares(db, await readGroup(db, later.bookingId));
    const stillOwed = later.shares.every((s) =>
      owed.some((o) => o.bookingId === s.bookingId && o.cents >= s.cents),
    );
    try {
      payment = stillOwed
        ? await stripe.paymentIntents.capture(payment.id)
        : await stripe.paymentIntents.cancel(payment.id, { cancellation_reason: "abandoned" });
    } catch (error) {
      payment = await stripe.paymentIntents.retrieve(payment.id);
      if (payment.status === "requires_capture") throw error;
    }
  }
  if (payment?.status === "succeeded") {
    const stripePayment = payment.id;
    const rows = later.shares.flatMap(({ bookingId, cents }) => [
      paymentRow(
        db,
        { bookingId, bill: 1, cents, method: "stripe", who: "Website", stripePayment },
        // It is in Stripe now, so it is written down whatever has happened to the bill.
        isOpen(id),
        now,
      ),
      db
        .update(bookings)
        .set({ stripePayment: sql`coalesce(${bookings.stripePayment}, ${stripePayment})` })
        .where(and(eq(bookings.id, bookingId), running(bookingId))),
      addUp(db, bookingId),
    ]);
    const paid = db
      .update(laterPayments)
      .set({ status: "paid" })
      .where(and(eq(laterPayments.id, id), eq(laterPayments.status, "open")));
    const [first, ...rest] = [...rows, paid];
    await db.batch([first, ...rest]);
  } else if (payment?.status === "canceled" || session.status === "expired") {
    await end(db, id);
  }
}

/** A guest who closed the page after paying is settled by this, if Stripe's message got lost. */
export async function settleOldLater(services: Pick<Services, "db" | "stripe">, now = new Date()) {
  const old = await services.db
    .select({ id: laterPayments.id })
    .from(laterPayments)
    .where(and(eq(laterPayments.status, "open"), lt(laterPayments.until, now)))
    .limit(5);
  for (const { id } of old) {
    await settleLater(services, id, now).catch((error) => {
      console.error("Could not settle a later payment:", nameOf(error));
    });
  }
}

export async function readLater(db: Db, id: string, bookingId: string) {
  const [later] = await db
    .select()
    .from(laterPayments)
    .where(and(eq(laterPayments.id, id), eq(laterPayments.bookingId, bookingId)));
  return later ?? null;
}
