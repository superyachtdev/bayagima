"use client";

import { useState } from "react";
import {
  formatDay,
  monthAt,
  nightsBetween,
  nightTaken,
  stayIsFree,
  type Block,
  type Day,
} from "@/lib/dates";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** Airbnb opens dates up to two years ahead. The calendar shows two months at a time. */
const LAST_OFFSET = 22;

type Props = {
  today: Day;
  firstArrival: Day;
  blocks: Block[];
  /** The shortest stay from the chosen arrival. */
  minNights: number;
  arrive: Day | null;
  leave: Day | null;
  onChoose: (arrive: Day, leave: Day | null) => void;
};

/** Two months at a time, where a guest picks the day they arrive and the day they leave. */
export function StayCalendar(props: Props) {
  const { today, firstArrival, blocks, minNights, arrive, leave, onChoose } = props;
  const [offset, setOffset] = useState(() => monthsBetween(today, arrive ?? firstArrival));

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
            onChoose(arrive, day);
          } else {
            onChoose(day, null);
          }
        }}
      >
        {Number(day.slice(8))}
      </button>
    );
  };

  return (
    <>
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
    </>
  );
}

function monthsBetween(from: Day, to: Day): number {
  const month = (day: Day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  return Math.min(Math.max(month(to) - month(from), 0), LAST_OFFSET);
}

type CounterProps = {
  name: string;
  value: number;
  min: number;
  full: boolean;
  onChange: (value: number) => void;
};

export function Counter({ name, value, min, full, onChange }: CounterProps) {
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
