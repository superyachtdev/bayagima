"use client";

import { useState, type ReactNode } from "react";
import { BookingForm } from "./booking-form";
import { Counter, StayCalendar } from "./stay-calendar";
import { airbnbStay, villa } from "@/content/site";
import type { Availability } from "@/lib/availability";
import { addDays, formatDay, nightsBetween, type Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import { countNights, money, quote } from "@/lib/rates";

type Props = {
  today: Day;
  availability: Availability;
  /** Null when guests can only book on Airbnb. */
  offer: Offer | null;
  children: ReactNode;
};

/** The villa's calendar and the guest's stay. `children` is the photo at the top of the stay. */
export function DatePicker({ today, availability, offer, children }: Props) {
  const { blocks, confirmed } = availability;
  const [arrive, setArrive] = useState<Day | null>(null);
  const [leave, setLeave] = useState<Day | null>(null);
  const [adults, setAdults] = useState(2);
  const [childCount, setChildCount] = useState(0);
  const firstArrival = offer ? addDays(today, offer.rates.noticeDays) : today;
  const price = offer && arrive && leave ? quote(offer.rates, arrive, leave) : null;
  const minNights = offer && arrive ? quote(offer.rates, arrive, addDays(arrive, 1)).minNights : 1;
  const full = adults + childCount >= villa.maxGuests;

  const airbnb = arrive && leave && airbnbStay(arrive, leave, adults, childCount);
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
            setArrive(first);
            setLeave(last);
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

      <aside className="slip" aria-label="Your stay">
        {children}
        <div className="slip__in">
          <h2>The Villa</h2>
          <p className="slip__say" aria-live="polite">
            {summary}
          </p>
          <Counter name="Adults" value={adults} min={1} full={full} onChange={setAdults} />
          <Counter name="Children" value={childCount} min={0} full={full} onChange={setChildCount} />
          {offer && !price && (
            <p className="slip__rate">
              {money(offer.rates.nightlyCents, offer.rates.currency)} a night
              {offer.rates.periods.length > 0 && ". Some dates have a different price"}
            </p>
          )}
          {offer && price && arrive && leave && (
            <BookingForm
              room="villa"
              arrive={arrive}
              leave={leave}
              adults={adults}
              childCount={childCount}
              offer={offer}
              price={price}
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
