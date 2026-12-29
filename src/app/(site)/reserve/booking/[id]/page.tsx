import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { chooseOtherDates, pay, tellUs } from "../../actions";
import { site } from "@/content/site";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { sendBookingEmails } from "@/lib/booking-emails";
import { describePrice, describeStay, nameOf, readBooking, settle } from "@/lib/bookings";
import { readNews } from "@/lib/news";
import { getServices } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";

export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false },
  // The address is private to the guest, so other sites should not see it.
  referrer: "no-referrer",
};

/** Where Stripe sends the guest back to, whether they paid or not. */
export default async function BookingPage({ params }: PageProps<"/reserve/booking/[id]">) {
  const { id } = await params;
  const db = getDb();
  let booking = await readBooking(db, id);
  // A room we closed ourselves is not a booking.
  if (!booking || booking.status === "closed") notFound();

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

  if (booking.status === "confirmed") await sendBookingEmails(db);

  const stay = describeStay(booking);
  const total = describePrice(booking);
  const isVilla = booking.roomTypeId === VILLA;
  const { room } = await readRoomType(db, booking.roomTypeId);
  const owed = booking.totalCents - booking.paidCents;
  const isComing = booking.status === "confirmed" && !isVilla && !booking.arrivedAt;
  const news = isComing ? await readNews(db, booking.email) : null;
  const getsNews = !!news?.agreedAt && !news.stoppedAt;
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
          <h1>Not paid yet</h1>
          <p>
            We’re keeping {isVilla ? "the villa" : `a ${room.name}`} for you from {stay}, until{" "}
            {booking.heldUntil.toLocaleString("en-GB", {
              timeZone: "Asia/Colombo",
              weekday: "long",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            Sri Lanka time. The total is {total}. If you’ve just paid, open this page again in a
            minute.
          </p>
          {booking.terms && <p>By paying, you agree to these cancellation terms: {booking.terms}</p>}
          <p>
            {!isVilla &&
              `${booking.adults + booking.children} ${booking.adults + booking.children === 1 ? "guest" : "guests"}. `}
            Booked for {booking.name}.
          </p>
          <form action={pay}>
            <input type="hidden" name="id" value={id} />
            <button className="go">Continue to payment</button>
            <button className="ln" formAction={chooseOtherDates}>
              Choose other dates
            </button>
          </form>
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
              ` We refunded ${money(booking.refundedCents, booking.currency)}.${booking.stripePayment ? " Banks can take a week or two to show it." : ""}`}
          </p>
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
