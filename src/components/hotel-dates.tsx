"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { bringUp } from "./bring-up";
import { Counter, StayCalendar } from "./stay-calendar";
import { formatDay, nightsBetween, type Block, type Day } from "@/lib/dates";
import { countNights } from "@/lib/rates";

type Props = {
  today: Day;
  firstArrival: Day;
  /** Nights with no room left. */
  full: Block[];
  maxGuests: number;
  /** The most rooms in one booking. With 1, guests are not asked. */
  mostRooms: number;
  /** What the address says already. */
  chosen: { arrive: Day | null; leave: Day | null; adults: number; childCount: number; rooms: number };
  /** An offer code from the address or typed before, whether it is good or not. */
  code: string;
};

/** The dates and the number of guests. They go in the address, and the page then shows the rooms. */
export function HotelDates({ today, firstArrival, full, maxGuests, mostRooms, chosen, code }: Props) {
  const router = useRouter();
  const [pending, startLoading] = useTransition();
  const [arrive, setArrive] = useState(chosen.arrive);
  const [leave, setLeave] = useState(chosen.leave);
  const [adults, setAdults] = useState(chosen.adults);
  const [childCount, setChildCount] = useState(chosen.childCount);
  const [rooms, setRooms] = useState(chosen.rooms);
  const [offer, setOffer] = useState(code);
  const slip = useRef<HTMLElement>(null);
  const isFull = adults + childCount >= maxGuests * rooms;
  const long = (day: Day) => formatDay(day, { weekday: "long", day: "numeric", month: "long" });

  const showRooms = () => {
    const query = new URLSearchParams({
      arrive: arrive!,
      leave: leave!,
      adults: String(adults),
      children: String(childCount),
      ...(rooms > 1 && { rooms: String(rooms) }),
      ...(offer.trim() && { offer: offer.trim() }),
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
            flushSync(() => {
              setArrive(first);
              setLeave(last);
            });
            if (last) bringUp(slip.current);
          }}
        />
        {full.length > 0 && <p className="note">On crossed-out nights the hotel is full.</p>}
      </section>
      <aside className="slip slip--low" aria-label="Your stay" ref={slip}>
        <div className="slip__in">
          <h2>The Hotel</h2>
          <p className="slip__say" aria-live="polite">
            {summary}
          </p>
          {mostRooms > 1 && (
            <Counter
              name="Rooms"
              value={rooms}
              min={1}
              full={rooms >= mostRooms}
              onChange={(count) => {
                setRooms(count);
                // Every room needs an adult, and fewer rooms sleep fewer guests.
                const most = Math.min(Math.max(adults, count), maxGuests * count);
                setAdults(most);
                setChildCount(Math.min(childCount, maxGuests * count - most));
              }}
            />
          )}
          <Counter name="Adults" value={adults} min={rooms} full={isFull} onChange={setAdults} />
          <Counter
            name="Children"
            value={childCount}
            min={0}
            full={isFull}
            onChange={setChildCount}
          />
          <label className="slip__code">
            Discount code, if you have one
            <input
              value={offer}
              maxLength={40}
              autoCapitalize="characters"
              autoComplete="off"
              onChange={(event) => setOffer(event.target.value)}
            />
          </label>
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
