import Link from "next/link";
import { checkGuestIn, checkGuestOut, undoLast } from "@/app/staff/desk-actions";
import { ResultForm } from "./result-form";
import type { Booking } from "@/lib/bookings";
import { formatDay, type Day } from "@/lib/dates";
import type { Person } from "@/lib/front-desk";
import type { RoomToday } from "@/lib/housekeeping";

type Props = {
  booking: Booking;
  people: Person[];
  room: RoomToday | undefined;
  settled: boolean;
  manager: boolean;
  today: Day;
};

/** Checking a guest in and out. */
export function Desk({ booking: b, people, room, settled, manager, today }: Props) {
  const day = (d: Day) => formatDay(d, { weekday: "long", day: "numeric", month: "long" });
  const time = (at: Date) =>
    at.toLocaleString("en-GB", {
      timeZone: "Asia/Colombo",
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
          {today < b.endsOn && (
            <p>
              The guest leaves on {day(b.endsOn)}. If they check out today, their other nights go
              back on sale. The price stays, so change it first if you agreed on less.
            </p>
          )}
          {!settled && !manager && <p>Settle the bills below first.</p>}
          {!settled && manager && (
            <label className="tick">
              <input type="checkbox" name="owe" />
              Let them leave with an open bill
            </label>
          )}
          <button disabled={!settled && !manager}>Check out</button>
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
  return Array.from({ length: count }, (_, i) => {
    const p = people[i];
    return (
      <fieldset key={i} className="person">
        <legend>Guest {i + 1}</legend>
        <div className="row">
          <label>
            Full name, as in the passport
            <input
              name={`name-${i}`}
              maxLength={120}
              required={i === 0}
              defaultValue={p?.name ?? (i === 0 ? b.name : "")}
            />
          </label>
          <label>
            Nationality
            <input name={`nationality-${i}`} maxLength={80} defaultValue={p?.nationality} />
          </label>
          <label>
            Passport number
            <input
              name={`passport-${i}`}
              maxLength={40}
              autoComplete="off"
              defaultValue={p?.passport}
            />
          </label>
          <label>
            Born on
            <input name={`bornOn-${i}`} type="date" defaultValue={p?.bornOn} />
          </label>
          <label>
            Home address
            <input name={`address-${i}`} maxLength={300} defaultValue={p?.address} />
          </label>
        </div>
      </fieldset>
    );
  });
}
