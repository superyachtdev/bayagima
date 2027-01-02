import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Email, WhoWeAre } from "@/components/legal";
import { villa } from "@/content/site";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { nameOf } from "@/lib/bookings";
import { readRoomType } from "@/lib/rate-store";

export const metadata: Metadata = {
  title: "Booking terms",
  description: "The terms for booking the villa or a hotel room directly with us.",
};

export default function TermsPage() {
  return (
    <main className="res in legal">
      <h1>Booking terms</h1>
      <p>Last updated 2 January 2027.</p>
      <p>
        These terms are for stays you book on this website, at the villa or at the hotel. If you
        book the villa on{" "}
        <a href={villa.airbnb} target="_blank" rel="noopener">
          Airbnb
        </a>
        , Airbnb’s terms and the cancellation policy shown there apply instead.
      </p>
      <WhoWeAre />

      <h2>Your booking</h2>
      <ul>
        <li>You must be 18 or older to book.</li>
        <li>
          Your booking is confirmed when the payment has gone through and the page says that your
          stay is booked. We also email you.
        </li>
        <li>
          We keep your dates for a short time while you pay. The payment page says until when. If
          you don’t pay by then, they are open to others again.
        </li>
        <li>
          The villa is also on Airbnb. If someone books your dates there while you are paying, we
          don’t charge you.
        </li>
        <li>Please check your dates and your email address. If something is wrong, tell us soon.</li>
      </ul>

      <h2>Prices and payment</h2>
      <ul>
        <li>
          Prices are in US dollars. You see the full price before you pay, with any fees on their
          own lines.
        </li>
        <li>
          You pay by card when you book, and Stripe handles the payment. For the villa you pay
          the full amount, or half if you book early enough. Stripe then keeps your card, and we
          charge the other half to it on the day you saw before you paid. If that fails and the
          other half stays unpaid for two days, we cancel your booking and keep the first half. The hotel may ask for a deposit. You then see before you pay how much it is,
          and when the rest is due.
        </li>
        <li>
          Your bank may add its own fee or exchange rate, which we don’t control and can’t refund.
        </li>
        <li>
          Discounts don’t add up. If more than one fits your stay, you get the largest. A discount
          code only works until it ends, and not for bookings you already made.
        </li>
        <li>Anything extra you order during your stay is not in the price, unless we say so.</li>
      </ul>

      <h2>If you cancel</h2>
      <p>
        The cancellation terms you see before you pay are the ones for your booking, even if we
        change them later. They are also in your confirmation email.
      </p>
      <Suspense fallback={null}>
        <VillaTerms />
      </Suspense>
      <p>The hotel can have different ones. You see them when you choose a room.</p>
      <p>
        Because you book fixed dates, there is no extra cooling-off period. We suggest travel
        insurance that covers cancelling.
      </p>

      <h2>If we cancel</h2>
      <p>
        If we have to cancel your stay, whatever the reason, we refund everything you paid us for
        it. That does not count for a second half that you didn’t pay, see above.
      </p>

      <h2>During your stay</h2>
      <ul>
        <li>The villa sleeps up to 12. Please ask us first about more guests, a party or an event.</li>
        <li>An adult must watch children near the pool.</li>
        <li>
          Please take care of the place. If you or your guests break or damage something, beyond
          normal wear, we may ask you to pay what it costs to repair or replace.
        </li>
        <li>
          Please be considerate of our staff and neighbours, and follow the law. If someone puts
          others in danger, we can ask them to leave.
        </li>
        <li>
          Visas and travel papers are up to you. The hotel asks for everyone’s passport at check-in.
        </li>
      </ul>

      <h2>What we are responsible for</h2>
      <p>
        If we don’t keep to these terms, or are careless, we are responsible for the loss that
        causes you, as far as it could be expected. We are not responsible for things we can’t
        control, such as storms, strikes, public power cuts or cancelled flights, or for services
        you arrange with others.
      </p>
      <p>
        Nothing here limits our responsibility for death or injury that we cause, for fraud, or any
        right that the law gives you and that can’t be signed away.
      </p>

      <h2>If something is wrong</h2>
      <p>
        Please tell our staff straight away, so we can put it right while you’re here. You can also
        email <Email />.
      </p>

      <h2>Your details</h2>
      <p>
        Our <Link href="/privacy">privacy policy</Link> says what we do with them.
      </p>

      <h2>Changes</h2>
      <p>
        We may change these terms. The ones on this page on the day you book are the ones for your
        stay.
      </p>
    </main>
  );
}

/** Straight from the backend, so this page never says something else than the payment page. */
async function VillaTerms() {
  await connection();
  let terms = "";
  try {
    terms = (await readRoomType(getDb(), VILLA)).room.terms;
  } catch (error) {
    console.error("Could not read the villa’s terms:", nameOf(error));
  }
  if (!terms) return <p>For the villa, you see them when you choose your dates.</p>;
  return (
    <>
      <p>For the villa, they are now:</p>
      <blockquote>
        <p className="buy__terms">{terms}</p>
      </blockquote>
    </>
  );
}
