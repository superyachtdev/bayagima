"use client";

import { useRef, useState } from "react";
import { Icon } from "./icon";
import { addDays, formatDay, monthAt, nightsBetween, type Day } from "@/lib/dates";
import { countNights, money, rateOf, type Rates } from "@/lib/rates";

const MONTHS_SHOWN = 6;
/** Airbnb takes dates up to two years ahead. */
const LAST_OFFSET = 18;
const ALL_MONTHS = LAST_OFFSET + MONTHS_SHOWN;

type Taken = {
  startsOn: Day;
  endsOn: Day;
  kind: "website" | "airbnb" | "ours";
  why: string;
};

type Props = {
  today: Day;
  taken: Taken[];
  rates: Rates;
  /** Whether this person may change prices. */
  canPrice: boolean;
  /** One month at a time, to swipe through, for simple mode. */
  swipes?: boolean;
};

/** The villa's nights. The parent form sends the chosen ones and the pressed button. */
export function NightsCalendar({ today, taken, rates, canPrice, swipes }: Props) {
  const [offset, setOffset] = useState(0);
  const [first, setFirst] = useState<Day | null>(null);
  const [last, setLast] = useState<Day | null>(null);
  const [pricing, setPricing] = useState(false);
  const [shown, setShown] = useState(taken);
  // Later months are only added as someone gets near them.
  const [loaded, setLoaded] = useState(3);
  const [at, setAt] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  /** Where the arrows are taking us, so that quick clicks add up. */
  const goal = useRef<number | null>(null);
  const follow = () => {
    const { scrollLeft, scrollWidth, clientWidth } = strip.current!;
    const exact = scrollLeft / (scrollWidth / loaded);
    const month = Math.round(exact);
    setAt(month);
    setLoaded(Math.max(loaded, Math.min(month + 3, ALL_MONTHS)));
    // Two months are in sight on a wide screen, so the last one never gets to the front.
    const isEnd = loaded === ALL_MONTHS && scrollLeft + clientWidth >= scrollWidth - 2;
    setAtEnd(isEnd);
    const isThere = month === goal.current && Math.abs(exact - month) < 0.01;
    if (isThere || isEnd) goal.current = null;
  };
  const turn = (step: 1 | -1) => {
    const to = Math.min(Math.max((goal.current ?? at) + step, 0), ALL_MONTHS - 1);
    goal.current = to;
    setLoaded(Math.max(loaded, Math.min(to + 3, ALL_MONTHS)));
    const { scrollWidth } = strip.current!;
    strip.current!.scrollTo({ left: to * (scrollWidth / loaded), behavior: "smooth" });
  };
  const clear = () => {
    setFirst(null);
    setLast(null);
    setPricing(false);
  };
  // New nights from the server mean that the change is done, so nothing is chosen any more.
  if (shown !== taken) {
    setShown(taken);
    clear();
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
  const marked = nights.some((day) => rates.periods.some((p) => p.start <= day && day < p.end));
  // Short, so that it fits under the date on a phone.
  const short = (cents: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: rates.currency,
      maximumFractionDigits: 0,
    }).format(cents / 100);
  const label = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  const months = Array.from({ length: swipes ? loaded : MONTHS_SHOWN }, (_, i) =>
    monthAt(today, swipes ? i : offset + i),
  );

  return (
    <>
      <div
        ref={strip}
        className={swipes ? "cal nights nights--swipe" : "cal nights"}
        onScroll={swipes ? follow : undefined}
        onTouchStart={() => (goal.current = null)}
        onWheel={() => (goal.current = null)}
      >
        {months.map((month) => (
          <div key={month.name}>
            <h3>{month.name}</h3>
            <div className="cal__grid">
              {Array.from({ length: month.blanks }, (_, i) => (
                <i key={i} />
              ))}
              {month.days.map((day) => {
                const guest = byGuest(day);
                const by = guest ?? byUs(day);
                const { rate, nightlyCents } = rateOf(rates, day);
                // A guest's booking has its own price, so the price of today would mislead.
                const sells = day >= today && !guest;
                const price = `${money(nightlyCents, rates.currency)}, ${rate === "own" ? "own price" : rate}`;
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
                    aria-label={`${label(day)}, ${by ? by.why : "free"}${sells ? `, ${price}` : ""}`}
                    title={[by?.why, sells && price].filter(Boolean).join(", ") || undefined}
                    className={look.join(" ") || undefined}
                    onClick={() => choose(day)}
                  >
                    {Number(day.slice(8))}
                    {sells && (
                      <small className={rate === "own" ? "is-own-price" : undefined}>
                        {short(nightlyCents)}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {swipes ? (
        <div className="nights__turn">
          <button
            type="button"
            className="plain"
            aria-label="Earlier month"
            disabled={at === 0}
            onClick={() => turn(-1)}
          >
            <Icon name="back" />
          </button>
          <button
            type="button"
            className="plain"
            aria-label="Later month"
            disabled={atEnd}
            onClick={() => turn(1)}
          >
            <Icon name="back" />
          </button>
        </div>
      ) : (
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
      )}
      {first && until && (
        <div className="nights__do">
          <input type="hidden" name="first" value={first} />
          <input type="hidden" name="last" value={until} />
          <b>
            {first === until ? label(first) : `${label(first)} to ${label(until)}`}
            {`, ${countNights(nights.length)}`}
          </b>
          {pricing ? (
            <>
              <label>
                Price a night, {rates.currency.toUpperCase()}
                <input
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  autoFocus
                  placeholder={String(rateOf(rates, first).nightlyCents / 100)}
                />
              </label>
              <button name="do" value="price">
                Save price
              </button>
              {marked && (
                <button name="do" value="usual" className="plain">
                  Usual price
                </button>
              )}
              <button type="button" className="plain" onClick={() => setPricing(false)}>
                Back
              </button>
            </>
          ) : (
            <>
              {canPrice && (
                <button type="button" className="plain" onClick={() => setPricing(true)}>
                  Edit
                </button>
              )}
              {ours < nights.length && (
                <button name="do" value="block">
                  Block
                </button>
              )}
              {ours > 0 && (
                <button
                  name="do"
                  value="open"
                  className={ours < nights.length ? "plain" : undefined}
                >
                  Unblock
                </button>
              )}
              <button type="button" className="plain" onClick={clear}>
                Clear
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
