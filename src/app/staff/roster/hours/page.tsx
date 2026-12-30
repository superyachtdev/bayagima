import type { Metadata } from "next";
import Link from "next/link";
import { Id, Month } from "../../forms";
import { correctHours } from "../../roster-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { ResultForm } from "@/components/staff/result-form";
import { RosterTabs } from "@/components/staff/roster-tabs";
import { getDb } from "@/db";
import { formatDay, monthAt, timeInSriLanka, todayInSriLanka } from "@/lib/dates";
import { hoursText } from "@/lib/hours-text";
import { assumedShifts, plannedMinutes, readRoster, readWorked, type Worked } from "@/lib/roster";
import { readTeam, type Person } from "@/lib/team";

export const metadata: Metadata = { title: "Hours worked" };

const forgot = (w: Worked) => !w.endedAt && !w.isNow;
const total = (list: { minutes: number }[]) => list.reduce((sum, { minutes }) => sum + minutes, 0);

/** The hours of a month, from clocking in and out. A name opens the days, to correct them. */
export default async function HoursPage({ searchParams }: PageProps<"/staff/roster/hours">) {
  const who = await requireStaff("team");
  const db = getDb();
  const query = await searchParams;
  const today = todayInSriLanka();
  const month = Month.catch(today.slice(0, 7)).parse(query.month);
  const { name, days } = monthAt(`${month}-01`, 0);
  const [team, planned, worked] = await Promise.all([
    readTeam(db),
    readRoster(db, days[0], days.at(-1)!),
    readWorked(db, days[0], days.at(-1)!),
  ]);
  const people = team.filter(
    (p) => p.active || [...planned, ...worked].some((s) => s.personId === p.id),
  );
  const chosen = people.find((p) => p.id === Id.safeParse(query.person).data);
  const beside = (offset: number) => monthAt(`${month}-01`, offset).days[0].slice(0, 7);
  const at = (m: string) => `/staff/roster/hours?month=${m}${chosen ? `&person=${chosen.id}` : ""}`;
  const own = worked.filter((w) => w.personId === chosen?.id);
  const assumed = (p: Person) =>
    p.clocksIn
      ? []
      : assumedShifts(p.id, planned, worked).map((s) => ({ ...s, minutes: plannedMinutes(s) }));
  const fromPlan = chosen ? assumed(chosen) : [];

  return (
    <>
      <Bar who={who} here="/staff/roster" />
      <main>
        <Head
          title={chosen ? `Hours of ${chosen.name}` : "Hours worked"}
          about={`${name}. The times come from clocking in and out.`}
        >
          <span className="seg">
            <Link href={at(beside(-1))} aria-label="Month before">
              <Icon name="back" />
            </Link>
            <Link href={at(today.slice(0, 7))}>This month</Link>
            {month < today.slice(0, 7) && (
              <Link href={at(beside(1))} aria-label="Month after">
                <Icon name="next" />
              </Link>
            )}
          </span>
        </Head>
        <RosterTabs here="hours" />

        {!chosen && (
          <section className="card card--flush">
            <div className="scroll">
              <table className="grid">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className="num">Planned</th>
                    <th className="num">Worked</th>
                    <th className="num">Sick days</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => {
                    const plan = planned.filter((s) => s.personId === p.id);
                    const mine = worked.filter((w) => w.personId === p.id);
                    const open = mine.filter(forgot).length;
                    return (
                      <tr key={p.id}>
                        <td>
                          <Link href={`/staff/roster/hours?month=${month}&person=${p.id}`}>
                            {p.name}
                          </Link>
                          <small>{p.position}</small>
                          {open > 0 && (
                            <span className="warn">
                              Forgot to clock out {open === 1 ? "once" : `${open} times`}
                            </span>
                          )}
                        </td>
                        <td className="num">
                          {hoursText(
                            total(
                              plan
                                .filter((s) => !s.sick)
                                .map((s) => ({ minutes: plannedMinutes(s) })),
                            ),
                          )}
                        </td>
                        <td className="num">
                          <b>{hoursText(total(mine) + total(assumed(p)))}</b>
                          {!p.clocksIn && <small>from the roster</small>}
                        </td>
                        <td className="num">{plan.filter((s) => s.sick).length}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {people.length === 0 && <p className="none">Nobody is on the staff list yet.</p>}
          </section>
        )}

        {chosen && (
          <>
            <p>
              <Link href={`/staff/roster/hours?month=${month}`}>Everyone</Link>
            </p>
            <section className="card">
              <h2>{hoursText(total(own) + total(fromPlan))} worked</h2>
              {!chosen.clocksIn && (
                <p>
                  {chosen.name} doesn’t clock in, so each shift on the roster counts once it is
                  over. To correct a day, change it on the <Link href="/staff/roster">roster</Link>.
                </p>
              )}
              {own.length + fromPlan.length === 0 && <p>No hours in this month.</p>}
              <ul className="list">
                {fromPlan.map((s) => (
                  <li key={s.day}>
                    <span>
                      <b>{formatDay(s.day, { weekday: "short", day: "numeric", month: "short" })}</b>
                      <br />
                      {s.from} to {s.until}, {hoursText(s.minutes)}
                    </span>
                  </li>
                ))}
                {own.map((w) => (
                  <li key={w.id}>
                    <span>
                      <b>{formatDay(w.day, { weekday: "short", day: "numeric", month: "short" })}</b>
                      <br />
                      {timeInSriLanka(w.startedAt)} to{" "}
                      {w.endedAt ? (
                        `${timeInSriLanka(w.endedAt)}, ${hoursText(w.minutes)}`
                      ) : w.isNow ? (
                        "now"
                      ) : (
                        <span className="warn">? Forgot to clock out</span>
                      )}
                    </span>
                    {!w.isNow && (
                      <details open={forgot(w)}>
                        <summary>Correct</summary>
                        <ResultForm action={correctHours} className="row">
                          <input type="hidden" name="id" value={w.id} />
                          <input type="hidden" name="person" value={chosen.id} />
                          <input type="hidden" name="day" value={w.day} />
                          <TimesFields
                            from={timeInSriLanka(w.startedAt)}
                            until={w.endedAt ? timeInSriLanka(w.endedAt) : undefined}
                          />
                          <button>Save</button>
                          <button name="do" value="remove" className="plain" formNoValidate>
                            Remove
                          </button>
                        </ResultForm>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            {chosen.clocksIn && (
              <section className="card">
                <h2>Add hours</h2>
                <p>For a day when {chosen.name} forgot to clock in.</p>
                <ResultForm action={correctHours} className="row" key={own.length}>
                  <input type="hidden" name="person" value={chosen.id} />
                  <label>
                    Day
                    <input name="day" type="date" required max={today} />
                  </label>
                  <TimesFields />
                  <button>Add</button>
                </ResultForm>
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}

const TimesFields = ({ from, until }: { from?: string; until?: string }) => (
  <>
    <label>
      From
      <input name="from" type="time" required defaultValue={from} />
    </label>
    <label>
      Until
      <input name="until" type="time" required defaultValue={until} />
    </label>
  </>
);
