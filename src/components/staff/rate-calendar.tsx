"use client";

import { useState } from "react";
import { addDays, formatDay, monthAt, type Day } from "@/lib/dates";
import { countNights, money, quote, type Rates } from "@/lib/rates";

const MONTHS_SHOWN = 3;
const LAST_OFFSET = 21;

/** Shows what each night costs. The parent form sends the chosen nights and the pressed button. */
export function RateCalendar({ today, rates }: { today: Day; rates: Rates }) {
  const [offset, setOffset] = useState(0);
  const [first, setFirst] = useState<Day | null>(null);
  const [last, setLast] = useState<Day | null>(null);

  const choose = (day: Day) => {
    if (!first || last || day < first) {
      setFirst(day);
      setLast(null);
    } else {
      setLast(day);
    }
  };
  // One click is enough for a single night.
  const until = last ?? first;
  const label = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <div className="turns">
        <button type="button" className="plain" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>
          Earlier
        </button>
        <button
          type="button"
          className="plain"
          disabled={offset === LAST_OFFSET}
          onClick={() => setOffset(offset + 1)}
        >
          Later
        </button>
        <span className="key key--peak">Peak</span>
        <span className="key key--own">Own price</span>
        <span className="key">Off-peak</span>
      </div>
      <div className="cal">
        {Array.from({ length: MONTHS_SHOWN }, (_, i) => monthAt(today, offset + i)).map((month) => (
          <div key={month.name}>
            <h3>{month.name}</h3>
            <div className="cal__grid">
              {Array.from({ length: month.blanks }, (_, i) => (
                <i key={i} />
              ))}
              {month.days.map((day) => {
                const period = rates.periods.find((p) => p.start <= day && day < p.end);
                const cents = quote(rates, day, addDays(day, 1)).lines[0].nightlyCents;
                const chosen = first && until && first <= day && day <= until;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={day < today}
                    aria-pressed={!!chosen}
                    aria-label={`${label(day)}, ${period?.rate === "own" ? "own price" : (period?.rate ?? "off-peak")}, ${money(cents, rates.currency)}`}
                    className={period ? `is-${period.rate}` : undefined}
                    onClick={() => choose(day)}
                  >
                    {Number(day.slice(8))}
                    <small>{Math.round(cents / 100).toLocaleString("en-GB")}</small>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {first && until ? (
        <>
          <input type="hidden" name="first" value={first} />
          <input type="hidden" name="last" value={until} />
          <p>
            <b>
              {first === until ? label(first) : `${label(first)} to ${label(until)}`}
              {", "}
              {countNights(quote(rates, first, addDays(until, 1)).nights)}
            </b>
          </p>
          <div className="row">
            <label>
              Shortest stay for guests arriving on these dates (not for off-peak)
              <input
                key={rates.minNights}
                name="minNights"
                type="number"
                min={1}
                max={60}
                required
                defaultValue={rates.minNights}
              />
            </label>
            <label>
              Own price, only for the last button
              <input name="price" inputMode="decimal" />
            </label>
          </div>
          <div className="turns">
            <button name="rate" value="peak">
              Peak
            </button>
            <button name="rate" value="off-peak">
              Off-peak
            </button>
            <button name="rate" value="own">
              Own price
            </button>
          </div>
        </>
      ) : (
        <p>Choose the first night.</p>
      )}
    </>
  );
}
