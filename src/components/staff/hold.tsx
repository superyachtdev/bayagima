"use client";

import Link from "next/link";
import { freeHold, holdRoomFor, saveHold } from "@/app/staff/hotel-actions";
import { ResultForm } from "./result-form";
import { addDays, type Day } from "@/lib/dates";

type Kept = { name: string; phone: string; note: string; day: Day; time: string };

/** Who a room is kept for and until when. Nothing here costs the guest anything. */
function Fields({ kept, today, arrive }: { kept: Kept; today: Day; arrive: Day }) {
  return (
    <>
      <label>
        For whom
        <input name="name" required minLength={2} maxLength={120} defaultValue={kept.name} />
      </label>
      <label>
        Phone
        <input name="phone" type="tel" maxLength={40} defaultValue={kept.phone} />
      </label>
      <div className="pair">
        <label>
          Hold until
          <input name="day" type="date" required min={today} max={arrive} defaultValue={kept.day} />
        </label>
        <label>
          At
          <input name="time" type="time" required defaultValue={kept.time} />
        </label>
      </div>
      <label>
        Note
        <input name="note" maxLength={1000} defaultValue={kept.note} />
      </label>
    </>
  );
}

type NewProps = { room: string; arrive: Day; leave: Day; today: Day };

export function NewHold({ room, arrive, leave, today }: NewProps) {
  const isToday = arrive === today;
  return (
    <ResultForm action={holdRoomFor}>
      <input type="hidden" name="room" value={room} />
      <input type="hidden" name="arrive" value={arrive} />
      <input type="hidden" name="leave" value={leave} />
      <Fields
        kept={{
          name: "",
          phone: "",
          note: "",
          day: isToday ? today : addDays(today, 1),
          time: isToday ? "22:00" : "18:00",
        }}
        today={today}
        arrive={arrive}
      />
      <button>Hold the room</button>
    </ResultForm>
  );
}

/** What can happen to a hold: it becomes a booking, changes, or ends early. */
export function HoldCard({ id, kept, today, arrive }: { id: string; kept: Kept; today: Day; arrive: Day }) {
  return (
    <>
      <div className="turns">
        <Link href={`/staff/bookings/new?hold=${id}`} className="as-button">
          Make it a booking
        </Link>
      </div>
      <details className="fold">
        <summary>Change who it is for or how long it lasts</summary>
        <ResultForm action={saveHold}>
          <input type="hidden" name="id" value={id} />
          <Fields kept={kept} today={today} arrive={arrive} />
          <button>Save</button>
        </ResultForm>
      </details>
      <ResultForm action={freeHold}>
        <input type="hidden" name="id" value={id} />
        <button className="plain">End the hold now</button>
      </ResultForm>
    </>
  );
}
