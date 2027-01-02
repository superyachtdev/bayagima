import "server-only";
import { and, eq, gt, isNotNull, lt, lte, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "@/db";
import { bookings, laterPayments } from "@/db/schema";
import { addUp, isOwing, owedOf, paymentRow, readBills, running } from "./bills";
import { readPayBy, unpaidRows } from "./booking-emails";
import { cancelBooking, nameOf, readBooking, readGroup, type Booking, type Services } from "./bookings";
import { VILLA } from "./availability";
import { todayInSriLanka, type Day } from "./dates";
import { PAY_DAYS, sumOf } from "./rates";

/**
 * Paying for a booking that stands: the rest after a deposit, or what staff booked for a guest who
 * pays later. The nights are safe already, so only the money moves here. Guests pay on the website,
 * and the second half of a villa stay is charged to the card they booked with.
 */

export type LaterPayment = typeof laterPayments.$inferSelect;

const MINUTE = 60_000;
/** Stripe allows no less than half an hour. */
const PAY_WITHIN = 31 * MINUTE;

/** What each room still owes on its first bill. Other bills are for someone else. The villa has none. */
export async function readShares(db: Db, rooms: Booking[]) {
  const all = await Promise.all(
    rooms
      .filter((b) => b.status === "confirmed" && !b.leftAt)
      .map(async (b) => {
        if (b.roomTypeId === VILLA) return { bookingId: b.id, cents: owedOf(b) };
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
  const before = await readOpen(db, bookingId);
  // Nobody can pay twice, because the page from before is closed first.
  for (const { id, stripeSession } of before) {
    if (stripeSession) await stripe.checkout.sessions.expire(stripeSession).catch(() => {});
    await settleLater({ db, stripe }, id, now);
  }
  // We are charging the card for it at this moment, and don't know yet how that went.
  if ((await readOpen(db, bookingId)).some((p) => p.automatic)) {
    throw new Error("The second half is being charged");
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

const readOpen = (db: Db, bookingId: string) =>
  db
    .select()
    .from(laterPayments)
    .where(and(eq(laterPayments.bookingId, bookingId), eq(laterPayments.status, "open")));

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
  if (later.automatic) return chargeCard({ db, stripe }, later, now);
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
    await saveLater(db, later, payment.id, now);
  } else if (payment?.status === "canceled" || session.status === "expired") {
    await end(db, id);
  }
}

/** Writes down that it is paid, once. */
async function saveLater(db: Db, later: LaterPayment, stripePayment: string, now: Date) {
  const { id } = later;
  const hotelRows = later.shares.flatMap(({ bookingId, cents }) => [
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
  // The villa has no bills, see `restPayments`.
  const villaRows = later.shares.map(({ bookingId, cents }) =>
    db
      .update(bookings)
      .set({ paidCents: sql`${bookings.paidCents} + ${cents}` })
      .where(and(eq(bookings.id, bookingId), eq(bookings.roomTypeId, VILLA), isOpen(id))),
  );
  const booking = await readBooking(db, later.bookingId);
  const paid = db
    .update(laterPayments)
    .set({ status: "paid", stripePayment })
    .where(and(eq(laterPayments.id, id), eq(laterPayments.status, "open")));
  const [first, ...rest] = booking?.roomTypeId === VILLA ? villaRows : hotelRows;
  // `paid` comes last, because the others only count while it is open.
  await db.batch([first, ...rest, paid]);
}

// ---------------------------------------------------------------- the second half of a villa stay

/** We try the card once a day: when it is due, and on the days that the guest then has to pay. */
const TRIES = 1 + PAY_DAYS;
const DAY = 24 * 60 * MINUTE;

/** Charges every second half that is due, and ends bookings where it stays unpaid. Cloudflare's timer starts it, see `clock.ts`. */
export async function chargeSecondHalves(
  services: Pick<Services, "db" | "stripe">,
  now = new Date(),
): Promise<void> {
  const { db } = services;
  const today = todayInSriLanka(now);
  const due = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.roomTypeId, VILLA),
        eq(bookings.status, "confirmed"),
        isNotNull(bookings.depositCents),
        lte(bookings.balanceOn, today),
        gt(bookings.endsOn, today),
        isOwing,
      ),
    );
  for (const booking of due) {
    await chargeSecondHalf(services, booking, today, now).catch((error) => {
      console.error("Could not charge a second half:", nameOf(error));
    });
  }
}

async function chargeSecondHalf(
  services: Pick<Services, "db" | "stripe">,
  b: Booking,
  today: Day,
  now: Date,
) {
  const { db } = services;
  const all = await db.select().from(laterPayments).where(eq(laterPayments.bookingId, b.id));
  const [open] = all.filter((p) => p.status === "open");
  // Something went wrong halfway through the last time, or the guest is paying right now.
  if (open) return open.automatic ? settleLater(services, open.id, now) : undefined;
  const payBy = await readPayBy(db, b.id);
  if (payBy?.told && today > payBy.day) {
    // The first half is kept, as the guest agreed to.
    const why = { who: "Second half not paid", method: "card machine" as const, unpaid: true };
    await cancelBooking(services, b.id, 0, why, now);
    return;
  }
  // One row for each day, so two timers at once can't charge the card twice.
  const id = `half-${b.id}-${today}`;
  if (all.some((p) => p.id === id) || all.filter((p) => p.automatic).length >= TRIES) return;
  const cents = owedOf(b);
  await db
    .insert(laterPayments)
    .values({
      id,
      bookingId: b.id,
      status: "open",
      automatic: true,
      cents,
      shares: [{ bookingId: b.id, cents }],
      until: new Date(now.getTime() + DAY),
      createdAt: now,
    })
    .onConflictDoNothing();
  await settleLater(services, id, now);
}

const idOf = (value: string | { id: string } | null) =>
  typeof value === "string" ? value : (value?.id ?? null);

/**
 * Charges the card that the guest booked with. It is safe to call again after a crash or a lost
 * answer: it first asks Stripe whether this payment is there already.
 */
async function chargeCard(
  { db, stripe }: Pick<Services, "db" | "stripe">,
  later: LaterPayment,
  now: Date,
): Promise<void> {
  const { id, cents } = later;
  const booking = await readBooking(db, later.bookingId);
  if (!booking?.stripePayment) return void (await end(db, id));
  const first = await stripe.paymentIntents.retrieve(booking.stripePayment);
  const customer = idOf(first.customer);
  const card = idOf(first.payment_method);
  if (!customer || !card) return refused(db, later, "no saved card", now);

  const made = await stripe.paymentIntents.list({ customer, limit: 100 });
  let payment = made.data.find((p) => p.metadata.later === id);
  if (!payment) {
    // They cancelled or paid in the meantime.
    if (booking.status !== "confirmed" || owedOf(booking) < cents) return void (await end(db, id));
    try {
      payment = await stripe.paymentIntents.create(
        {
          amount: cents,
          currency: booking.currency,
          customer,
          payment_method: card,
          allowed_payment_method_types: ["card"],
          // The guest is not here to answer their bank.
          off_session: true,
          confirm: true,
          description: `Bayagima ${booking.reference}: the second half of the stay`,
          receipt_email: booking.email,
          metadata: { booking: booking.id, later: id },
        },
        { idempotencyKey: id },
      );
    } catch (error) {
      const { type, code, decline_code } = error as Partial<Stripe.errors.StripeError>;
      // With these two, Stripe has said no. After anything else we ask again in a while.
      if (type !== "StripeCardError" && type !== "StripeInvalidRequestError") throw error;
      return refused(db, later, decline_code ?? code ?? "refused", now);
    }
  }
  if (payment.status === "processing") return;
  if (payment.status !== "succeeded") {
    const why = payment.last_payment_error;
    return refused(db, later, why?.decline_code ?? why?.code ?? payment.status, now);
  }
  if ((await readBooking(db, booking.id))?.status !== "confirmed") {
    // Staff called it off in that same second.
    await stripe.refunds.create({ payment_intent: payment.id, amount: cents }, { idempotencyKey: `undo-${id}` });
    return void (await end(db, id));
  }
  await saveLater(db, later, payment.id, now);
}

/** The card was refused. The guest gets a link to pay, and we hear about it, both only once. */
async function refused(db: Db, { id, bookingId }: LaterPayment, problem: string, now: Date) {
  await db.batch([
    unpaidRows(db, bookingId, isOpen(id), now),
    db
      .update(laterPayments)
      .set({ status: "ended", problem })
      .where(and(eq(laterPayments.id, id), eq(laterPayments.status, "open"))),
  ]);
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
