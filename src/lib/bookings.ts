import "server-only";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import type { Db } from "@/db";
import {
  bookingNights,
  bookings,
  calendarBlocks,
  calendarFeeds,
  payments,
  properties,
  roomTypes,
} from "@/db/schema";
import { AIRBNB_FEED, readAvailability, syncVillaCalendar, VILLA } from "./availability";
import { addDays, formatDay, stayIsFree, todayInSriLanka, type Day } from "./dates";
import { paymentRow, type Method } from "./bills";
import { cancelledRows, emailRows } from "./booking-emails";
import { linkGuests } from "./guests";
import { HOST_FEED, tellHostTools } from "./host-tools";
import { freeUnits, HOTEL, nightAlreadySold, sellNights } from "./hotel";
import { money, priceLines, quote, type Quote, stayLength } from "./rates";
import { readOffer } from "./offers";
import { readRoomType, type RoomType } from "./rate-store";

export type Booking = typeof bookings.$inferSelect;
/** What the booking code needs from outside. Tests pass their own. */
export type Services = { db: Db; stripe: Stripe; airbnbUrl: string | undefined };

const MINUTE = 60_000;
/** Stripe closes its payment page after this. Half an hour is the shortest it allows. */
const PAY_WITHIN = 31 * MINUTE;
/** For a payment link that staff send. Stripe allows up to a day. */
const PAY_LINK_WITHIN = 23 * 60 * MINUTE;
/** We keep the nights a little longer, so they are never free while someone can still pay. */
const HOLD_LONGER = 4 * MINUTE;
/** Direct booking stops when Airbnb's calendar has not been read for this long. */
const AIRBNB_FRESH_FOR = 60 * MINUTE;
export const LONGEST_STAY = 90;
const FURTHEST_AHEAD = 730;

// ---------------------------------------------------------------- starting a booking

const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max);

export const Stay = z
  .object({
    arrive: day,
    leave: day,
    /** The room type. */
    room: text(60),
    /** Both stay at 0 for the villa, which is rented whole, whatever the size of the group. */
    adults: z.coerce.number().int().min(0).default(0),
    children: z.coerce.number().int().min(0).default(0),
    name: text(120).min(2),
    email: text(254).toLowerCase().pipe(z.email()),
    phone: text(40).min(5),
    note: text(1000),
    /** The total the guest saw, in cents. */
    total: z.coerce.number().int(),
    /** A discount code. */
    offer: text(40).optional(),
    /** Only for the hotel: the box for news. */
    news: text(5).optional(),
  })
  .refine((s) => s.leave > s.arrive);
export type Stay = z.infer<typeof Stay>;

export type StartResult =
  | { ok: true; id: string; payUrl: string }
  | { ok: false; reason: "closed" | "dates" | "taken" | "price" | "unsure" };

/**
 * Holds the nights and prepares the payment with Stripe. `payUrl` is our own page for it, which the
 * guest sees again once they have paid. Staff can sell a hotel room before the website does, for short or sudden stays
 * too, and their guests get most of a day to pay.
 */
export async function startBooking(
  { db, stripe, airbnbUrl }: Services,
  stay: Stay,
  siteUrl: string,
  now = new Date(),
  byStaff?: { unit?: number },
): Promise<StartResult> {
  const found = await readRoomType(db, stay.room).catch(() => null);
  if (!found) return { ok: false, reason: "closed" };
  const { room, rates } = found;
  const isVilla = room.id === VILLA;
  if (byStaff && isVilla) return { ok: false, reason: "closed" };
  if (!room.terms || (!byStaff && !room.bookable)) return { ok: false, reason: "closed" };

  const today = todayInSriLanka(now);
  // A code that has ended changes the total, and the guest is then shown the new one.
  const offer = stay.offer
    ? await readOffer(db, isVilla ? VILLA : HOTEL, stay.offer, today)
    : null;
  const price = quote(rates, stay.arrive, stay.leave, { offerPercent: offer?.percent, today });
  const [place] = isVilla
    ? []
    : await db.select().from(properties).where(eq(properties.id, room.propertyId));
  if (
    stay.arrive < addDays(today, byStaff ? 0 : rates.noticeDays) ||
    (!byStaff && place?.opensOn && stay.arrive < place.opensOn) ||
    stay.leave > addDays(today, FURTHEST_AHEAD) ||
    (!byStaff && price.nights < price.minNights) ||
    price.nights > LONGEST_STAY ||
    (!isVilla && (stay.adults < 1 || stay.adults + stay.children > room.maxGuests))
  ) {
    return { ok: false, reason: "dates" };
  }
  if (price.totalCents !== stay.total) return { ok: false, reason: "price" };

  await releaseOldHolds({ db, stripe, airbnbUrl }, now);
  if (isVilla) {
    const problem = await villaProblem({ db, stripe, airbnbUrl }, stay, now);
    if (problem) return { ok: false, reason: problem };
  }

  const payWithin = byStaff ? PAY_LINK_WITHIN : PAY_WITHIN;
  const id = crypto.randomUUID();
  const booking = {
    id,
    reference: newReference(),
    roomTypeId: room.id,
    source: byStaff ? ("staff" as const) : ("website" as const),
    status: "held" as const,
    startsOn: stay.arrive,
    endsOn: stay.leave,
    adults: isVilla ? 0 : stay.adults,
    children: isVilla ? 0 : stay.children,
    name: stay.name,
    email: stay.email,
    phone: stay.phone,
    note: stay.note,
    currency: rates.currency,
    totalCents: price.totalCents,
    priceLines: priceLines(price, rates.currency),
    terms: room.terms,
    cancelDays: room.cancelDays,
    offerCode: price.discount === "offer" ? offer!.code : "",
    wantsNews: !isVilla && !!stay.news,
    heldUntil: new Date(now.getTime() + payWithin + HOLD_LONGER),
    createdAt: now,
  };
  const units = isVilla ? [1] : byStaff?.unit ? [byStaff.unit] : undefined;
  if (!(await saveBooking(db, booking, units))) {
    return { ok: false, reason: "taken" };
  }

  try {
    const session = await stripe.checkout.sessions.create(
      checkout(booking, room, price, siteUrl, new Date(now.getTime() + payWithin)),
      { idempotencyKey: `checkout-${id}` },
    );
    await db.update(bookings).set({ stripeSession: session.id }).where(eq(bookings.id, id));
    return { ok: true, id, payUrl: pageOf(id, siteUrl) };
  } catch (error) {
    // The guest never saw the payment page, so nobody can pay for these nights.
    await finish(db, id, "expired");
    throw error;
  }
}

/** Airbnb sells the villa too, so its calendar has the last word. */
async function villaProblem({ db, airbnbUrl }: Services, stay: Stay, now: Date) {
  await syncVillaCalendar(db, airbnbUrl, now, MINUTE);
  const readFeed = async () => {
    const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, AIRBNB_FEED));
    const readAt = feed?.lastSuccessAt?.getTime() ?? 0;
    const triedAt = feed?.lastAttemptAt?.getTime() ?? 0;
    const isFresh = now.getTime() - readAt <= AIRBNB_FRESH_FOR;
    return {
      isFresh,
      // Another visitor may be reading it at this moment, which takes a few seconds at most.
      isBusy: !isFresh && !feed?.lastError && now.getTime() - triedAt < MINUTE,
    };
  };
  let feed = await readFeed();
  for (let tries = 0; feed.isBusy && tries < 14; tries++) {
    await new Promise((done) => setTimeout(done, 500));
    feed = await readFeed();
  }
  // Read after the wait, so that it includes what Airbnb just said.
  const { blocks } = await readAvailability(db, now);
  if (!stayIsFree(blocks, stay.arrive, stay.leave)) return "taken";
  return feed.isFresh ? null : "unsure";
}

/**
 * Saves a booking with a room for all its nights, or returns false if none is free. `units` are
 * the rooms to try. Without them, any free room of the type will do.
 */
export async function saveBooking(
  db: Db,
  booking: typeof bookings.$inferInsert,
  units?: number[],
): Promise<boolean> {
  const { id, roomTypeId, startsOn: start, endsOn: end } = booking;
  let left = units ?? (await freeUnits(db, roomTypeId, start, end));
  while (left.length > 0) {
    try {
      // One transaction: if any night is already sold, nothing is saved.
      await db.batch([
        db.insert(bookings).values(booking),
        sellNights(db, id, roomTypeId, left[0], { start, end }),
      ]);
      return true;
    } catch (error) {
      if (!nightAlreadySold(error)) throw error;
      // Someone was faster. Each time around, one more room is gone, so this ends.
      left = units ? left.slice(1) : await freeUnits(db, roomTypeId, start, end);
    }
  }
  return false;
}

const pageOf = (id: string, siteUrl: string) => new URL(`/reserve/booking/${id}`, siteUrl).href;

function checkout(
  booking: Pick<Booking, "id" | "reference" | "startsOn" | "endsOn" | "email" | "currency">,
  room: RoomType,
  price: Quote,
  siteUrl: string,
  payUntil: Date,
): Stripe.Checkout.SessionCreateParams {
  const long = (value: Day) =>
    formatDay(value, { day: "numeric", month: "long", year: "numeric" });
  const line = (name: string, unit_amount: number, quantity: number) => ({
    quantity,
    price_data: { currency: booking.currency, unit_amount, product_data: { name } },
  });
  const dates = `${long(booking.startsOn)} to ${long(booking.endsOn)}`;
  return {
    mode: "payment",
    // Our page shows the payment. Stripe only draws the card fields in it.
    ui_mode: "elements",
    allowed_payment_method_types: ["card"],
    // Guests pay in the currency they saw, so refunds match to the cent.
    adaptive_pricing: { enabled: false },
    line_items: [
      ...price.lines.map((l) => line(`${room.name}, ${dates}, per night`, l.nightlyCents, l.nights)),
      ...(price.cleaningCents ? [line("Cleaning", price.cleaningCents, 1)] : []),
      ...(price.serviceCents
        ? [line(`Staff service fee (${price.servicePercent}%)`, price.serviceCents, 1)]
        : []),
    ],
    customer_email: booking.email,
    client_reference_id: booking.id,
    metadata: { booking: booking.id },
    payment_intent_data: {
      // The card is approved first and charged a moment later, after a last look at Airbnb.
      capture_method: "manual",
      description: `Bayagima ${booking.reference}: ${room.name}, ${dates}`,
      receipt_email: booking.email,
      metadata: { booking: booking.id },
    },
    expires_at: Math.floor(payUntil.getTime() / 1000),
    return_url: pageOf(booking.id, siteUrl),
  };
}

/** Six letters and digits that are hard to mix up when read out. */
export function newReference(): string {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => letters[n % 31]).join("");
}

// ---------------------------------------------------------------- finishing a booking

/**
 * Brings a held booking in line with what Stripe says: charges an approved card and confirms the
 * stay, or frees the nights. It is safe to call at any time and more than once, because Stripe
 * reports the same payment to us in several ways.
 */
export async function settle(services: Services, id: string, now = new Date()): Promise<void> {
  const { db, stripe } = services;
  const booking = await readBooking(db, id);
  if (!booking || booking.status === "confirmed" || booking.status === "cancelled") return;
  const late = booking.heldUntil < now;

  if (!booking.stripeSession) {
    if (late) await finish(db, id, "expired");
    return;
  }
  let session = await stripe.checkout.sessions.retrieve(booking.stripeSession, {
    expand: ["payment_intent"],
  });
  if (session.status === "open" && late) {
    session = await stripe.checkout.sessions.expire(session.id, { expand: ["payment_intent"] });
  }
  let payment = session.payment_intent as Stripe.PaymentIntent | null;

  if (payment?.status === "requires_capture") {
    const wanted = booking.status === "held" && !(await soldOnAirbnb(services, booking, now));
    try {
      payment = wanted
        ? await stripe.paymentIntents.capture(payment.id)
        : await stripe.paymentIntents.cancel(payment.id, { cancellation_reason: "abandoned" });
    } catch (error) {
      // Someone else may have settled it in the same moment. Stripe knows how it ended.
      payment = await stripe.paymentIntents.retrieve(payment.id);
      if (payment.status === "requires_capture") throw error;
    }
  }

  if (payment?.status === "succeeded") {
    const [, , [paid]] = await db.batch([
      paymentRow(
        db,
        {
          bookingId: id,
          bill: 1,
          cents: booking.totalCents,
          method: "stripe",
          who: "Website",
          stripePayment: payment.id,
        },
        hotelBookingIs(id, "held"),
        now,
      ),
      emailRows(db, id, now),
      db
        .update(bookings)
        .set({ status: "confirmed", stripePayment: payment.id, paidCents: bookings.totalCents })
        .where(and(eq(bookings.id, id), eq(bookings.status, "held")))
        .returning({ id: bookings.id }),
    ]);
    if (!paid && (await readBooking(db, id))?.status !== "confirmed") {
      throw new Error(`Booking ${booking.reference} was paid after it ended. Refund it in Stripe.`);
    }
    if (paid) {
      if (booking.roomTypeId === VILLA) await tellHostTools(db, now);
      // The stay is paid and safe, so a failure here must not look like a failed payment.
      await linkGuests(db).catch((error) => {
        console.error("Could not add a guest profile:", nameOf(error));
      });
    }
  } else if (payment?.status === "canceled") {
    await finish(db, id, payment.cancellation_reason === "abandoned" ? "clashed" : "expired");
  } else if (session.status === "expired") {
    await finish(db, id, "expired");
  }
}

/** Payments are only written down one by one for the hotel. The villa is paid once, in full. */
const hotelBookingIs = (id: string, status: Booking["status"]) =>
  sql`exists (select 1 from ${bookings} inner join ${roomTypes} on ${roomTypes.id} = ${bookings.roomTypeId}
    where ${bookings.id} = ${id} and ${bookings.status} = ${status} and ${roomTypes.propertyId} = ${HOTEL})`;

/** A last look at Airbnb. Only a guest's reservation counts, not nights it closed because of us. */
async function soldOnAirbnb({ db, airbnbUrl }: Services, booking: Booking, now: Date) {
  if (booking.roomTypeId !== VILLA) return false;
  await syncVillaCalendar(db, airbnbUrl, now, MINUTE);
  return (await readClashes(db, now)).some((c) => c.id === booking.id);
}

/** Ends an unpaid booking and frees its nights. The guest's details are no longer needed. */
async function finish(db: Db, id: string, status: "expired" | "clashed") {
  await db.batch([
    db
      .update(bookings)
      .set({ status, name: "", email: "", phone: "", note: "" })
      .where(and(eq(bookings.id, id), eq(bookings.status, "held"))),
    freeNights(db, id),
  ]);
}

/** Frees the nights of a booking that has ended, and does nothing to one that has not. */
const freeNights = (db: Db, id: string) =>
  db.delete(bookingNights).where(
    and(
      eq(bookingNights.bookingId, id),
      sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id}
        and ${bookings.status} not in ('held', 'confirmed', 'closed'))`,
    ),
  );

/** Settles bookings that nobody paid for in time. Stripe normally tells us, so this is a safety net. */
export async function releaseOldHolds(services: Services, now = new Date()): Promise<void> {
  const old = await services.db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "held"), lt(bookings.heldUntil, now)))
    .limit(3);
  for (const { id } of old) {
    await settle(services, id, now).catch((error) => {
      console.error("Could not settle a booking:", nameOf(error));
    });
  }
}

/** The guest wants other dates. If they have just paid, the booking stands instead. */
export async function letGo(services: Services, id: string, now = new Date()): Promise<void> {
  const booking = await readBooking(services.db, id);
  if (booking?.status !== "held") return;
  if (booking.stripeSession) {
    // This fails when the page was already paid or closed, and settle sorts that out.
    await services.stripe.checkout.sessions.expire(booking.stripeSession).catch(() => {});
  }
  await settle(services, id, now);
}

/**
 * Calls off a booking and refunds the given amount, which can be nothing. Stripe returns what was
 * paid through it, and `byHand` is what staff must give back themselves, on the card machine. If part of the payment was already refunded in Stripe itself, that stands and
 * nothing more is sent for it. Returns null if the booking cannot be cancelled like this, for
 * example because the guest has checked in.
 */
export async function cancelBooking(
  { db, stripe }: { db: Db; stripe: Stripe | null },
  id: string,
  refundCents: number,
  desk: { who: string; method: Method; byGuest?: boolean } = {
    who: "",
    method: "card machine",
  },
  now = new Date(),
): Promise<{ byHand: number } | null> {
  const booking = await readBooking(db, id);
  if (booking?.status !== "confirmed" || booking.arrivedAt) return null;
  if (refundCents < 0 || refundCents > booking.paidCents) return null;

  let byCard = 0;
  if (booking.stripePayment && refundCents > 0) {
    if (!stripe) return null;
    byCard = await refundCard({ db, stripe }, booking.stripePayment, refundCents, `refund-${id}`);
  }
  const byHand = Math.max(refundCents - byCard, 0);
  const back = (method: Method, cents: number) =>
    paymentRow(
      db,
      {
        bookingId: id,
        bill: 1,
        cents: -cents,
        method,
        who: desk.who,
        stripePayment: method === "stripe" ? booking.stripePayment : null,
      },
      sql`${cents} > 0 and ${hotelBookingIs(id, "confirmed")}`,
      now,
    );
  await db.batch([
    back("stripe", byCard),
    back(desk.method, byHand),
    ...(desk.byGuest ? [cancelledRows(db, id, now)] : []),
    db
      .update(bookings)
      .set({ status: "cancelled", refundedCents: byCard + byHand })
      .where(and(eq(bookings.id, id), eq(bookings.status, "confirmed"))),
    freeNights(db, id),
  ]);
  if (booking.roomTypeId === VILLA) await tellHostTools(db, now);
  return { byHand };
}

/**
 * Sends money back to the card, up to what is left of the payment, and returns how much of
 * `cents` is now back on it. The key makes a double click return the same refund, not a second one.
 */
export async function refundCard(
  { db, stripe }: { db: Db; stripe: Stripe },
  stripePayment: string,
  cents: number,
  key: string,
): Promise<number> {
  const [payment, [ours]] = await Promise.all([
    stripe.paymentIntents.retrieve(stripePayment, { expand: ["latest_charge"] }),
    // What we know to have refunded before, which is only written down for the hotel.
    db
      .select({ cents: sql<number>`coalesce(-sum(${payments.cents}), 0)` })
      .from(payments)
      .where(and(eq(payments.stripePayment, stripePayment), lt(payments.cents, 0))),
  ]);
  const refunded = (payment.latest_charge as Stripe.Charge | null)?.amount_refunded ?? 0;
  const byCard = Math.min(cents, payment.amount - ours.cents);
  // Someone may have refunded in Stripe itself, and that counts.
  const already = refunded - ours.cents;
  const missing = byCard - already;
  if (missing > 0) {
    const { status } = await stripe.refunds.create(
      { payment_intent: stripePayment, amount: missing },
      { idempotencyKey: key },
    );
    if (status === "failed" || status === "canceled") throw new Error("The refund failed");
  }
  return Math.max(byCard, already);
}

// ---------------------------------------------------------------- reading

export async function readBooking(db: Db, id: string): Promise<Booking | undefined> {
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));
  return booking;
}

/** What the guest's browser needs to pay. Null once the time to pay is over. */
export async function readClientSecret({ stripe }: Services, booking: Booking) {
  if (!booking.stripeSession) return null;
  const session = await stripe.checkout.sessions.retrieve(booking.stripeSession);
  return session.status === "open" ? session.client_secret : null;
}

/** Bookings here for nights that a guest has also reserved on Airbnb. */
export function readClashes(db: Db, now = new Date()) {
  return db
    .selectDistinct({ id: bookings.id })
    .from(bookings)
    .innerJoin(
      calendarBlocks,
      and(
        inArray(calendarBlocks.feedId, [AIRBNB_FEED, HOST_FEED]),
        eq(calendarBlocks.reserved, true),
        lt(calendarBlocks.startsOn, bookings.endsOn),
        gt(calendarBlocks.endsOn, bookings.startsOn),
      ),
    )
    .where(
      and(
        eq(bookings.roomTypeId, VILLA),
        inArray(bookings.status, ["held", "confirmed"]),
        gt(bookings.endsOn, todayInSriLanka(now)),
      ),
    );
}

export function describeStay(
  b: Pick<Booking, "startsOn" | "endsOn"> & { sameDay?: boolean },
): string {
  const short = (value: Day) =>
    formatDay(value, { day: "numeric", month: "short", year: "numeric" });
  if (b.sameDay) return `${short(b.startsOn)} (${stayLength(b)})`;
  return `${short(b.startsOn)} to ${short(b.endsOn)} (${stayLength(b)})`;
}

export const describePrice = (b: Pick<Booking, "totalCents" | "currency">) =>
  money(b.totalCents, b.currency);

/** Errors can quote a guest's details, so only their kind is logged, with Stripe's own code. */
export function nameOf(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const { type, code } = error as { type?: string; code?: string };
  return [error.name, type, code].filter(Boolean).join(" ");
}
