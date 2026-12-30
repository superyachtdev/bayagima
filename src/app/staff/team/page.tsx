import type { Metadata } from "next";
import { requireStaff } from "../session";
import { bringBackTeamMember, removeTeamMember, saveTeamMember } from "../team-actions";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatTime } from "@/lib/dates";
import { readAtWork, readTeam, type Person } from "@/lib/team";

export const metadata: Metadata = { title: "Manage staff" };

/** Suggestions until the list has its own. Any other position can be typed. */
const USUAL = ["Manager", "Front desk", "Waiter", "Bartender", "Chef", "Housekeeper", "Gardener"];

export default async function TeamPage() {
  const who = await requireStaff("team");
  const db = getDb();
  const [everyone, atWork] = await Promise.all([readTeam(db), readAtWork(db)]);
  const people = everyone.filter((p) => p.active);
  const left = everyone.filter((p) => !p.active);
  const positions = [...new Set([...people.map((p) => p.position), ...USUAL])];

  return (
    <>
      <Bar who={who} here="/staff/team" />
      <main>
        <Head
          title="Manage staff"
          about="These names are in the list when someone clocks in on a shared iPad."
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
  </>
);
