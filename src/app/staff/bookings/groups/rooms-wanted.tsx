import type { Hotel } from "@/lib/hotel";
import { addDays, type Day } from "@/lib/dates";

type Props = { hotel: Hotel; today: Day; arrive?: Day; leave?: Day };

/** The nights and how many rooms of each type, for a new group and for more rooms in one. */
export const RoomsWanted = ({ hotel, today, arrive, leave }: Props) => (
  <div className="row">
    <label>
      First night
      <input name="arrive" type="date" min={today} required defaultValue={arrive} />
    </label>
    <label>
      Last night
      <input
        name="last"
        type="date"
        min={today}
        required
        defaultValue={leave && addDays(leave, -1)}
      />
    </label>
    {hotel.types.map((type) => (
      <label key={type.id}>
        {type.name}, of {type.rooms.length}
        <input name={`rooms-${type.id}`} type="number" min={0} max={type.rooms.length} defaultValue={0} />
      </label>
    ))}
  </div>
);
