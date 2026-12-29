import { formatDay, nightsBetween, type Day } from "@/lib/dates";
import type { StayInRoom } from "@/lib/front-desk";
import { Big } from "./easy";
import { W } from "./words";

export const longDay = (day: Day) =>
  formatDay(day, { weekday: "long", day: "numeric", month: "long" });

export const about = ({ booking: b }: Pick<StayInRoom, "booking">) =>
  `${W.guests(b.adults + b.children)}, ${b.sameDay ? W.sameDay : `${W.nights(nightsBetween(b.startsOn, b.endsOn))}, ${W.untilDay(longDay(b.endsOn))}`}`;

/** Guests to choose from, each a big button. */
export const Stays = ({
  stays,
  at,
  late,
}: {
  stays: StayInRoom[];
  at: string;
  late?: (s: StayInRoom) => string | false;
}) => (
  <div className="bigs">
    {stays.map((s) => (
      <Big key={s.booking.id + s.room.id} href={`${at}/${s.booking.id}`} name={s.booking.name}>
        {s.room.name}. {(late && late(s)) || about(s)}
      </Big>
    ))}
  </div>
);
