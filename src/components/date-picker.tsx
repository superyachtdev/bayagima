"use client";

import { useState, type ReactNode } from "react";
import { BookingForm } from "./booking-form";
import { airbnbStay, villa } from "@/content/site";
import type { Availability } from "@/lib/availability";
import {
  addDays,
  formatDay,
  monthAt,
  nightsBetween,
  nightTaken,
  stayIsFree,
  type Day,
} from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import { countNights, money, quote } from "@/lib/rates";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** Airbnb opens dates up to two years ahead. The calendar shows two months at a time. */
const LAST_OFFSET = 22;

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
  const [offset, setOffset] = useState(0);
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

  const renderDay = (day: Day) => {
    const past = day < firstArrival;
    const taken = nightTaken(blocks, day);
    // The morning a taken stretch begins is still a good day to leave.
    const canLeave = arrive !== null && !leave && day > arrive && stayIsFree(blocks, arrive, day);
    const tooShort = canLeave && arrive !== null && nightsBetween(arrive, day) < minNights;
    const isEnd = day === arrive || day === leave;

    let look = "day";
    if (day === arrive) look += " end-a";
    else if (day === leave) look += " end-b";
    else if (arrive && leave && arrive < day && day < leave) look += " held";
    else if (past) look += " past";
    else if (taken) look += " taken";
    else if (tooShort) look += " past";

    return (
      <button
        key={day}
        type="button"
        className={look}
        disabled={past || tooShort || (taken && !canLeave)}
        aria-pressed={isEnd}
        aria-label={formatDay(day, { day: "numeric", month: "long" }) + (taken ? ", booked" : "")}
        onClick={() => {
          if (canLeave) {
            setLeave(day);
          } else {
            setArrive(day);
            setLeave(null);
          }
        }}
      >
        {Number(day.slice(8))}
      </button>
    );
  };

  return (
    <div className="desk">
      <section aria-label="Calendar">
        <div className="months">
          {[monthAt(today, offset), monthAt(today, offset + 1)].map((month) => (
            <div className="month" key={month.name}>
              <h2>{month.name}</h2>
              <div className="month__grid">
                {WEEKDAYS.map((name) => (
                  <span key={name}>{name}</span>
                ))}
                {Array.from({ length: month.blanks }, (_, i) => (
                  <i key={i} />
                ))}
                {month.days.map(renderDay)}
              </div>
            </div>
          ))}
        </div>
        <div className="turn">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>
            Previous
          </button>
          <button
            type="button"
            disabled={offset === LAST_OFFSET}
            onClick={() => setOffset(offset + 1)}
          >
            Next
          </button>
        </div>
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

type CounterProps = {
  name: string;
  value: number;
  min: number;
  full: boolean;
  onChange: (value: number) => void;
};

function Counter({ name, value, min, full, onChange }: CounterProps) {
  return (
    <div className="who">
      <span>{name}</span>
      <span>
        <button
          type="button"
          aria-label={`Fewer ${name.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <b aria-live="polite">{value}</b>
        <button
          type="button"
          aria-label={`More ${name.toLowerCase()}`}
          disabled={full}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );
}
