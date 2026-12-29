import Link from "next/link";
import { addDays, formatDay, type Day } from "@/lib/dates";

type Props = {
  start: Day;
  nights: number;
  rooms: number;
  sold: { night: Day; sold: number; closed: number }[];
};

/** How full the hotel is on the coming nights. Each bar opens the calendar on its day. */
export function Outlook({ start, nights, rooms, sold }: Props) {
  const days = Array.from({ length: nights }, (_, i) => {
    const day = addDays(start, i);
    const found = sold.find((n) => n.night === day);
    const open = rooms - (found?.closed ?? 0);
    const taken = found?.sold ?? 0;
    return { day, open, taken, share: open > 0 ? Math.round((taken / open) * 100) : 0 };
  });
  const all = days.reduce((sum, d) => sum + d.open, 0);
  const taken = days.reduce((sum, d) => sum + d.taken, 0);
  return (
    <>
      <p>
        <b>{all > 0 ? Math.round((taken / all) * 100) : 0}% sold</b>, {taken} of {all} room nights
      </p>
      <div className="outlook">
        {days.map((d) => {
          const text = `${formatDay(d.day, { weekday: "short", day: "numeric", month: "short" })}: ${d.share}%, ${d.taken} of ${d.open} rooms`;
          return (
            <Link
              key={d.day}
              href={`/staff/calendar?from=${d.day}`}
              prefetch={false}
              className="bar-of"
              aria-label={text}
            >
              <em>{text}</em>
              <i style={{ height: `${d.share * 0.88}px` }} />
              <span>
                {formatDay(d.day, { weekday: "narrow" })}
                <br />
                {Number(d.day.slice(8))}
              </span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
