"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useActionState, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { book, type BookState } from "@/app/(site)/reserve/actions";
import { count, useFromAd } from "./count-visit";
import { RefundNote } from "./refund-note";
import { secured } from "./secured";
import { site } from "@/content/site";
import type { Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import {
  depositOf,
  halfRule,
  halfTerms,
  money,
  PAY_DAYS,
  plainDay,
  priceLines,
  sumOf,
  type ChosenExtra,
  type Party,
  type Plan,
  type PriceLine,
  type Quote,
} from "@/lib/rates";

const PROBLEMS: Record<NonNullable<BookState["problem"]>, string> = {
  form: "Please check your details, and agree to the terms.",
  taken: "Sorry, some of those nights have just been booked. Please choose other dates.",
  price: "The price changed while this page was open. Please check the new total above.",
  dates: "Sorry, we can’t take a booking for those dates. Please choose others.",
  unsure: "We can’t check our calendar right now. Please try again in a few minutes.",
  closed: "Sorry, we can’t take bookings here right now.",
  busy: "That was a lot of tries. Please wait a minute and try again.",
  half: "For these dates you can only pay in full now. Please check the total and try again.",
  failed: `Sorry, that didn’t work, and you haven’t paid anything. Please try again, or email ${site.email}.`,
};

const start: BookState = { typed: { name: "", email: "", phone: "", note: "" } };

type Props = {
  /** The room type. */
  room: string;
  arrive: Day;
  leave: Day;
  today: Day;
  /** Only for hotel rooms. The villa is rented whole, whatever the size of the group. */
  guests?: { adults: number; children: number };
  offer: Offer;
  price: Quote;
  /** A discount code that is still good. */
  code?: string;
  /** Where a villa guest types a code. Hotel guests do that before they choose a room. */
  codeField?: ReactNode;
  /** What a hotel guest chose: rooms, a rate and extras. */
  choice?: {
    rooms: { name: string; party: Party; price: Quote }[];
    plan: Plan | null;
    extras: ChosenExtra[];
    deposit: { cents: number; balanceOn: Day | null } | null;
  };
  /** Called when the price turned out to be different from what the guest saw. */
  onNewPrice?: () => void;
};

/** The price of the chosen stay, the guest's details, and the way to the payment page. */
export function BookingForm(props: Props) {
  const { room, arrive, leave, today, guests, offer, price, code, codeField, choice, onNewPrice } = props;
  const { currency } = offer.rates;
  const [state, action, pending] = useActionState(book, start);
  const router = useRouter();
  const fromAd = useFromAd();
  const { problem, typed } = state;
  const rooms = choice?.rooms ?? [];
  const totalCents =
    rooms.length > 0
      ? rooms.reduce((sum, r) => sum + r.price.totalCents, 0) + sumOf(choice!.extras)
      : price.totalCents;
  const deposit = choice?.deposit;
  const [wantsHalf, setWantsHalf] = useState(true);
  // Only for the villa, and only while the guest could still cancel.
  const half = choice ? null : depositOf(totalCents, halfRule(offer.cancelDays), arrive, today);
  const paysHalf = half !== null && wantsHalf;
  const restCents = totalCents - (half?.cents ?? 0);

  const newPrice = useEffectEvent(() => onNewPrice?.());

  // Bring in the new price or the newly taken nights.
  useEffect(() => {
    if (problem === "price") newPrice();
    if (problem === "price" || problem === "taken" || problem === "closed" || problem === "half") router.refresh();
  }, [state, problem, router]);

  return (
    <form
      action={action}
      className="buy"
      onChange={({ target }) => {
        // Typing a discount code is not yet filling in the form.
        const { name } = target as unknown as HTMLInputElement;
        if (["name", "email", "phone"].includes(name)) count(room === "villa" ? "villa" : "hotel", "details");
      }}
    >
      <dl>
        {rooms.length > 1
          ? rooms.map(({ name, party, price }, i) => (
              <Fragment key={i}>
                <div className="buy__room">
                  <dt>{name}</dt>
                  <dd>{sayParty(party)}</dd>
                </div>
                <Lines lines={priceLines(price, currency)} currency={currency} />
              </Fragment>
            ))
          : <Lines lines={priceLines(price, currency)} currency={currency} />}
        <Lines lines={choice?.extras ?? []} currency={currency} />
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
          <dd>{money(totalCents, currency)}</dd>
        </div>
        {deposit && (
          <>
            <div>
              <dt>To pay now</dt>
              <dd>{money(deposit.cents, currency)}</dd>
            </div>
            <div>
              <dt>
                The rest,{" "}
                {deposit.balanceOn
                  ? `by ${plainDay(deposit.balanceOn)}`
                  : "at the hotel"}
              </dt>
              <dd>{money(totalCents - deposit.cents, currency)}</dd>
            </div>
          </>
        )}
      </dl>
      {codeField}
      <RefundNote
        startsOn={arrive}
        cancelDays={choice?.plan?.terms ? choice.plan.cancelDays : offer.cancelDays}
        terms={
          paysHalf
            ? `${offer.terms}\n\n${halfTerms(restCents, currency, half.balanceOn!)}`
            : choice?.plan?.terms || offer.terms
        }
        today={today}
      />
      {half && (
        <fieldset className="split">
          {/* After a failed try React resets the form to its defaults, so those follow the choice. */}
          <input type="hidden" name="pay" value={paysHalf ? "half" : ""} />
          <legend>How would you like to pay?</legend>
          <label>
            <input
              type="radio"
              name="split"
              defaultChecked={wantsHalf}
              onChange={() => setWantsHalf(true)}
            />
            <span>
              <strong>Half now: {money(half.cents, currency)}</strong>
              The other half is charged to the same card on {plainDay(half.balanceOn!)}. If it
              stays unpaid for {PAY_DAYS} days, we cancel the booking and keep the first half.
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="split"
              defaultChecked={!wantsHalf}
              onChange={() => setWantsHalf(false)}
            />
            <span>
              <strong>All now: {money(totalCents, currency)}</strong>
            </span>
          </label>
        </fieldset>
      )}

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
      <input type="hidden" name="total" value={totalCents} />
      {fromAd && <input type="hidden" name="ad" value="1" />}
      {choice && (
        <>
          <input type="hidden" name="plan" value={choice.plan?.id ?? ""} />
          <input type="hidden" name="extras" value={choice.extras.map((e) => e.id).join(",")} />
        </>
      )}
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
      <label className="buy__agree">
        <input type="checkbox" name="agree" required />
        <span>
          I agree to the cancellation terms above{paysHalf && ", the second payment"} and the{" "}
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
      <p className="secure">
        <strong>{secured(paysHalf)}</strong>
      </p>
      <p className="note">
        Pay by card or Apple Pay on the next page. Our{" "}
        <Link href="/privacy" target="_blank">
          privacy policy
        </Link>{" "}
        says how we use your details.
      </p>
      {offer.testMode && <p className="note">Test mode: no real money is taken.</p>}
    </form>
  );
}

const Lines = ({ lines, currency }: { lines: PriceLine[]; currency: string }) =>
  lines.map((line) => (
    <div key={line.what}>
      <dt>{line.what}</dt>
      <dd>{money(line.cents, currency)}</dd>
    </div>
  ));

const sayParty = ({ adults, children }: Party) =>
  [
    `${adults} ${adults === 1 ? "adult" : "adults"}`,
    children > 0 && `${children} ${children === 1 ? "child" : "children"}`,
  ]
    .filter(Boolean)
    .join(", ");
