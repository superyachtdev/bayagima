import type { Metadata } from "next";
import { requireStaff } from "../session";
import { bringBackTeamMember, removeTeamMember, saveSalary, saveTeamMember } from "../team-actions";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, formatTime, todayInSriLanka } from "@/lib/dates";
import { rupees } from "@/lib/rupees";
import { readSalaries } from "@/lib/salaries";
import { readAtWork, readTeam, type Person } from "@/lib/team";
import { localMoney } from "@/lib/place";

export const metadata: Metadata = { title: "Manage staff" };

/** Suggestions until the list has its own. Any other position can be typed. */
const USUAL = ["Manager", "Front desk", "Waiter", "Bartender", "Chef", "Housekeeper", "Gardener"];

export default async function TeamPage() {
  const who = await requireStaff("team");
  const db = getDb();
  const today = todayInSriLanka();
  const seesPay = who.can.includes("salaries");
  const [everyone, atWork, pay] = await Promise.all([
    readTeam(db),
    readAtWork(db),
    seesPay ? readSalaries(db, today) : null,
  ]);
  const people = everyone.filter((p) => p.active);
  const left = everyone.filter((p) => !p.active);
  const positions = [...new Set([...people.map((p) => p.position), ...USUAL])];

  return (
    <>
      <Bar who={who} here="/staff/team" />
      <main>
        <Head
          title="Manage staff"
          about="Everyone who works here. Those who use an iPad are in its list when they clock in."
        />
        <datalist id="positions">
          {positions.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>

        <section className="card">
          <h2>Add someone</h2>
          {/* A new key empties the form once they are on the list. */}
          <ResultForm action={saveTeamMember} className="row" key={everyone.length}>
            <Fields />
            {seesPay && (
              <label>
                Salary a month, in {localMoney()}
                <input name="salary" inputMode="decimal" autoComplete="off" placeholder="Can wait" />
              </label>
            )}
            <button>Add</button>
          </ResultForm>
        </section>

        <section className="card">
          <h2>Who works here</h2>
          {people.length === 0 && (
            <p>Nobody yet. Until you add someone, the iPads open without asking who is there.</p>
          )}
          <ul className="list">
            {people.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{p.name}</b> ({p.position})
                  {pay && (
                    <>
                      <br />
                      {pay.has(p.id) ? `${rupees(pay.get(p.id)!.lkr)} a month` : "No salary yet"}
                    </>
                  )}
                  {!p.clocksIn && (
                    <>
                      <br />
                      <small>Doesn’t clock in</small>
                    </>
                  )}
                  {atWork.has(p.id) && (
                    <>
                      <br />
                      <small>Clocked in since {formatTime(atWork.get(p.id)!)}</small>
                    </>
                  )}
                </span>
                <div className="turns">
                  <details>
                    <summary>Change</summary>
                    <ResultForm action={saveTeamMember}>
                      <input type="hidden" name="id" value={p.id} />
                      <Fields person={p} />
                      <button>Save</button>
                    </ResultForm>
                  </details>
                  {pay && (
                    <details>
                      <summary>Salary</summary>
                      <ResultForm action={saveSalary}>
                        <input type="hidden" name="id" value={p.id} />
                        {pay.has(p.id) && (
                          <p>
                            Since{" "}
                            {formatDay(pay.get(p.id)!.fromDay, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                            . Earlier months keep the old salary.
                          </p>
                        )}
                        <label>
                          Salary a month, in {localMoney()}
                          <input
                            name="salary"
                            inputMode="decimal"
                            autoComplete="off"
                            required
                            defaultValue={
                              pay.has(p.id) ? (pay.get(p.id)!.lkr / 100).toLocaleString("en") : ""
                            }
                          />
                        </label>
                        <label>
                          From
                          <input
                            name="from"
                            type="date"
                            required
                            max={today}
                            defaultValue={`${today.slice(0, 7)}-01`}
                          />
                        </label>
                        <button>Save salary</button>
                      </ResultForm>
                    </details>
                  )}
                  <ResultForm action={removeTeamMember}>
                    <input type="hidden" name="id" value={p.id} />
                    <button className="plain">Remove</button>
                  </ResultForm>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {left.length > 0 && (
          <section className="card">
            <details>
              <summary>No longer here ({left.length})</summary>
              <ul className="list">
                {left.map((p) => (
                  <li key={p.id}>
                    <span>
                      {p.name} ({p.position})
                    </span>
                    <ResultForm action={bringBackTeamMember}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className="plain">Bring back</button>
                    </ResultForm>
                  </li>
                ))}
              </ul>
            </details>
          </section>
        )}
      </main>
    </>
  );
}

const Fields = ({ person }: { person?: Person }) => (
  <>
    <label>
      Name
      <input name="name" required maxLength={80} autoComplete="off" defaultValue={person?.name} />
    </label>
    <label>
      Position
      <input
        name="position"
        required
        maxLength={60}
        autoComplete="off"
        list="positions"
        defaultValue={person?.position}
      />
    </label>
    <label className="tick">
      <input type="checkbox" name="clocksIn" defaultChecked={person?.clocksIn ?? true} />
      Clocks in on the iPad
    </label>
  </>
);
