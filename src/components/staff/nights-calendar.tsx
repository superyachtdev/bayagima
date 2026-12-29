"use client";

import { useState } from "react";
import { addDays, formatDay, monthAt, nightsBetween, type Day } from "@/lib/dates";
import { countNights } from "@/lib/rates";

const MONTHS_SHOWN = 6;
/** Airbnb takes dates up to two years ahead. */
const LAST_OFFSET = 18;

type Taken = {
  startsOn: Day;
  endsOn: Day;
  kind: "website" | "airbnb" | "ours";
  why: string;
};

/** The villa's nights. The parent form sends the chosen ones and the pressed button. */
export function NightsCalendar({ today, taken }: { today: Day; taken: Taken[] }) {
  const [offset, setOffset] = useState(0);
  const [first, setFirst] = useState<Day | null>(null);
  const [last, setLast] = useState<Day | null>(null);
  const [shown, setShown] = useState(taken);
  // New nights from the server mean that the change is done, so nothing is chosen any more.
  if (shown !== taken) {
    setShown(taken);
    setFirst(null);
    setLast(null);
  }

  // A guest's booking wins over our own block on the same night.
  const guests = taken.filter((t) => t.kind !== "ours");
  const byGuest = (day: Day) => guests.find((t) => t.startsOn <= day && day < t.endsOn);
  const byUs = (day: Day) =>
    taken.find((t) => t.kind === "ours" && t.startsOn <= day && day < t.endsOn);

  const choose = (day: Day) => {
    const crosses = first && guests.some((t) => t.startsOn <= day && first < t.endsOn);
    if (!first || last || day < first || crosses) {
      setFirst(day);
      setLast(null);
    } else {
      setLast(day);
    }
  };
  // One click is enough for a single night.
  const until = last ?? first;
  const nights =
    first && until
      ? Array.from({ length: nightsBetween(first, until) + 1 }, (_, i) => addDays(first, i))
      : [];
  const ours = nights.filter(byUs).length;
  const label = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <div className="cal nights">
        {Array.from({ length: MONTHS_SHOWN }, (_, i) => monthAt(today, offset + i)).map((month) => (
          <div key={month.name}>
            <h3>{month.name}</h3>
            <div className="cal__grid">
              {Array.from({ length: month.blanks }, (_, i) => (
                <i key={i} />
              ))}
              {month.days.map((day) => {
                const guest = byGuest(day);
                const by = guest ?? byUs(day);
                const look = [
                  day < today && "is-past",
                  day === today && "is-today",
                  by && `is-${by.kind}`,
                ].filter(Boolean);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={day < today || !!guest}
                    aria-pressed={nights.includes(day)}
                    aria-label={`${label(day)}, ${by ? by.why : "free"}`}
                    title={by?.why}
                    className={look.join(" ") || undefined}
                    onClick={() => choose(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="turns">
        <button
          type="button"
          className="plain"
          disabled={offset === 0}
          onClick={() => setOffset(offset - 6)}
        >
          Earlier
        </button>
        <button
          type="button"
          className="plain"
          disabled={offset === LAST_OFFSET}
          onClick={() => setOffset(offset + 6)}
        >
          Later
        </button>
      </div>
      {first && until && (
        <div className="nights__do">
          <input type="hidden" name="first" value={first} />
          <input type="hidden" name="last" value={until} />
          <b>
            {first === until ? label(first) : `${label(first)} to ${label(until)}`}
            {`, ${countNights(nights.length)}`}
          </b>
          {ours < nights.length && (
            <button name="do" value="block">
              Block
            </button>
          )}
          {ours > 0 && (
            <button name="do" value="open" className={ours < nights.length ? "plain" : undefined}>
              Unblock
            </button>
          )}
          <button type="button" className="plain" onClick={() => setFirst(null)}>
            Clear
          </button>
        </div>
      )}
    </>
  );
}
