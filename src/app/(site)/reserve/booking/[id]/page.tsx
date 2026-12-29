import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelStay, chooseOtherDates, tellUs } from "../../actions";
import { CancelButton } from "@/components/cancel-button";
import { PayForm } from "@/components/pay-form";
import { site } from "@/content/site";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { sendBookingEmails } from "@/lib/booking-emails";
import { describePrice, describeStay, nameOf, readBooking, readClientSecret, settle } from "@/lib/bookings";
import { cancelUntil, lastDayToCancel, longDay } from "@/lib/cancel-days";
import { todayInSriLanka } from "@/lib/dates";
import { canCancel, readRefund } from "@/lib/guest-cancel";
import { readNews } from "@/lib/news";
import { getServices } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { readRefundState } from "@/lib/refunds";
import { inTestMode, publishableKey } from "@/lib/stripe";
import pool from "@/photos/pool-and-house-wide.webp";

export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false },
  // The address is private to the guest, so other sites should not see it.
  referrer: "no-referrer",
};

/** Why cancelling did not work, when `cancelStay` sends the guest back here. */
const PROBLEMS: Record<string, string> = {
  busy: "Too many tries in a short time. Your booking still stands. Please wait a minute and try again.",
  changed: "The refund has changed, so nothing was cancelled yet. Please check it below.",
  failed: "The refund didn’t go through, so your booking still stands. Please try again, or email or call us.",
};

/** Where a guest pays, and then sees that the stay is booked. */
export default async function BookingPage({
  params,
  searchParams,
}: PageProps<"/reserve/booking/[id]">) {
  const { id } = await params;
  const { cancel } = await searchParams;
  const db = getDb();
  let booking = await readBooking(db, id);
  // A room we closed ourselves is not a booking.
  if (!booking || ["closed", "walk-in"].includes(booking.status)) notFound();

  const services = getServices();
  if (booking.status === "held" && services) {
    try {
      // Guests often arrive here before Stripe's message does.
      await settle(services, id);
      booking = (await readBooking(db, id)) ?? booking;
    } catch (error) {
      console.error("Could not settle a booking:", nameOf(error));
    }
  }

  if (booking.status === "confirmed" || booking.status === "cancelled") await sendBookingEmails(db);

  let card: { publishableKey: string; clientSecret: string } | null = null;
  const key = publishableKey();
  if (booking.status === "held" && services && key) {
    const clientSecret = await readClientSecret(services, booking).catch(() => null);
    card = clientSecret ? { publishableKey: key, clientSecret } : null;
  }

  const stay = describeStay(booking);
  const total = describePrice(booking);
  const isVilla = booking.roomTypeId === VILLA;
  const { room } = await readRoomType(db, booking.roomTypeId);
  const owed = booking.totalCents - booking.paidCents;
  const isComing = booking.status === "confirmed" && !isVilla && !booking.arrivedAt;
  const news = isComing ? await readNews(db, booking.email) : null;
  const getsNews = !!news?.agreedAt && !news.stoppedAt;
  const cancelling = canCancel(booking);
  const wantsToCancel = cancelling === "yes" && typeof cancel === "string";
  // Opening the page only shows the refund. Mail programs open links too.
  const refund =
    wantsToCancel && services
      ? await readRefund(services.stripe, booking).catch((error) => {
          console.error("Could not read a fee:", nameOf(error));
          return null;
        })
      : null;
  const refundState =
    booking.status === "cancelled" && services
      ? await readRefundState(services.stripe, booking).catch(() => null)
      : null;
  const chooseAgain = (
    <Link href={isVilla ? "/reserve" : "/reserve/hotel"} className="go">
      Choose other dates
    </Link>
  );

  return (
    <main className="res in booked">
      {booking.status === "confirmed" && (
        <>
          <h1>Your stay is booked</h1>
          <p>
            Thank you, {booking.name}.{" "}
            {isVilla ? `The villa is yours from ${stay}.` : `Your ${room.name} is booked from ${stay}.`}
            {booking.stripePayment && ` Stripe will email your receipt to ${booking.email}.`}
          </p>
          <dl>
            <Fact name="Booking reference">{booking.reference}</Fact>
            {!isVilla && <Fact name="Guests">{booking.adults + booking.children}</Fact>}
            <Fact name="Paid">{money(booking.paidCents, booking.currency)}</Fact>
            {owed > 0 && <Fact name="Still to pay">{money(owed, booking.currency)}</Fact>}
            {isVilla && <Fact name="Address">{site.address}</Fact>}
            {booking.terms && <Fact name="Cancellation">{booking.terms}</Fact>}
          </dl>
          <p>
            Questions, or something to change? Email{" "}
            <a href={`mailto:${site.email}?subject=Booking ${booking.reference}`}>{site.email}</a>{" "}
            or call {site.phone.label}. Please keep the link to this page.
          </p>
          {cancelling !== "no" && (
            <section id="cancel" className="booked__cancel">
              <h2>Cancel this booking</h2>
              {cancelling === "late" && (
                <>
                  <p>
                    The last day to cancel here was {longDay(lastDayToCancel(booking)!)},{" "}
                    {booking.cancelDays} days before check-in. If you can’t come, please email or call
                    us.
                  </p>
                  <button className="go" disabled>
                    Cancel my booking
                  </button>
                </>
              )}
              {cancelling === "yes" && !wantsToCancel && (
                <>
                  <p>
                    You can cancel here until {longDay(lastDayToCancel(booking)!)}. We refund what you
                    paid, less the card payment fee. You see the exact amount first.
                  </p>
                  <Link href="?cancel=ask#cancel" className="go" scroll={false} prefetch={false}>
                    Cancel my booking
                  </Link>
                </>
              )}
              {wantsToCancel && (
                <>
                  {Object.hasOwn(PROBLEMS, cancel) && <p role="alert">{PROBLEMS[cancel]}</p>}
                  {refund ? (
                    <>
                      <dl>
                        <Fact name="You paid">{money(booking.paidCents, booking.currency)}</Fact>
                        <Fact name="Card payment fee">
                          {money(refund.feeCents, booking.currency)}, which Stripe charged us and does
                          not give back
                        </Fact>
                        <Fact name="Your refund">
                          <strong>{money(refund.refundCents, booking.currency)}</strong>
                        </Fact>
                      </dl>
                      <p>
                        The refund goes to the card you paid with. Once you cancel, other guests can
                        book your dates.
                      </p>
                      <form action={cancelStay}>
                        <input type="hidden" name="id" value={id} />
                        <input type="hidden" name="refund" value={refund.refundCents} />
                        <CancelButton>
                          Cancel and refund {money(refund.refundCents, booking.currency)}
                        </CancelButton>
                        <Link href="?" className="ln" scroll={false}>
                          Keep my booking
                        </Link>
                      </form>
                    </>
                  ) : (
                    <p role="alert">
                      We can’t work out your refund right now, so nothing was cancelled. Please try
                      again in an hour, or email or call us.
                    </p>
                  )}
                </>
              )}
            </section>
          )}
          {isComing && (
            <form action={tellUs} className="booked__tell">
              <h2>Before you arrive</h2>
              <input type="hidden" name="id" value={id} />
              <label>
                When do you expect to arrive? A time or a flight number is fine
                <input name="arrivalTime" maxLength={120} defaultValue={booking.arrivalTime} />
              </label>
              {!getsNews && booking.email && (
                <label className="buy__agree">
                  <input type="checkbox" name="news" />
                  <span>Email me news and offers from {site.name} now and then (optional)</span>
                </label>
              )}
              <button className="go">Save</button>
              {booking.arrivalTime && <p role="status">We’ve noted: {booking.arrivalTime}</p>}
            </form>
          )}
        </>
      )}
      {booking.status === "held" && (
        <>
          {/* The photos are all of the villa, so the hotel's page goes without. */}
          <div className={isVilla ? "pay__top pay__top--photo" : "pay__top"}>
            {isVilla && <Image src={pool} alt="" preload sizes="100vw" />}
            <h1>Check your stay and pay</h1>
          </div>
          <div className="pay">
            <section aria-label="Payment" className="pay__card">
              <h2>Payment</h2>
              {card ? (
                <PayForm {...card} />
              ) : (
                <p role="alert">
                  If you’ve just paid, open this page again in a minute. If not, we can’t show the
                  card form right now. Please try again soon, or email{" "}
                  <a href={`mailto:${site.email}?subject=Booking ${booking.reference}`}>{site.email}</a>.
                </p>
              )}
              {inTestMode() && <p className="note">Test mode: no real money is taken.</p>}
            </section>
            <section aria-label="Your stay" className="pay__stay">
              <h2>{isVilla ? "The Villa" : room.name}</h2>
              <p>
                {stay}
                {!isVilla && `, ${booking.adults + booking.children} ${booking.adults + booking.children === 1 ? "guest" : "guests"}`}
                . Booked for {booking.name}.
              </p>
              <dl>
                {booking.priceLines.map((line) => (
                  <div key={line.what}>
                    <dt>{line.what}</dt>
                    <dd>{money(line.cents, booking.currency)}</dd>
                  </div>
                ))}
                <div className="pay__total">
                  <dt>Total to pay now</dt>
                  <dd>{total}</dd>
                </div>
              </dl>
              {booking.terms && <p className="pay__terms">{booking.terms}</p>}
              {booking.cancelDays !== null && (
                <p className="pay__terms">{cancelUntil(booking, todayInSriLanka())}</p>
              )}
              <p className="note">
                We’re keeping these dates for you until{" "}
                {booking.heldUntil.toLocaleString("en-GB", {
                  timeZone: "Asia/Colombo",
                  weekday: "long",
                  hour: "numeric",
                  minute: "2-digit",
                })}{" "}
                Sri Lanka time.
              </p>
              <form action={chooseOtherDates}>
                <input type="hidden" name="id" value={id} />
                <button className="ln">Choose other dates</button>
              </form>
            </section>
          </div>
        </>
      )}
      {booking.status === "clashed" && (
        <>
          <h1>Those dates have just gone</h1>
          <p>
            Someone booked {stay} on Airbnb while you were paying. We haven’t charged your card. If
            your bank shows the amount as pending, it will disappear by itself.
          </p>
          {chooseAgain}
        </>
      )}
      {booking.status === "expired" && (
        <>
          <h1>This booking wasn’t finished</h1>
          <p>We didn’t receive a payment for {stay}, so the dates are open again.</p>
          {chooseAgain}
        </>
      )}
      {booking.status === "cancelled" && (
        <>
          <h1>This booking was cancelled</h1>
          <p>
            Your stay from {stay} was cancelled.
            {booking.refundedCents > 0 &&
              refundState !== "failed" &&
              ` Your refund is ${money(booking.refundedCents, booking.currency)}.`}
            {refundState === "sent" && " We have sent it to your card. Banks can take a week or two to show it."}
            {refundState === "waiting" &&
              " Stripe, our payment company, is still processing it. This page tells you when it has been sent."}
          </p>
          {refundState === "failed" && (
            <p role="alert">
              Your refund of {money(booking.refundedCents, booking.currency)} did not go through.
              Please email <a href={`mailto:${site.email}?subject=Booking ${booking.reference}`}>{site.email}</a>{" "}
              or call {site.phone.label}, so that we can pay you in another way.
            </p>
          )}
          {chooseAgain}
        </>
      )}
    </main>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}
