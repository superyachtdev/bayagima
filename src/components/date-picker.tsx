"use client";

import { useState, type ReactNode } from "react";
import { airbnbStay, villa } from "@/content/site";
import type { Availability } from "@/lib/availability";
import {
  formatDay,
  monthAt,
  nightsBetween,
  nightTaken,
  stayIsFree,
  type Day,
} from "@/lib/dates";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** Airbnb opens dates up to two years ahead. The calendar shows two months at a time. */
const LAST_OFFSET = 22;

type Props = { today: Day; availability: Availability; children: ReactNode };

/** The villa's calendar and the guest's stay. `children` is the photo at the top of the stay. */
export function DatePicker({ today, availability, children }: Props) {
  const { blocks, confirmed } = availability;
  const [offset, setOffset] = useState(0);
  const [arrive, setArrive] = useState<Day | null>(null);
  const [leave, setLeave] = useState<Day | null>(null);
  const [adults, setAdults] = useState(2);
  const [childCount, setChildCount] = useState(0);
  const full = adults + childCount >= villa.maxGuests;

  const long = (day: Day) => formatDay(day, { weekday: "long", day: "numeric", month: "long" });
  let summary = "Pick the day you arrive, then the day you leave.";
  if (arrive) summary = `Arriving ${long(arrive)}. Now pick the day you leave.`;
  if (arrive && leave) {
    const nights = nightsBetween(arrive, leave);
    summary = `Arriving ${long(arrive)} and leaving ${long(leave)}. ${nights} ${nights === 1 ? "night" : "nights"}.`;
  }

  const renderDay = (day: Day) => {
    const past = day < today;
    const taken = nightTaken(blocks, day);
    // The morning a taken stretch begins is still a good day to leave.
    const canLeave = arrive !== null && !leave && day > arrive && stayIsFree(blocks, arrive, day);
    const isEnd = day === arrive || day === leave;

    let look = "day";
    if (day === arrive) look += " end-a";
    else if (day === leave) look += " end-b";
    else if (arrive && leave && arrive < day && day < leave) look += " held";
    else if (past) look += " past";
    else if (taken) look += " taken";

    return (
      <button
        key={day}
        type="button"
        className={look}
        disabled={past || (taken && !canLeave)}
        aria-pressed={isEnd}
        aria-label={formatDay(day, { day: "numeric", month: "long" }) + (taken ? ", taken" : "")}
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
            Earlier
          </button>
          <button
            type="button"
            disabled={offset === LAST_OFFSET}
            onClick={() => setOffset(offset + 1)}
          >
            Later
          </button>
        </div>
        <p className="note">
          {blocks.length > 0 && "Struck-through nights are taken. "}
          {confirmed
            ? "This calendar follows the villa's calendar on Airbnb."
            : "We cannot check every night just now, so Airbnb will tell you whether your dates are free."}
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
          {arrive && leave ? (
            <a
              className="go"
              href={airbnbStay(arrive, leave, adults, childCount)}
              target="_blank"
              rel="noopener"
            >
              Finish on Airbnb
            </a>
          ) : (
            <button type="button" className="go" disabled>
              Finish on Airbnb
            </button>
          )}
          <p className="note">Airbnb shows the price and takes the payment.</p>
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
