import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAnyone } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { addDays, formatDay, todayInSriLanka } from "@/lib/dates";
import { hoursText } from "@/lib/hours-text";
import { readRoster, readWorked } from "@/lib/roster";

export const metadata: Metadata = { title: "My shifts" };

/** What the person who clocked in works in the next two weeks, and their hours this month. */
export default async function MyShiftsPage() {
  const who = await requireAnyone();
  if (!who.personId) redirect("/staff/simple");
  const db = getDb();
  const today = todayInSriLanka();
  const [planned, worked] = await Promise.all([
    readRoster(db, today, addDays(today, 13)),
    readWorked(db, `${today.slice(0, 7)}-01`, today, who.personId),
  ]);
  const own = planned.filter((s) => s.personId === who.personId && !s.sick);
  return (
    <EasyPage who={who} title={W.myShifts} back="/staff/simple">
      {own.length === 0 && <p>{W.noShifts}</p>}
      <ul className="list">
        {own.map((s) => (
          <li key={s.day}>
            <b>
              {s.day === today
                ? W.todayWord
                : formatDay(s.day, { weekday: "long", day: "numeric", month: "long" })}
            </b>
            <span>
              {s.from} – {s.until}
            </span>
          </li>
        ))}
      </ul>
      <h2>{W.hoursThisMonth}</h2>
      <p>
        <b>{hoursText(worked.reduce((sum, w) => sum + w.minutes, 0))}</b>
      </p>
      {worked.some((w) => !w.endedAt && !w.isNow) && <p className="bad">{W.forgotOut}</p>}
    </EasyPage>
  );
}
