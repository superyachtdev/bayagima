"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useEffectEvent, type ReactNode } from "react";
import { book, type BookState } from "@/app/(site)/reserve/actions";
import { site } from "@/content/site";
import type { Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import { money, priceLines, type Quote } from "@/lib/rates";

const PROBLEMS: Record<NonNullable<BookState["problem"]>, string> = {
  form: "Please check your details, and agree to the terms.",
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
  /** A discount code that is still good. */
  code?: string;
  /** Where a villa guest types a code. Hotel guests do that before they choose a room. */
  codeField?: ReactNode;
  /** Called when the price turned out to be different from what the guest saw. */
  onNewPrice?: () => void;
};

/** The price of the chosen stay, the guest's details, and the way to the payment page. */
export function BookingForm(props: Props) {
  const { room, arrive, leave, guests, offer, price, code, codeField, onNewPrice } = props;
  const { currency } = offer.rates;
  const [state, action, pending] = useActionState(book, start);
  const router = useRouter();
  const { problem, typed } = state;

  const newPrice = useEffectEvent(() => onNewPrice?.());

  // Bring in the new price or the newly taken nights.
  useEffect(() => {
    if (problem === "price") newPrice();
    if (problem === "price" || problem === "taken" || problem === "closed") router.refresh();
  }, [state, problem, router]);

  return (
    <form action={action} className="buy">
      <dl>
        {priceLines(price, currency).map((line) => (
          <div key={line.what}>
            <dt>{line.what}</dt>
            <dd>{money(line.cents, currency)}</dd>
          </div>
        ))}
        {/* The code field below says it for a code that was typed there. */}
        {price.percentOff > 0 && !(codeField && price.discount === "offer") && (
          <div>
            <dt>
              {price.discount === "offer" && `Discount code ${code}`}
              {price.discount === "last-minute" && "Last-minute booking"}
              {price.discount === "long-stay" && "Longer stay"}
            </dt>
            <dd>{price.percentOff}% off, included</dd>
          </div>
        )}
        <div className="buy__total">
          <dt>Total</dt>
          <dd>{money(price.totalCents, currency)}</dd>
        </div>
      </dl>
      {codeField}

      <input type="hidden" name="room" value={room} />
      <input type="hidden" name="arrive" value={arrive} />
      <input type="hidden" name="leave" value={leave} />
      {guests && (
        <>
          <input type="hidden" name="adults" value={guests.adults} />
          <input type="hidden" name="children" value={guests.children} />
        </>
      )}
      <input type="hidden" name="offer" value={code ?? ""} />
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
        <span>
          I agree to these cancellation terms and the{" "}
          {/* In a new tab, so that nothing typed here is lost. */}
          <Link href="/terms" target="_blank">
            booking terms
          </Link>
        </span>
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
        Next you check everything and pay by card. Your booking is confirmed straight away. Our{" "}
        <Link href="/privacy" target="_blank">
          privacy policy
        </Link>{" "}
        says how we use your details.
      </p>
      {offer.testMode && <p className="note">Test mode: no real money is taken.</p>}
    </form>
  );
}
