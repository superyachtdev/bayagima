"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { book, type BookState } from "@/app/(site)/reserve/actions";
import { site } from "@/content/site";
import type { Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import { countNights, money, type Quote } from "@/lib/rates";

const PROBLEMS: Record<NonNullable<BookState["problem"]>, string> = {
  form: "Please check your details, and agree to the cancellation terms.",
  taken: "Sorry, some of those nights have just been booked. Please choose other dates.",
  price: "The price changed while this page was open. Please check the new total above.",
  dates: "Sorry, we can’t take a booking for those dates. Please choose others.",
  unsure: "We can’t check our calendar right now. Please try again in a few minutes.",
  closed: "Sorry, we can’t take bookings here right now.",
  busy: "That was a lot of tries. Please wait a minute and try again.",
  failed: `Sorry, that didn’t work, and you haven’t paid anything. Please try again, or email ${site.email}.`,
};

const start: BookState = { typed: { name: "", email: "", phone: "", note: "" } };

type Props = {
  /** The room type. */
  room: string;
  arrive: Day;
  leave: Day;
  /** Only for hotel rooms. The villa is rented whole, whatever the size of the group. */
  guests?: { adults: number; children: number };
  offer: Offer;
  price: Quote;
  /** An offer code that is still good. */
  code?: string;
};

/** The price of the chosen stay, the guest's details, and the way to Stripe's payment page. */
export function BookingForm({ room, arrive, leave, guests, offer, price, code }: Props) {
  const { currency } = offer.rates;
  const [state, action, pending] = useActionState(book, start);
  const router = useRouter();
  const { problem, typed } = state;

  // Bring in the new price or the newly taken nights.
  useEffect(() => {
    if (problem === "price" || problem === "taken" || problem === "closed") router.refresh();
  }, [state, problem, router]);

  return (
    <form action={action} className="buy">
      <dl>
        {price.lines.map((line) => (
          <div key={line.nightlyCents}>
            <dt>
              {countNights(line.nights)} at {money(line.nightlyCents, currency)}
            </dt>
            <dd>{money(line.nights * line.nightlyCents, currency)}</dd>
          </div>
        ))}
        {price.percentOff > 0 && (
          <div>
            <dt>{price.isOffer ? `Offer ${code}` : "Longer stay"}</dt>
            <dd>{price.percentOff}% off, included</dd>
          </div>
        )}
        {price.cleaningCents > 0 && (
          <div>
            <dt>Cleaning</dt>
            <dd>{money(price.cleaningCents, currency)}</dd>
          </div>
        )}
        <div className="buy__total">
          <dt>Total</dt>
          <dd>{money(price.totalCents, currency)}</dd>
        </div>
      </dl>

      <input type="hidden" name="room" value={room} />
      <input type="hidden" name="arrive" value={arrive} />
      <input type="hidden" name="leave" value={leave} />
      {guests && (
        <>
          <input type="hidden" name="adults" value={guests.adults} />
          <input type="hidden" name="children" value={guests.children} />
          <input type="hidden" name="offer" value={code ?? ""} />
        </>
      )}
      <input type="hidden" name="total" value={price.totalCents} />
      <div className="trap" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" aria-label="Leave this empty" />
      </div>

      <label>
        Full name
        <input name="name" autoComplete="name" required maxLength={120} defaultValue={typed.name} />
      </label>
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          defaultValue={typed.email}
        />
      </label>
      <label>
        Phone
        <input
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          minLength={5}
          maxLength={40}
          defaultValue={typed.phone}
        />
      </label>
      <label>
        Anything we should know? (optional)
        <textarea name="note" rows={2} maxLength={1000} defaultValue={typed.note} />
      </label>
      <p className="buy__terms">{offer.terms}</p>
      <label className="buy__agree">
        <input type="checkbox" name="agree" required />
        <span>I agree to these cancellation terms</span>
      </label>
      {guests && (
        <label className="buy__agree">
          <input type="checkbox" name="news" />
          <span>Email me news and offers from {site.name} now and then (optional)</span>
        </label>
      )}
      {problem && !pending && <p role="alert">{PROBLEMS[problem]}</p>}
      <button className="go" disabled={pending}>
        {pending ? "One moment…" : "Continue to payment"}
      </button>
      <p className="note">
        You’ll pay by card on Stripe’s secure page. Your booking is confirmed straight away.
      </p>
      {offer.testMode && <p className="note">Test mode: no real money is taken.</p>}
    </form>
  );
}
