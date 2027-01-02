import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Fragment } from "react";
import { cancelStay, chooseOtherDates, payRest, tellUs } from "../../actions";
import { CancelButton } from "@/components/cancel-button";
import { RefundNote } from "@/components/refund-note";
import { GuestCheckIn } from "@/components/guest-check-in";
import { GuestStay } from "@/components/guest-stay";
import { GuestMessages } from "@/components/guest-messages";
import { Sale } from "@/components/for-visitors";
import { GuestReview } from "@/components/guest-review";
import { PayForm } from "@/components/pay-form";
import { site } from "@/content/site";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { readPayBy, sendBookingEmails } from "@/lib/booking-emails";
import { readBills } from "@/lib/bills";
import { describeStay, firstPayment, nameOf, readBooking, readClientSecret, readGroup, settle } from "@/lib/bookings";
import { lastDayToCancel, longDay } from "@/lib/cancel-days";
import { leavesOn, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { readPeople } from "@/lib/front-desk";
import { canCancelAll, readRefund } from "@/lib/guest-cancel";
import { readSettings } from "@/lib/hotel-settings";
import { readFromPage } from "@/lib/inbox";
import { readRequests } from "@/lib/jobs";
import { readLater, readShares, settleLater } from "@/lib/later-payments";
import { readNews } from "@/lib/news";
import { getServices } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { money, sumOf } from "@/lib/rates";
import { readRefundState } from "@/lib/refunds";
import { readReviewOf } from "@/lib/reviews";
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

/** Someone who comes back to an older booking through an ad was not brought by that ad. */
const isNew = (bookedAt: Date) => Date.now() - bookedAt.getTime() < 2 * 24 * 3600_000;

/** Where a guest pays, and then sees that the stay is booked. */
export default async function BookingPage({
  params,
  searchParams,
}: PageProps<"/reserve/booking/[id]">) {
  const { id } = await params;
  const { cancel, pay, saved, asked, left, said, wrote } = await searchParams;
  const db = getDb();
  let booking = await readBooking(db, id);
  // A room we closed ourselves is not a booking.
  if (!booking || ["closed", "walk-in", "on-hold", "released"].includes(booking.status)) notFound();
  // Rooms that were booked together share the page of the first one.
  if (booking.groupId && booking.groupId !== id) redirect(`/reserve/booking/${booking.groupId}`);
  if (booking.groupId && booking.status === "cancelled") {
    // The first room was called off, and the page goes on for the others.
    booking = (await readGroup(db, id)).find((b) => b.status === "confirmed") ?? booking;
  }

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

  // The rest after a deposit, or a stay that staff booked and the guest pays here.
  let later = typeof pay === "string" ? await readLater(db, pay, id) : null;
  if (later?.status === "open" && services) {
    try {
      await settleLater(services, later.id);
      later = await readLater(db, later.id, id);
      booking = (await readBooking(db, id)) ?? booking;
    } catch (error) {
      console.error("Could not settle a later payment:", nameOf(error));
    }
  }

  if (booking.status === "confirmed" || booking.status === "cancelled") await sendBookingEmails(db);

  let card: { publishableKey: string; clientSecret: string } | null = null;
  const key = publishableKey();
  if (booking.status === "held" && services && key) {
    const clientSecret = await readClientSecret(services, booking).catch(() => null);
    card = clientSecret ? { publishableKey: key, clientSecret } : null;
  }

  const laterSecret =
    later?.status === "open" && services && key
      ? await readClientSecret(services, later).catch(() => null)
      : null;

  const stay = describeStay(booking);
  const group = await readGroup(db, id);
  const isVilla = booking.roomTypeId === VILLA;
  const { room } = await readRoomType(db, booking.roomTypeId);
  const rooms = await Promise.all(
    // Of rooms booked together, one can be called off at the desk while the others stand.
    group
      .filter((b) => b.id === booking.id || b.status === booking.status)
      .map(async (b) => ({
        ...b,
        roomName: b.id === booking.id ? room.name : (await readRoomType(db, b.roomTypeId)).room.name,
      })),
  );
  const standing = group.filter((b) => b.status === booking.status);
  const say = (cents: number) => money(cents, booking.currency);
  const sum = (of: (b: (typeof rooms)[number]) => number) =>
    rooms.reduce((all, b) => all + of(b), 0);
  const names = rooms.map((r) => r.roomName).join(" and ");
  const guests = sum((b) => b.adults + b.children);
  const price = sum((b) => b.totalCents + sumOf(b.chosenExtras));
  const toPayNow = sum(firstPayment);
  const paid = sum((b) => b.paidCents);
  const refunded = sum((b) => b.refundedCents);
  // Orders and extras of the stay are settled at the desk, unless there is something left before it.
  const owed =
    booking.status === "confirmed" ? sumOf(await readShares(db, standing)) : 0;
  // The second half of a villa stay is charged by itself, and a guest only pays it here if that failed.
  const failedHalf = isVilla && owed > 0 ? await readPayBy(db, booking.id) : null;
  const isComing = booking.status === "confirmed" && !isVilla && !booking.arrivedAt;
  const news = isComing ? await readNews(db, booking.email) : null;
  const getsNews = !!news?.agreedAt && !news.stoppedAt;
  const inHouse = rooms.filter((b) => b.status === "confirmed" && b.arrivedAt && !b.leftAt);
  const hasLeft = booking.status === "confirmed" && !!booking.leftAt && inHouse.length === 0;
  const settings = isComing || hasLeft || inHouse.length > 0 ? await readSettings(db) : null;
  // The code opens the room from the day they arrive, once everything is paid.
  const doors = rooms.filter(
    (b) =>
      b.status === "confirmed" &&
      b.doorCode &&
      !b.leftAt &&
      b.startsOn <= todayInSriLanka() &&
      (b.arrivedAt || owed <= 0),
  );
  const written = booking.status === "confirmed" ? await readFromPage(db, booking.id) : [];
  // Those who wrote with "Message us" find our answer here too, also for the villa.
  const talk = (settings?.guestChat && !isVilla) || written.length > 0 ? written : null;
  const review =
    hasLeft && !isVilla && settings?.askReview ? await readReviewOf(db, booking) : null;
  const during = settings
    ? await Promise.all(
        inHouse.map(async (b) => ({
          id: b.id,
          name: b.roomName,
          bill: settings.showBill ? (await readBills(db, b)).bills[0] : null,
          asked: settings.askFor.length > 0 ? await readRequests(db, b.id) : [],
        })),
      )
    : [];
  const leavesToday = inHouse.some((b) => leavesOn(b) <= todayInSriLanka());
  const checksIn =
    isComing &&
    settings !== null &&
    settings.checkInDays > 0 &&
    nightsBetween(todayInSriLanka(), booking.startsOn) <= settings.checkInDays;
  const people = checksIn
    ? await Promise.all(
        rooms
          .filter((b) => !b.arrivedAt)
          .map(async (b) => ({
            id: b.id,
            room: b.roomName,
            guests: b.adults + b.children,
            // Only the names go back to the page. Whoever has the link should not see passports.
            known: (await readPeople(db, b.id)).map((p) => p.name),
          })),
      )
    : [];
  const cancelling = booking.status === "confirmed" ? canCancelAll(group) : "no";
  const wantsToCancel = cancelling === "yes" && typeof cancel === "string";
  // Opening the page only shows the refund. Mail programs open links too.
  const refund =
    wantsToCancel && services
      ? await readRefund(services, group).catch((error) => {
          console.error("Could not read a fee:", nameOf(error));
          return null;
        })
      : null;
  const refundState =
    booking.status === "cancelled" && services
      ? await readRefundState(services, booking).catch(() => null)
      : null;
  const chooseAgain = (
    <Link href={isVilla ? "/reserve" : "/reserve/hotel"} className="go">
      Choose other dates
    </Link>
  );

  if (later && laterSecret && key) {
    return (
      <main className="res in booked">
        <div className="pay__top">
          <h1>Pay for your stay</h1>
        </div>
        <div className="pay">
          <section aria-label="Payment" className="pay__card">
            <h2>Payment</h2>
            <PayForm publishableKey={key} clientSecret={laterSecret} />
            {inTestMode() && <p className="note">Test mode: no real money is taken.</p>}
          </section>
          <section aria-label="Your stay" className="pay__stay">
            <h2>{names}</h2>
            <p>
              {stay}. Booked for {booking.name}, reference {booking.reference}.
            </p>
            <dl>
              <div>
                <dt>Paid so far</dt>
                <dd>{say(paid)}</dd>
              </div>
              <div className="pay__total">
                <dt>To pay now</dt>
                <dd>{say(later.cents)}</dd>
              </div>
            </dl>
            <Link href="?" className="ln">
              Back to my booking
            </Link>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="res in booked">
      {booking.status === "confirmed" && (
        <>
          {booking.source === "website" && isNew(booking.createdAt) && (
            // For counting which ads bring bookings.
            <Sale email={booking.email} reference={booking.reference} value={price / 100} currency={booking.currency.toUpperCase()} />
          )}
          <h1>
            {hasLeft
              ? "Thank you for staying with us"
              : inHouse.length > 0
                ? "Welcome to Bayagima"
                : "Your stay is booked"}
          </h1>
          <p>
            Thank you, {booking.name}.{" "}
            {hasLeft
              ? "We hope to see you again."
              : inHouse.length > 0
              ? `You’re staying with us until ${longDay(leavesOn(booking))}.`
              : isVilla ? `The villa is yours from ${stay}.` : `Your ${names} ${rooms.length > 1 ? "are" : "is"} booked from ${stay}.`}
            {booking.stripePayment && ` Stripe will email your receipt to ${booking.email}.`}
          </p>
          <dl>
            <Fact name="Booking reference">{booking.reference}</Fact>
            {!isVilla && <Fact name="Guests">{guests}</Fact>}
            {booking.planName && <Fact name="Rate">{booking.planName}</Fact>}
            {rooms.some((b) => b.chosenExtras.length > 0) && (
              <Fact name="Added to your stay">
                {rooms.flatMap((b) => b.chosenExtras.map((e) => e.what)).join(", ")}
              </Fact>
            )}
            <Fact name="Paid">{say(paid)}</Fact>
            {owed > 0 && (
              <Fact name={isVilla ? "Second half" : "Still to pay"}>
                {say(owed)}
                {isVilla && !failedHalf && `, charged to the same card on ${longDay(booking.balanceOn!)}`}
                {!isVilla &&
                  !booking.arrivedAt &&
                  (booking.balanceOn
                    ? `. Please pay it by ${longDay(booking.balanceOn)}`
                    : ". You can also pay it at the hotel")}
              </Fact>
            )}
            {doors.length > 0 && (
              <Fact name={doors.length > 1 ? "Door codes" : "Door code"}>
                {doors
                  .map((b) => (doors.length > 1 ? `${b.roomName}: ${b.doorCode}` : b.doorCode))
                  .join(", ")}
              </Fact>
            )}
            {isVilla && <Fact name="Address">{site.address}</Fact>}
            {booking.terms && <Fact name="Cancellation">{booking.terms}</Fact>}
          </dl>
          <p>
            Questions, or something to change? Email{" "}
            <a href={`mailto:${site.email}?subject=Booking ${booking.reference}`}>{site.email}</a>{" "}
            or call {site.phone.label}. Please keep the link to this page.
          </p>
          {failedHalf && !later && (
            <p role="alert">
              We couldn’t charge the second half to your card. Please pay it here by{" "}
              {longDay(failedHalf.day)}, with the same card or another one. If it is still unpaid
              after that day, we cancel your booking and keep the first half.
            </p>
          )}
          {later?.status === "paid" && <p role="status">Thank you. We have your payment.</p>}
          {later?.status === "ended" && (
            <p role="alert">That payment didn’t go through, so nothing was charged. Please try again.</p>
          )}
          {pay === "failed" && (
            <p role="alert">We can’t show the card form right now. Please try again soon.</p>
          )}
          {owed >= 50 && (!isVilla || failedHalf) && services && key && (
            <form action={payRest}>
              <input type="hidden" name="id" value={id} />
              <button className="go">Pay {say(owed)} by card</button>
            </form>
          )}
          {during.length > 0 && settings && (
            <GuestStay
              id={id}
              rooms={during}
              choices={settings.askFor}
              leaving={!settings.leaveOnline || !leavesToday ? null : owed > 0 ? "owing" : "ready"}
              say={say}
              asked={typeof asked === "string" ? asked === "1" : undefined}
              left={typeof left === "string" ? left === "1" : undefined}
            />
          )}
          {talk && (
            <GuestMessages
              id={booking.id}
              list={talk}
              sent={typeof wrote === "string" ? wrote === "1" : undefined}
            />
          )}
          {review && (review.mine || review.canWrite) && (
            <GuestReview
              id={booking.id}
              mine={review.mine}
              link={settings!.reviewLink}
              failed={said === "0"}
            />
          )}
          {people.length > 0 && <GuestCheckIn id={id} rooms={people} saved={saved === "1"} />}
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
                    paid, less Stripe’s processing fee. You see the exact amount first.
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
                        <Fact name="You paid">{say(paid)}</Fact>
                        <Fact name="Processing fee">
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
              <RefundNote
                startsOn={booking.startsOn}
                cancelDays={booking.cancelDays}
                terms={booking.terms}
                today={todayInSriLanka()}
              />
              {card ? (
                <PayForm {...card} keepsCard={isVilla && toPayNow < price} />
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
              <h2>{isVilla ? "The Villa" : names}</h2>
              <p>
                {stay}
                {!isVilla && `, ${guests} ${guests === 1 ? "guest" : "guests"}`}
                . Booked for {booking.name}.
              </p>
              <dl>
                {rooms.map((b) => (
                  <Fragment key={b.id}>
                    {(rooms.length > 1 || b.planName) && (
                      <div>
                        <dt>
                          <b>{[rooms.length > 1 && b.roomName, b.planName].filter(Boolean).join(", ")}</b>
                        </dt>
                      </div>
                    )}
                    {[...b.priceLines, ...b.chosenExtras].map((line) => (
                      <div key={line.what}>
                        <dt>{line.what}</dt>
                        <dd>{say(line.cents)}</dd>
                      </div>
                    ))}
                  </Fragment>
                ))}
                {toPayNow < price && (
                  <div>
                    <dt>Total</dt>
                    <dd>{say(price)}</dd>
                  </div>
                )}
                <div className="pay__total">
                  <dt>
                    {toPayNow === price ? "Total to pay now" : isVilla ? "Half to pay now" : "Deposit to pay now"}
                  </dt>
                  <dd>{say(toPayNow)}</dd>
                </div>
                {toPayNow < price && (
                  <div>
                    <dt>
                      {isVilla
                        ? `Charged to the same card on ${longDay(booking.balanceOn!)}`
                        : `The rest, ${booking.balanceOn ? `by ${longDay(booking.balanceOn)}` : "at the hotel"}`}
                    </dt>
                    <dd>{say(price - toPayNow)}</dd>
                  </div>
                )}
              </dl>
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
            {refunded > 0 && refundState !== "failed" && ` Your refund is ${say(refunded)}.`}
            {refundState === "sent" && " We have sent it to your card. Banks can take a week or two to show it."}
            {refundState === "waiting" &&
              " Stripe, our payment company, is still processing it. This page tells you when it has been sent."}
          </p>
          {refundState === "failed" && (
            <p role="alert">
              Your refund of {say(refunded)} did not go through.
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
