"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icon";
import { LookTag, type Look } from "./state";
import { NO_FILTER, type BoardFilter } from "@/lib/board-filter";
import { formatDay, type Day } from "@/lib/dates";

/** A booking that the search found, on any date. */
export type Found = {
  id: string;
  name: string;
  reference: string;
  room: string;
  arrive: Day;
  leave: Day;
  look: Look;
};

const WAIT = 250;
const day = (value: Day) => formatDay(value, { day: "numeric", month: "short", year: "numeric" });

/** Finds a booking on any date, by name, phone number, email or reference. */
function Search({ choose }: { choose: (found: Found) => void }) {
  const [text, setText] = useState("");
  /** What the server said, and to which question. */
  const [answer, setAnswer] = useState<{ to: string; found: Found[] | null } | null>(null);
  const wanted = text.trim();
  const isLong = wanted.length >= 2;
  useEffect(() => {
    if (!isLong) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const reply = await fetch(`/staff/calendar/find?q=${encodeURIComponent(wanted)}`, {
          signal: stop.signal,
        });
        if (!reply.ok || reply.redirected) throw new Error("No answer");
        setAnswer({ to: wanted, found: await reply.json() });
      } catch {
        if (!stop.signal.aborted) setAnswer({ to: wanted, found: null });
      }
    }, WAIT);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [wanted, isLong]);

  const found = answer?.to === wanted ? answer.found : undefined;
  return (
    <div
      className="find"
      onKeyDown={(event) => event.key === "Escape" && setText("")}
    >
      <label>
        <span className="sr-only">Find a booking on the calendar</span>
        <Icon name="search" />
        <input
          type="search"
          value={text}
          placeholder="Find on the calendar"
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {isLong && (
        <div className="find__list" role="status">
          {found === undefined && <p>Looking…</p>}
          {found === null && <p>That didn’t work. Please try again.</p>}
          {found?.length === 0 && <p>No booking found.</p>}
          {found?.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setText("");
                choose(f);
              }}
            >
              <span>
                <b>{f.name}</b>
                <small>
                  {day(f.arrive)} to {day(f.leave)}
                  {f.room && `, ${f.room}`}, {f.reference}
                </small>
              </span>
              <LookTag look={f.look} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Props = {
  types: { id: string; name: string }[];
  filter: BoardFilter;
  change: (filter: BoardFilter) => void;
  choose: (found: Found) => void;
  /** How many bookings on these dates fit the filter. */
  count: number;
};

/** The search, and the filters behind one button so that they only take room when someone wants them. */
export function BoardFind({ types, filter, change, choose, count }: Props) {
  const used = Object.values(filter).filter(Boolean).length;
  const [isOpen, setOpen] = useState(used > 0);
  const pick = (name: keyof BoardFilter) => ({
    value: filter[name],
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
      change({ ...filter, [name]: event.target.value }),
  });
  return (
    <>
      <div className="finds">
        <Search choose={choose} />
        <button
          type="button"
          className="plain"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          Filter{used > 0 && ` (${used})`}
        </button>
      </div>
      {isOpen && (
        <div className="filters">
          <label>
            Room type
            <select {...pick("type")}>
              <option value="">All</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Bookings
            <select {...pick("is")}>
              <option value="">All</option>
              <option value="confirmed">Booked</option>
              <option value="in">Checked in</option>
              <option value="out">Checked out</option>
              <option value="on-hold">On hold</option>
              <option value="held">Waiting for payment</option>
              <option value="closed">Closed rooms</option>
              <option value="owes">Something to pay</option>
            </select>
          </label>
          <label>
            Rooms today
            <select {...pick("clean")}>
              <option value="">All</option>
              <option value="dirty">To clean</option>
              <option value="clean">Clean</option>
              <option value="checked">Ready</option>
            </select>
          </label>
          {used > 0 && (
            <>
              <button type="button" className="plain" onClick={() => change(NO_FILTER)}>
                Show all
              </button>
              <small role="status">
                {count} {count === 1 ? "booking fits" : "bookings fit"} on these dates
              </small>
            </>
          )}
        </div>
      )}
    </>
  );
}
