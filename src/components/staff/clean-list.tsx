import { finishRoom } from "@/app/staff/house-actions";
import { W } from "@/components/simple/words";
import type { readCleanings, RoomToday } from "@/lib/housekeeping";
import { StaffPhoto } from "./job-tabs";
import { PhotoField } from "./photo-field";
import { ResultForm } from "./result-form";
import { place } from "@/lib/place";

/** What to do in a room, to tick off. Nothing while there is no list. */
export function CleanList({ room: r, list }: { room: RoomToday; list: string[] }) {
  if (list.length === 0) return null;
  return (
    <details>
      <summary>{W.theList}</summary>
      <ResultForm action={finishRoom}>
        <input type="hidden" name="room" value={r.room.id} />
        {list.map((item) => (
          <label key={item} className="tick">
            <input type="checkbox" name="tick" value={item} />
            {item}
          </label>
        ))}
        <PhotoField />
        <button>{W.isClean}</button>
      </ResultForm>
    </details>
  );
}

type Done = Awaited<ReturnType<typeof readCleanings>> extends Map<number, infer T> ? T : never;

/** Who cleaned it with the list, for whoever checks the room. */
export const Cleaned = ({ cleaning, photo }: Done) => (
  <>
    <p>
      <small>
        {cleaning.who} did the whole list at{" "}
        {cleaning.at.toLocaleTimeString("en-GB", {
          timeZone: place().timeZone,
          hour: "2-digit",
          minute: "2-digit",
        })}
        .
      </small>
    </p>
    {photo && <StaffPhoto id={photo} alt="The room after cleaning" />}
  </>
);
