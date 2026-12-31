import Link from "next/link";
import { checkGuestIn, checkGuestOut, undoLast } from "@/app/staff/desk-actions";
import { PersonFields } from "./person-fields";
import { ResultForm } from "./result-form";
import type { Booking } from "@/lib/bookings";
import { formatDay, type Day, leavesOn } from "@/lib/dates";
import type { Person } from "@/lib/front-desk";
import type { RoomToday } from "@/lib/housekeeping";
import { place } from "@/lib/place";

type Props = {
  booking: Booking;
  people: Person[];
  room: RoomToday | undefined;
  settled: boolean;
  mayOwe: boolean;
  today: Day;
};

/** Checking a guest in and out. */
export function Desk({ booking: b, people, room, settled, mayOwe, today }: Props) {
  const day = (d: Day) => formatDay(d, { weekday: "long", day: "numeric", month: "long" });
  const time = (at: Date) =>
    at.toLocaleString("en-GB", {
      timeZone: place().timeZone,
      dateStyle: "medium",
      timeStyle: "short",
    });

  if (!b.arrivedAt) {
    if (today < b.startsOn) {
      return (
        <section className="card" id="desk">
          <h2>Check-in</h2>
          <p>The guest arrives on {day(b.startsOn)}. You can check them in from that day.</p>
        </section>
      );
    }
    if (today > b.endsOn) return <p className="bad">This guest never checked in.</p>;
    const isDirty = room?.cleaning === "dirty";
    return (
      <section className="card" id="desk">
        <h2>Check-in</h2>
        {isDirty && <p className="bad">{room.room.name} is not clean yet.</p>}
        <ResultForm action={checkGuestIn}>
          <input type="hidden" name="id" value={b.id} />
          <People booking={b} people={people} />
          {isDirty && (
            <label className="tick">
              <input type="checkbox" name="anyway" />
              Check in anyway
            </label>
          )}
          <button>Check in</button>
        </ResultForm>
      </section>
    );
  }

  return (
    <section className="card" id="desk">
      <h2>{b.leftAt ? "Checked out" : "In the house"}</h2>
      <p>
        Checked in {time(b.arrivedAt)}
        {b.leftAt && `, checked out ${time(b.leftAt)}`}.{" "}
        <Link href={`/staff/bookings/${b.id}/card`}>Registration card</Link>
      </p>
      <details>
        <summary>
          {people.length} {people.length === 1 ? "person" : "people"} in the room
        </summary>
        <ResultForm action={checkGuestIn}>
          <input type="hidden" name="id" value={b.id} />
          <People booking={b} people={people} />
          <button className="plain">Save</button>
        </ResultForm>
      </details>
      {!b.leftAt && (
        <ResultForm action={checkGuestOut}>
          <input type="hidden" name="id" value={b.id} />
          {today < leavesOn(b) && (
            <p>
              The guest leaves on {day(leavesOn(b))}. If they check out today, their other nights go
              back on sale. The price stays, so change it first if you agreed on less.
            </p>
          )}
          {!settled && !mayOwe && <p>Settle the bills below first.</p>}
          {!settled && mayOwe && (
            <label className="tick">
              <input type="checkbox" name="owe" />
              Let them leave with an open bill
            </label>
          )}
          <button disabled={!settled && !mayOwe}>Check out</button>
        </ResultForm>
      )}
      {(b.leftAt ? b.endsOn >= today : b.startsOn === today) && (
        <ResultForm action={undoLast}>
          <input type="hidden" name="id" value={b.id} />
          <button className="plain">Undo the check-{b.leftAt ? "out" : "in"}</button>
        </ResultForm>
      )}
    </section>
  );
}

function People({ booking: b, people }: { booking: Booking; people: Person[] }) {
  const count = Math.min(Math.max(b.adults + b.children, people.length, 1), 12);
  return Array.from({ length: count }, (_, i) => (
    <fieldset key={i} className="person">
      <legend>Guest {i + 1}</legend>
      <PersonFields i={i} person={people[i]} name={i === 0 ? b.name : ""} required={i === 0} />
    </fieldset>
  ));
}
