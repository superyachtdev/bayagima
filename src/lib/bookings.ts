import "server-only";
import { and, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import type { Db } from "@/db";
import {
  bookingNights,
  bookings,
  calendarBlocks,
  calendarFeeds,
  laterPayments,
  payments,
  properties,
  roomTypes,
  stayGuests,
} from "@/db/schema";
import { AIRBNB_FEED, readAvailability, syncVillaCalendar, VILLA } from "./availability";
import { addDays, formatDay, stayIsFree, todayInSriLanka, type Day } from "./dates";
import { chargeRow, paymentRow, type Method } from "./bills";
import { cancelledRows, emailRows, endedRows } from "./booking-emails";
import { linkGuests } from "./guests";
import { depositRule, readSettings, stayRule } from "./hotel-settings";
import { HOST_FEED, tellHostTools } from "./host-tools";
import { tellPhones } from "./push";
import { freeUnits, freeUnitsByType, HOTEL, nightAlreadySold, sellNights } from "./hotel";
import {
  chooseExtra,
  depositOf,
  halfRule,
  halfTerms,
  money,
  priceLines,
  quote,
  spreadGuests,
  stayLength,
  sumOf,
  type ChosenExtra,
  type Party,
  type Quote,
} from "./rates";
import { readOffer } from "./offers";
import { readOnlineExtras, readPlans, readRoomType, type RoomType } from "./rate-store";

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
    /** The room type, or several with commas between them. */
    room: text(400),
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
    /** Only for the hotel: the rate plan, or nothing for the usual price. */
    plan: text(12).optional(),
    /** Only for the hotel: the ids of extras, with commas between them. */
    extras: text(200).optional(),
    /** Only for the villa: "half" to pay the other half later. */
    pay: text(5).optional(),
    /** "1" when the visit began with a Google ad. */
    ad: text(5).optional(),
  })
  .refine((s) => s.leave > s.arrive);
export type Stay = z.infer<typeof Stay>;

export type StartResult =
  | { ok: true; id: string; payUrl: string }
  | { ok: false; reason: "closed" | "dates" | "taken" | "price" | "unsure" | "half" };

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
  byStaff?: { unit?: number; percentOff?: number; cameFrom?: string; partnerId?: number; commissionPercent?: number; hold?: string },
): Promise<StartResult> {
  const wanted = stay.room.split(",");
  const kinds = await Promise.all(
    [...new Set(wanted)].map((id) => readRoomType(db, id).catch(() => null)),
  );
  if (kinds.includes(null)) return { ok: false, reason: "closed" };
  const picked = wanted.map((id) => kinds.find((k) => k!.room.id === id)!);
  const { room, rates } = picked[0];
  const isVilla = room.id === VILLA;
  if (byStaff && isVilla) return { ok: false, reason: "closed" };
  if (picked.length > 1 && picked.some((p) => p.room.propertyId !== HOTEL)) {
    return { ok: false, reason: "closed" };
  }
  if (picked.some((p) => !p.room.terms || (!byStaff && !p.room.bookable))) {
    return { ok: false, reason: "closed" };
  }
  const settings = isVilla ? null : await readSettings(db);
  if (!byStaff && picked.length > (settings?.mostRooms ?? 1)) return { ok: false, reason: "closed" };

  const today = todayInSriLanka(now);
  // A code that has ended changes the total, and the guest is then shown the new one.
  const offer = stay.offer
    ? await readOffer(db, isVilla ? VILLA : HOTEL, stay.offer, today)
    : null;
  const plan = stay.plan && !isVilla ? (await readPlans(db)).find((p) => String(p.id) === stay.plan) : null;
  // The plan is no longer offered, so the guest has to choose again.
  if (plan === undefined) return { ok: false, reason: "price" };
  const parties: (Party | undefined)[] | null = isVilla
    ? [undefined]
    : spreadGuests(stay, picked.map((p) => p.room.maxGuests));
  if (!parties) return { ok: false, reason: "dates" };
  const parts = picked.map((p, i) => ({
    ...p,
    party: parties[i],
    price: quote(p.rates, stay.arrive, stay.leave, {
      offerPercent: byStaff ? byStaff.percentOff : offer?.percent,
      today,
      party: parties[i],
      plan,
    }),
  }));
  const { price } = parts[0];
  const wantedExtras = isVilla ? [] : (stay.extras?.split(",").filter(Boolean) ?? []);
  const onOffer = wantedExtras.length > 0 ? await readOnlineExtras(db) : [];
  const chosenExtras = onOffer
    .filter((e) => wantedExtras.includes(String(e.id)))
    .map((e) => chooseExtra(e, stay.adults + stay.children, price.nights));
  const [place] = isVilla
    ? []
    : await db.select().from(properties).where(eq(properties.id, room.propertyId));
  if (
    parts.some((p) => stay.arrive < addDays(today, byStaff ? 0 : p.rates.noticeDays)) ||
    (!byStaff && place?.opensOn && stay.arrive < place.opensOn) ||
    stay.leave > addDays(today, FURTHEST_AHEAD) ||
    (!byStaff && parts.some((p) => p.price.nights < p.price.minNights)) ||
    (!byStaff && settings && stayRule(settings, stay.arrive, price.nights)) ||
    price.nights > LONGEST_STAY
  ) {
    return { ok: false, reason: "dates" };
  }
  const total = parts.reduce((sum, p) => sum + p.price.totalCents, sumOf(chosenExtras));
  if (total !== stay.total) return { ok: false, reason: "price" };

  const paysHalf = isVilla && stay.pay === "half";
  const half = paysHalf ? depositOf(total, halfRule(room.cancelDays), stay.arrive, today) : null;
  // The page was open past the last day for it. They must not pay more than they agreed to.
  if (paysHalf && !half) return { ok: false, reason: "half" };

  await releaseOldHolds({ db, stripe, airbnbUrl }, now);
  if (isVilla) {
    const problem = await villaProblem({ db, stripe, airbnbUrl }, stay, now);
    if (problem) return { ok: false, reason: problem };
  }

  const payWithin = byStaff ? PAY_LINK_WITHIN : PAY_WITHIN;
  const id = crypto.randomUUID();
  const rule = settings && !plan?.payInFull ? depositRule(settings) : null;
  const made = parts.map(({ room, party, price }, i) => {
    // Extras are for everyone, so they go on the first room.
    const extras = i === 0 ? chosenExtras : [];
    const deposit = half ?? depositOf(price.totalCents + sumOf(extras), rule, stay.arrive, today);
    return {
      id: i === 0 ? id : crypto.randomUUID(),
      groupId: parts.length > 1 ? id : null,
      reference: newReference(),
      roomTypeId: room.id,
      source: byStaff ? ("staff" as const) : ("website" as const),
      status: "held" as const,
      startsOn: stay.arrive,
      endsOn: stay.leave,
      adults: party?.adults ?? 0,
      children: party?.children ?? 0,
      name: stay.name,
      email: stay.email,
      phone: stay.phone,
      note: stay.note,
      currency: rates.currency,
      totalCents: price.totalCents,
      priceLines: priceLines(price, rates.currency),
      terms: half
        ? `${room.terms}\n\n${halfTerms(total - half.cents, rates.currency, half.balanceOn!)}`
        : plan?.terms || room.terms,
      cancelDays: plan?.terms ? plan.cancelDays : room.cancelDays,
      planId: plan?.id,
      planName: plan?.name ?? "",
      chosenExtras: extras,
      depositCents: deposit?.cents,
      balanceOn: deposit?.balanceOn,
      offerCode: price.discount === "offer" && offer ? offer.code : "",
      cameFrom: byStaff?.cameFrom,
      fromAd: !byStaff && stay.ad === "1",
      partnerId: byStaff?.partnerId,
      commissionPercent: byStaff?.commissionPercent,
      wantsNews: !isVilla && !!stay.news,
      heldUntil: new Date(now.getTime() + payWithin + HOLD_LONGER),
      createdAt: now,
    };
  });
  const units = isVilla ? [1] : byStaff?.unit ? [byStaff.unit] : undefined;
  if (!(await (made.length > 1 ? saveTogether(db, made) : saveBooking(db, made[0], units, byStaff?.hold)))) {
    return { ok: false, reason: "taken" };
  }

  try {
    const session = await stripe.checkout.sessions.create(
      checkout(made, parts, siteUrl, new Date(now.getTime() + payWithin)),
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
 * the rooms to try. Without them, any free room of the type will do. The booking takes the place of
 * `hold`, which stays if the booking can't be saved.
 */
export async function saveBooking(
  db: Db,
  booking: typeof bookings.$inferInsert,
  units?: number[],
  hold?: string,
): Promise<boolean> {
  const { id, roomTypeId, startsOn: start, endsOn: end } = booking;
  let left = units ?? (await freeUnits(db, roomTypeId, start, end, hold));
  while (left.length > 0) {
    try {
      // One transaction: if any night is already sold, nothing is saved.
      const save = [
        db.insert(bookings).values(booking),
        sellNights(db, id, roomTypeId, left[0], { start, end }),
      ] as const;
      await (hold
        ? db.batch([
            // Its nights go with it.
            db
              .delete(bookings)
              .where(and(eq(bookings.id, hold), inArray(bookings.status, ["on-hold", "released"]))),
            ...save,
          ])
        : db.batch(save));
      return true;
    } catch (error) {
      if (!nightAlreadySold(error)) throw error;
      // Someone was faster. Each time around, one more room is gone, so this ends.
      left = units ? left.slice(1) : await freeUnits(db, roomTypeId, start, end, hold);
    }
  }
  return false;
}

/** The same for several rooms. Either each gets one for all the nights, or nothing is saved. */
export async function saveTogether(db: Db, all: (typeof bookings.$inferInsert)[]): Promise<boolean> {
  const [{ startsOn: start, endsOn: end }] = all;
  const types = [...new Set(all.map((b) => b.roomTypeId))];
  // Each time around, someone else has taken a room, so this ends.
  for (;;) {
    const free = await freeUnitsByType(db, types, start, end);
    const units = all.map((b) => free.get(b.roomTypeId)?.shift());
    if (units.includes(undefined)) return false;
    try {
      const [first, ...rest] = all.flatMap((b, i) => [
        db.insert(bookings).values(b),
        sellNights(db, b.id!, b.roomTypeId, units[i]!, { start, end }),
      ]);
      await db.batch([first, ...rest]);
      return true;
    } catch (error) {
      if (!nightAlreadySold(error)) throw error;
    }
  }
}

const pageOf = (id: string, siteUrl: string) => new URL(`/reserve/booking/${id}`, siteUrl).href;

type ToPay = Pick<
  typeof bookings.$inferInsert,
  "reference" | "roomTypeId" | "startsOn" | "endsOn" | "email" | "currency" | "totalCents" | "depositCents"
> & { id: string; chosenExtras: ChosenExtra[] };

function checkout(
  made: ToPay[],
  parts: { room: RoomType; price: Quote }[],
  siteUrl: string,
  payUntil: Date,
): Stripe.Checkout.SessionCreateParams {
  const booking = made[0];
  const names = parts.map((p) => p.room.name).join(", ");
  const long = (value: Day) =>
    formatDay(value, { day: "numeric", month: "long", year: "numeric" });
  const line = (name: string, unit_amount: number, quantity: number) => ({
    quantity,
    price_data: { currency: booking.currency, unit_amount, product_data: { name } },
  });
  const dates = `${long(booking.startsOn)} to ${long(booking.endsOn)}`;
  // Stripe keeps the card, so that we can charge the second half to it.
  const keepsCard = booking.roomTypeId === VILLA && !!booking.depositCents;
  return {
    mode: "payment",
    // Our page shows the payment. Stripe only draws the card fields in it.
    ui_mode: "elements",
    allowed_payment_method_types: ["card"],
    // Guests pay in the currency they saw, so refunds match to the cent.
    adaptive_pricing: { enabled: false },
    line_items: made.some((b) => b.depositCents)
      ? [line(`${keepsCard ? "First half" : "Deposit"}: ${names}, ${dates}`, made.reduce((sum, b) => sum + firstPayment(b), 0), 1)]
      : [
          ...parts.flatMap(({ room, price }) => [
            ...price.lines.map((l) =>
              line(`${room.name}, ${dates}, per night`, l.nightlyCents, l.nights),
            ),
            ...price.guestLines.map((l) => line(`${room.name}: ${l.what}`, l.cents, 1)),
            ...(price.cleaningCents ? [line("Cleaning", price.cleaningCents, 1)] : []),
            ...(price.serviceCents
              ? [line(`Staff service fee (${price.servicePercent}%)`, price.serviceCents, 1)]
              : []),
          ]),
          ...booking.chosenExtras.map((e) => line(e.what, e.cents, 1)),
        ],
    customer_email: booking.email,
    ...(keepsCard && { customer_creation: "always" }),
    client_reference_id: booking.id,
    metadata: { booking: booking.id },
    payment_intent_data: {
      // The card is approved first and charged a moment later, after a last look at Airbnb.
      capture_method: "manual",
      ...(keepsCard && { setup_future_usage: "off_session" }),
      description: `Bayagima ${booking.reference}: ${names}, ${dates}`,
      receipt_email: booking.email,
      metadata: { booking: booking.id },
    },
    expires_at: Math.floor(payUntil.getTime() / 1000),
    return_url: pageOf(booking.id, siteUrl),
  };
}

/** What a guest pays to book: the deposit, or all of it with the extras they chose. */
export const firstPayment = (
  b: Pick<ToPay, "totalCents" | "depositCents" | "chosenExtras">,
): number => b.depositCents ?? b.totalCents + sumOf(b.chosenExtras);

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
export async function settle(services: Services, any: string, now = new Date()): Promise<void> {
  const { db, stripe } = services;
  const group = await readGroup(db, any);
  // The first room has the payment, and the others follow it.
  const [booking] = group;
  const id = booking?.id;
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
    const stripePayment = payment.id;
    const rows = group.flatMap((b) => [
      paymentRow(
        db,
        {
          bookingId: b.id,
          bill: 1,
          cents: firstPayment(b),
          method: "stripe",
          who: "Website",
          stripePayment,
        },
        hotelBookingIs(b.id, "held"),
        now,
      ),
      ...b.chosenExtras.map((e) =>
        chargeRow(
          db,
          { bookingId: b.id, bill: 1, kind: e.kind, what: e.what, cents: e.cents, who: "Website" },
          hotelBookingIs(b.id, "held"),
          now,
        ),
      ),
    ]);
    const confirmed = group.map((b) =>
      db
        .update(bookings)
        .set({
          status: "confirmed",
          stripePayment,
          paidCents: firstPayment(b),
          extrasCents: sumOf(b.chosenExtras),
        })
        .where(and(eq(bookings.id, b.id), eq(bookings.status, "held")))
        .returning({ id: bookings.id }),
    );
    // In this order, because the rows are only written for rooms that are still held.
    const results = await db.batch([emailRows(db, id, now), ...rows, ...confirmed]);
    const [paid] = results[results.length - 1] as { id: string }[];
    if (!paid && (await readBooking(db, id))?.status !== "confirmed") {
      throw new Error(`Booking ${booking.reference} was paid after it ended. Refund it in Stripe.`);
    }
    if (paid) {
      if (booking.roomTypeId === VILLA) await tellHostTools(db, now);
      await tellPhones(db, booking.roomTypeId === VILLA ? "villa-bookings" : "bookings");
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

/**
 * Payments are only written down one by one for the hotel. The villa is paid at once or in two
 * halves, and the second one is in `later_payments`.
 */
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
  const all = sql`(${bookings.id} = ${id} or ${bookings.groupId} = ${id})`;
  await db.batch([
    db
      .update(bookings)
      .set({ status, name: "", email: "", phone: "", note: "" })
      .where(and(all, eq(bookings.status, "held"))),
    db.delete(bookingNights).where(
      sql`${bookingNights.bookingId} in (select ${bookings.id} from ${bookings} where ${all}
        and ${bookings.status} not in ('held', 'confirmed', 'closed'))`,
    ),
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

/** Frees the rooms that staff kept for someone who has not booked in time. */
export async function releaseHolds(db: Db, now = new Date()): Promise<void> {
  await db.batch([
    db
      .update(bookings)
      .set({ status: "released" })
      .where(and(eq(bookings.status, "on-hold"), lte(bookings.heldUntil, now))),
    db.delete(bookingNights).where(
      sql`${bookingNights.bookingId} in (select ${bookings.id} from ${bookings}
        where ${bookings.status} = 'released')`,
    ),
  ]);
}

/** Settles bookings that nobody paid for in time. Stripe normally tells us, so this is a safety net. */
export async function releaseOldHolds(services: Services, now = new Date()): Promise<void> {
  await releaseHolds(services.db, now);
  const old = await services.db
    .selectDistinct({ id: sql<string>`coalesce(${bookings.groupId}, ${bookings.id})` })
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
  const [booking] = await readGroup(services.db, id);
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
  desk: { who: string; method: Method; byGuest?: boolean; noShow?: boolean; unpaid?: boolean } = {
    who: "",
    method: "card machine",
  },
  now = new Date(),
): Promise<{ byHand: number } | null> {
  const booking = await readBooking(db, id);
  if (booking?.status !== "confirmed" || booking.arrivedAt) return null;
  if (refundCents < 0 || refundCents > booking.paidCents) return null;

  let cards: CardRefund[] = [];
  if (booking.stripePayment && refundCents > 0) {
    if (!stripe) return null;
    cards = await refundCards({ db, stripe }, booking, refundCents, `refund-${id}`);
  }
  const byCard = sumOf(cards);
  const byHand = Math.max(refundCents - byCard, 0);
  const back = (method: Method, cents: number, stripePayment: string | null = null) =>
    paymentRow(
      db,
      {
        bookingId: id,
        bill: 1,
        cents: -cents,
        method,
        who: desk.who,
        stripePayment,
      },
      sql`${cents} > 0 and ${hotelBookingIs(id, "confirmed")}`,
      now,
    );
  await db.batch([
    back(desk.method, byHand),
    ...cards.map((c) => back("stripe", c.cents, c.stripePayment)),
    ...(desk.byGuest ? [cancelledRows(db, id, now)] : []),
    ...(desk.unpaid ? [endedRows(db, id, now)] : []),
    db
      .update(bookings)
      .set({
        status: "cancelled",
        refundedCents: byCard + byHand,
        ...(desk.noShow ? { noShowAt: now } : {}),
      })
      .where(and(eq(bookings.id, id), eq(bookings.status, "confirmed"))),
    freeNights(db, id),
    // Who was coming is of no use any more, and there can be passport numbers in it.
    db.delete(stayGuests).where(
      and(
        eq(stayGuests.bookingId, id),
        sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id} and ${bookings.status} = 'cancelled')`,
      ),
    ),
  ]);
  if (booking.roomTypeId === VILLA) await tellHostTools(db, now);
  return { byHand };
}

/** What is left of each payment that a guest made on the website for one booking. */
export async function cardPayments(db: Db, booking: Booking): Promise<CardRefund[]> {
  const cents = sql<number>`sum(${payments.cents})`;
  const rows = await db
    .select({ stripePayment: payments.stripePayment, cents })
    .from(payments)
    .where(and(eq(payments.bookingId, booking.id), eq(payments.method, "stripe")))
    .groupBy(payments.stripePayment);
  if (rows.length === 0 && booking.stripePayment && booking.roomTypeId === VILLA) {
    const rest = await restPayments(db, booking.id);
    const first = { stripePayment: booking.stripePayment, cents: booking.paidCents - sumOf(rest) };
    return [first, ...rest];
  }
  return rows.flatMap((r) =>
    r.stripePayment && r.cents > 0 ? [{ stripePayment: r.stripePayment, cents: r.cents }] : [],
  );
}

/** What a villa guest paid after the first half. */
export async function restPayments(db: Db, bookingId: string): Promise<CardRefund[]> {
  const rows = await db
    .select({ stripePayment: laterPayments.stripePayment, cents: laterPayments.cents })
    .from(laterPayments)
    .where(and(eq(laterPayments.bookingId, bookingId), eq(laterPayments.status, "paid")));
  return rows.flatMap(({ stripePayment, cents }) => (stripePayment ? [{ stripePayment, cents }] : []));
}

export type CardRefund = { stripePayment: string; cents: number };

/** Refunds `cents` of a booking from its card payments, one after the other. */
export async function refundCards(
  services: { db: Db; stripe: Stripe },
  booking: Booking,
  cents: number,
  key: string,
): Promise<CardRefund[]> {
  const done: CardRefund[] = [];
  let left = cents;
  for (const paid of await cardPayments(services.db, booking)) {
    if (left <= 0) break;
    const { stripePayment } = paid;
    const own = stripePayment === booking.stripePayment ? key : `${key}-${stripePayment}`;
    const back = await refundCard(services, stripePayment, Math.min(left, paid.cents), own, booking.id);
    if (back > 0) done.push({ stripePayment, cents: back });
    left -= back;
  }
  return done;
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
  bookingId: string,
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
      // One payment can be for several rooms, and this says which one the refund is for.
      { payment_intent: stripePayment, amount: missing, metadata: { booking: bookingId } },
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

/** A booking with the rooms that were booked together with it, the first one first. */
export async function readGroup(db: Db, id: string): Promise<Booking[]> {
  const booking = await readBooking(db, id);
  if (!booking?.groupId) return booking ? [booking] : [];
  const { groupId } = booking;
  const all = await db.select().from(bookings).where(eq(bookings.groupId, groupId));
  return all.sort((a, b) => Number(b.id === groupId) - Number(a.id === groupId) || (a.id < b.id ? -1 : 1));
}

/** What the guest's browser needs to pay. Null once the time to pay is over. */
export async function readClientSecret({ stripe }: Services, booking: Pick<Booking, "stripeSession">) {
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
