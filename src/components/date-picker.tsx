"use client";

import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { checkVillaCode } from "@/app/(site)/reserve/actions";
import { bringUp } from "./bring-up";
import { BookingForm } from "./booking-form";
import { CodeField, type Code } from "./code-field";
import { StayCalendar } from "./stay-calendar";
import { airbnbStay, villa } from "@/content/site";
import type { Availability } from "@/lib/availability";
import { addDays, formatDay, nightsBetween, type Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import { countNights, money, quote, type Rates } from "@/lib/rates";

type Props = {
  today: Day;
  availability: Availability;
  /** Null when guests can only book on Airbnb. */
  offer: Offer | null;
  children: ReactNode;
};

const dayOf = (monthDay: string) =>
  formatDay(`2028-${monthDay}`, { day: "numeric", month: "long" });

function describeRates(rates: Rates): string {
  const say = (cents: number) => money(cents, rates.currency);
  const { from, until } = rates.offPeak;
  const nightly =
    rates.offPeakCents === rates.peakCents
      ? `${say(rates.offPeakCents)} a night`
      : `${say(rates.offPeakCents)} a night from ${dayOf(from)} to ${dayOf(until)}, and ${say(rates.peakCents)} the rest of the year`;
  return [
    nightly,
    rates.servicePercent > 0 ? `, plus a ${rates.servicePercent}% staff service fee` : "",
    rates.periods.some((p) => p.rate === "own") ? ". Some dates have a different price" : "",
    ".",
    rates.longStay
      ? ` Stays of ${rates.longStay.nights} nights or more get ${rates.longStay.percent}% off.`
      : "",
    rates.lastMinute
      ? ` Book ${rates.lastMinute.days === 0 ? "on the day" : `within ${rates.lastMinute.days} ${rates.lastMinute.days === 1 ? "day" : "days"}`} of arrival for ${rates.lastMinute.percent}% off.`
      : "",
    rates.longStay && rates.lastMinute ? " You get the larger discount, not both." : "",
  ].join("");
}

/** The villa's calendar and the guest's stay. `children` is the photo at the top of the stay. */
export function DatePicker({ today, availability, offer, children }: Props) {
  const { blocks, confirmed } = availability;
  const [arrive, setArrive] = useState<Day | null>(null);
  const [leave, setLeave] = useState<Day | null>(null);
  const [code, setCode] = useState<Code | null>(null);
  const slip = useRef<HTMLElement>(null);
  const firstArrival = offer ? addDays(today, offer.rates.noticeDays) : today;
  const price = offer && arrive && leave ? quote(offer.rates, arrive, leave, { today, offerPercent: code?.percent }) : null;
  const minNights = offer && arrive ? quote(offer.rates, arrive, addDays(arrive, 1)).minNights : 1;

  const airbnb = arrive && leave && airbnbStay(arrive, leave);
  const long = (day: Day) => formatDay(day, { weekday: "long", day: "numeric", month: "long" });
  let summary = "Choose your check-in and check-out dates.";
  if (arrive) {
    summary = `Check-in ${long(arrive)}. Now choose your check-out date.`;
    if (minNights > 1) summary += ` The shortest stay is ${countNights(minNights)}.`;
  }
  if (arrive && leave) {
    const nights = nightsBetween(arrive, leave);
    summary = `${long(arrive)} to ${long(leave)}, ${countNights(nights)}.`;
  }

  return (
    <div className="desk">
      <section aria-label="Calendar">
        <StayCalendar
          today={today}
          firstArrival={firstArrival}
          blocks={blocks}
          minNights={minNights}
          arrive={arrive}
          leave={leave}
          onChoose={(first, last) => {
            flushSync(() => {
              setArrive(first);
              setLeave(last);
            });
            if (last) bringUp(slip.current);
          }}
        />
        <p className="note">
          {blocks.length > 0 && "Crossed-out nights are booked. "}
          {confirmed
            ? "The calendar is linked to our Airbnb listing."
            : offer
              ? "We can’t confirm every date right now. We check again before you pay."
              : "We can’t confirm every date right now. Airbnb will show you if yours are free."}
        </p>
      </section>

      <aside className="slip" aria-label="Your stay" ref={slip}>
        {children}
        <div className="slip__in">
          <h2>The Villa</h2>
          <p className="slip__say" aria-live="polite">
            {summary}
          </p>
          {offer && !price && (
            <p className="slip__rate">
              {describeRates(offer.rates)}
            </p>
          )}
          {offer && price && arrive && leave && (
            <BookingForm
              room="villa"
              arrive={arrive}
              leave={leave}
              today={today}
              offer={offer}
              price={price}
              code={code?.code}
              codeField={
                <CodeField
                  code={code}
                  isBeaten={price.percentOff > 0 && price.discount !== "offer"}
                  onCode={setCode}
                />
              }
              onNewPrice={async () => {
                // The code may have ended while the page was open.
                if (!code) return;
                const answer = await checkVillaCode(code.code).catch(() => "busy" as const);
                if (answer !== "busy") setCode(answer === "wrong" ? null : answer);
              }}
            />
          )}
          {!offer &&
            (airbnb ? (
              <a className="go" href={airbnb} target="_blank" rel="noopener">
                Continue to Airbnb
              </a>
            ) : (
              <button type="button" className="go" disabled>
                Continue to Airbnb
              </button>
            ))}
          {offer ? (
            <p className="note">
              You can also{" "}
              <a href={airbnb ?? villa.airbnb} target="_blank" rel="noopener">
                book on Airbnb
              </a>
              , at Airbnb’s price.
            </p>
          ) : (
            <p className="note">You’ll see the price and pay on Airbnb.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
