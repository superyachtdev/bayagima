import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { closeRoomFor } from "../hotel-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describeStay, releaseOldHolds } from "@/lib/bookings";
import { addDays, formatDay, todayInSriLanka } from "@/lib/dates";
import { staysBetween, type StayInRoom } from "@/lib/front-desk";
import { readHotel } from "@/lib/hotel";
import { getServices } from "@/lib/offer";
import { barOnTimeline } from "@/lib/rooms";

export const metadata: Metadata = { title: "Calendar" };

const LENGTHS = ["7", "14", "30"] as const;

/** Every hotel room as a row, and every night as a column. */
export default async function CalendarPage({ searchParams }: PageProps<"/staff/calendar">) {
  const who = await requireStaff();
  const db = getDb();
  const services = getServices(db);
  if (services) await releaseOldHolds(services);

  const today = todayInSriLanka();
  const query = await searchParams;
  const from = z.iso.date().catch(addDays(today, -1)).parse(query.from);
  const length = Number(z.enum(LENGTHS).catch("14").parse(query.days));
  const until = addDays(from, length);
  const [{ types }, stays] = await Promise.all([
    readHotel(db),
    staysBetween(db, { start: from, end: until }),
  ]);
  const days = Array.from({ length }, (_, i) => addDays(from, i));
  const at = (start: string, count = length) => `/staff/calendar?from=${start}&days=${count}`;

  return (
    <>
      <Bar who={who} here="/staff/calendar" />
      <main className="wide">
        <h1>Hotel calendar</h1>
        <form className="turns" action="/staff/calendar">
          <Link href={at(addDays(from, -length))}>Earlier</Link>
          <Link href={at(addDays(today, -1))}>Today</Link>
          <Link href={at(until)}>Later</Link>
          <label className="inline">
            Go to
            <input name="from" type="date" defaultValue={from} key={from} required />
          </label>
          <label className="inline">
            Show
            <select name="days" defaultValue={length} key={length}>
              {LENGTHS.map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
          </label>
          <button className="plain">Go</button>
          <Link href="/staff/bookings/new">New booking</Link>
        </form>
        <p>
          Click an empty night to add a booking, or a booking to open it.{" "}
          <span className="key key--held">Waiting for payment</span>{" "}
          <span className="key key--closed">Closed</span>
        </p>

        <div className="line" tabIndex={0} role="region" aria-label="Rooms and nights">
          <div className="line__in" style={{ "--days": length } as React.CSSProperties}>
            <div className="line__row line__head">
              <b>Room</b>
              {days.map((day) => (
                <span key={day} className={day === today ? "is-today" : undefined}>
                  {formatDay(day, { weekday: "short" })}
                  <br />
                  {formatDay(day, { day: "numeric", month: "short" })}
                </span>
              ))}
            </div>
            {types.map((type) => (
              <section key={type.id} aria-label={type.name}>
                <h2>{type.name}</h2>
                {type.rooms.map((room) => (
                  <div key={room.id} className="line__row">
                    <b>{room.name}</b>
                    {days.map((day, i) =>
                      day < today ? (
                        <i key={day} className="line__free" style={{ gridColumn: i + 2 }} />
                      ) : (
                        <a
                          key={day}
                          className="line__free"
                          style={{ gridColumn: i + 2 }}
                          href={`/staff/bookings/new?room=${type.id}:${room.unit}&arrive=${day}`}
                          aria-label={`Add a booking in ${room.name} from ${day}`}
                        />
                      ),
                    )}
                    {stays
                      .filter((s) => s.room.id === room.id)
                      .map((s) => (
                        <Stay key={s.booking.id} stay={s} from={from} days={length} />
                      ))}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>

        <h2>Close a room</h2>
        <p>For repairs or our own use. Nobody can book it on these nights.</p>
        <ResultForm action={closeRoomFor} className="row">
          <label>
            Room
            <select name="room" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {types.map((type) => (
                <optgroup key={type.id} label={type.name}>
                  {type.rooms.map((room) => (
                    <option key={room.id} value={`${type.id}:${room.unit}`}>
                      {room.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            First night
            <input name="first" type="date" min={today} required />
          </label>
          <label>
            Last night
            <input name="last" type="date" min={today} required />
          </label>
          <label>
            Why
            <input name="why" maxLength={200} />
          </label>
          <button>Close</button>
        </ResultForm>
      </main>
    </>
  );
}

function Stay({ stay: { booking: b, ...part }, from, days }: { stay: StayInRoom; from: string; days: number }) {
  const bar = barOnTimeline({ start: part.from, end: part.until }, from, days);
  if (!bar) return null;
  const name = b.status === "closed" ? b.note || "Closed" : b.name;
  const look = [
    "line__stay",
    `is-${b.status}`,
    bar.startsEarlier && "from-earlier",
    bar.endsLater && "to-later",
  ];
  return (
    <Link
      href={`/staff/bookings/${b.id}`}
      prefetch={false}
      className={look.filter(Boolean).join(" ")}
      style={{ gridColumn: `${bar.column + 2} / span ${bar.span}` }}
      title={`${name}, ${describeStay(b)}`}
    >
      {name}
    </Link>
  );
}
