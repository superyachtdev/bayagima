"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Counter, StayCalendar } from "./stay-calendar";
import { formatDay, nightsBetween, type Block, type Day } from "@/lib/dates";
import { countNights } from "@/lib/rates";

type Props = {
  today: Day;
  firstArrival: Day;
  /** Nights with no room left. */
  full: Block[];
  maxGuests: number;
  /** What the address says already. */
  chosen: { arrive: Day | null; leave: Day | null; adults: number; childCount: number };
};

/** The dates and the number of guests. They go in the address, and the page then shows the rooms. */
export function HotelDates({ today, firstArrival, full, maxGuests, chosen }: Props) {
  const router = useRouter();
  const [pending, startLoading] = useTransition();
  const [arrive, setArrive] = useState(chosen.arrive);
  const [leave, setLeave] = useState(chosen.leave);
  const [adults, setAdults] = useState(chosen.adults);
  const [childCount, setChildCount] = useState(chosen.childCount);
  const isFull = adults + childCount >= maxGuests;
  const long = (day: Day) => formatDay(day, { weekday: "long", day: "numeric", month: "long" });

  const showRooms = () => {
    const query = new URLSearchParams({
      arrive: arrive!,
      leave: leave!,
      adults: String(adults),
      children: String(childCount),
    });
    startLoading(() => router.push(`/reserve/hotel?${query}`, { scroll: false }));
  };

  let summary = "Choose your check-in and check-out dates.";
  if (arrive) summary = `Check-in ${long(arrive)}. Now choose your check-out date.`;
  if (arrive && leave) {
    summary = `${long(arrive)} to ${long(leave)}, ${countNights(nightsBetween(arrive, leave))}.`;
  }

  return (
    <div className="desk">
      <section aria-label="Calendar">
        <StayCalendar
          today={today}
          firstArrival={firstArrival}
          blocks={full}
          minNights={1}
          arrive={arrive}
          leave={leave}
          onChoose={(first, last) => {
            setArrive(first);
            setLeave(last);
          }}
        />
        {full.length > 0 && <p className="note">On crossed-out nights the hotel is full.</p>}
      </section>
      <aside className="slip slip--low" aria-label="Your stay">
        <div className="slip__in">
          <h2>The Hotel</h2>
          <p className="slip__say" aria-live="polite">
            {summary}
          </p>
          <Counter name="Adults" value={adults} min={1} full={isFull} onChange={setAdults} />
          <Counter
            name="Children"
            value={childCount}
            min={0}
            full={isFull}
            onChange={setChildCount}
          />
          <button
            type="button"
            className="go"
            disabled={!arrive || !leave || pending}
            onClick={showRooms}
          >
            {pending ? "One moment…" : "Show rooms"}
          </button>
        </div>
      </aside>
    </div>
  );
}
