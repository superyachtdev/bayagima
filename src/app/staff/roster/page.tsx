import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { changeRoster, copyLastWeek } from "../roster-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { ResultForm } from "@/components/staff/result-form";
import { RosterGrid } from "@/components/staff/roster-grid";
import { RosterTabs } from "@/components/staff/roster-tabs";
import { getDb } from "@/db";
import { addDays, formatDay, mondayOf, timeInSriLanka, todayInSriLanka } from "@/lib/dates";
import { hoursText } from "@/lib/hours-text";
import { attendanceOf, coversOf, plannedMinutes, readRoster, readWorked, usualTimes, type Attendance } from "@/lib/roster";
import { readTeam } from "@/lib/team";

export const metadata: Metadata = { title: "Staff roster" };

export default async function RosterPage({ searchParams }: PageProps<"/staff/roster">) {
  const who = await requireStaff("team");
  const db = getDb();
  const today = todayInSriLanka();
  const monday = mondayOf(z.iso.date().catch(today).parse((await searchParams).week));
  const sunday = addDays(monday, 6);
  // One day more on both sides, for shifts that go past midnight.
  const [team, around, usual, worked] = await Promise.all([
    readTeam(db),
    readRoster(db, addDays(monday, -1), sunday),
    usualTimes(db, today),
    readWorked(db, addDays(monday, -1), addDays(sunday, 1)),
  ]);
  const planned = around.filter((s) => s.day >= monday);
  const nameOf = (id: number | null) => team.find((p) => p.id === id)?.name ?? null;
  const days = Array.from({ length: 7 }, (_, n) => addDays(monday, n));

  const rows = team
    // People who left still show in the weeks they worked.
    .filter((p) => p.active || [...planned, ...worked].some((s) => s.personId === p.id && s.day >= monday && s.day <= sunday))
    .sort((a, b) => a.position.localeCompare(b.position))
    .map((p) => {
      const own = planned.filter((s) => s.personId === p.id);
      const minutes = own.filter((s) => !s.sick).reduce((sum, s) => sum + plannedMinutes(s), 0);
      return {
        id: p.id,
        name: p.name,
        position: p.position,
        active: p.active,
        hours: hoursText(minutes),
        clocked: days.map((day) => {
          const seen = attendanceOf(p.id, day, around, worked);
          return seen?.state === "missing" && !p.clocksIn ? null : clockText(seen);
        }),
        shifts: days.map((day) => {
          const shift = own.find((s) => s.day === day);
          if (!shift) return null;
          const onDay = planned.filter((s) => s.day === day);
          const cover = coversOf(onDay, p.id).find((s) => !s.sick);
          return {
            from: shift.from,
            until: shift.until,
            sick: shift.sick,
            coveredBy: nameOf(cover?.personId ?? null),
            coversFor: nameOf(shift.coversId),
          };
        }),
      };
    });
  const gaps = rows.flatMap((r) =>
    r.shifts.flatMap((s, n) =>
      s?.sick && !s.coveredBy && days[n] >= today
        ? [`${r.name} is sick on ${formatDay(days[n], { weekday: "long" })}, and nobody covers yet.`]
        : [],
    ),
  );
  const late = rows.flatMap((r) =>
    r.clocked.flatMap((c, n) =>
      c?.look === "due" ? [`${r.name} was due at ${r.shifts[n]!.from} and hasn’t clocked in.`] : [],
    ),
  );
  const short = (day: string) => formatDay(day, { day: "numeric", month: "short" });

  return (
    <>
      <Bar who={who} here="/staff/roster" />
      <main className="wide">
        <Head title="Staff roster" about={`${short(monday)} to ${short(sunday)}. Tap a day to change it.`}>
          <span className="seg">
            <Link href={`/staff/roster?week=${addDays(monday, -7)}`} aria-label="Week before">
              <Icon name="back" />
            </Link>
            <Link href="/staff/roster">This week</Link>
            <Link href={`/staff/roster?week=${addDays(monday, 7)}`} aria-label="Week after">
              <Icon name="next" />
            </Link>
          </span>
        </Head>
        <RosterTabs here="week" />
        {monday <= today && today <= sunday && <KeepFresh seconds={60} />}
        {[...gaps, ...late].map((gap) => (
          <p key={gap} className="bad">
            {gap}
          </p>
        ))}
        {rows.length === 0 ? (
          <p className="card none">
            Nobody is on the staff list yet. <Link href="/staff/team">Add your staff</Link>
          </p>
        ) : (
          <>
            <section className="card card--flush">
              <RosterGrid
                days={days.map((day) => ({
                  day,
                  short: formatDay(day, { weekday: "short", day: "numeric" }),
                  long: formatDay(day, { weekday: "long", day: "numeric", month: "long" }),
                  isToday: day === today,
                }))}
                rows={rows}
                usual={usual}
                action={changeRoster}
              />
            </section>
            {sunday >= today && (
              <ResultForm action={copyLastWeek} key={monday}>
                <input type="hidden" name="week" value={monday} />
                <button className="plain">Copy the week before into empty days</button>
              </ResultForm>
            )}
          </>
        )}
      </main>
    </>
  );
}

/** The clock times under a shift: what the plan became. */
function clockText(a: Attendance | null) {
  if (!a) return null;
  if (a.state === "missing") {
    return a.isNow
      ? { look: "due" as const, text: "Not in yet" }
      : { look: "none" as const, text: "No clock-in" };
  }
  const until = a.until ? timeInSriLanka(a.until) : a.isNow ? "now" : "?";
  const times = `${timeInSriLanka(a.from)} – ${until}`;
  if (a.isExtra) return { look: "extra" as const, text: times };
  return a.isLate ? { look: "late" as const, text: `Late, ${times}` } : { look: "ok" as const, text: `In ${times}` };
}
