import type { Metadata } from "next";
import { desc } from "drizzle-orm";
import { newLogin, newPassword, removeLogin } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { staffLog } from "@/db/schema";
import { listStaff, LONGEST_PASSWORD, OWNER_ID, SHORTEST_PASSWORD } from "@/lib/staff";

export const metadata: Metadata = { title: "Logins" };

export default async function LoginsPage() {
  const who = await requireStaff("manager");
  const db = getDb();
  const [people, activity] = await Promise.all([
    listStaff(db),
    db.select().from(staffLog).orderBy(desc(staffLog.id)).limit(50),
  ]);

  return (
    <>
      <Bar who={who} here="/staff/logins" />
      <main>
        <Head title="Logins" about="Who can sign in, and what they did lately." />

        <div className="cols">
          <div>
            <section className="card">
              <h2>New login</h2>
              <p>Type a password, or leave it empty and we make up a strong one.</p>
              <ResultForm action={newLogin} className="row">
                <label>
                  Name
                  <input name="name" required maxLength={80} />
                </label>
                <label>
                  Username
                  <input name="username" required maxLength={40} autoCapitalize="none" />
                </label>
                <label>
                  Can do
                  <select name="role" defaultValue="staff">
                    <option value="staff">Staff: bookings, front desk, guest bills</option>
                    <option value="housekeeping">Housekeeping: only cleaning and repairs</option>
                    <option value="service">Kitchen and pool: only food and drink orders</option>
                    <option value="manager">Manager: also rates, refunds, income and logins</option>
                  </select>
                </label>
                <Password />
                <button>Make login</button>
              </ResultForm>
            </section>

            <section className="card">
              <h2>Who can sign in</h2>
              <ul className="list">
                {people.map((p) => (
                  <li key={p.id}>
                    <span>
                      <b>{p.name}</b>
                      <br />
                      {p.username}, {p.role === "service" ? "kitchen and pool" : p.role}
                    </span>
                    {p.id === OWNER_ID ? (
                      <span>Password set in Cloudflare</span>
                    ) : (
                      <div className="turns">
                        <details>
                          <summary>Change password</summary>
                          <ResultForm action={newPassword}>
                            <input type="hidden" name="id" value={p.id} />
                            <input type="hidden" name="username" value={p.username} />
                            <Password />
                            <button>Save password</button>
                          </ResultForm>
                        </details>
                        {p.id !== who.id && (
                          <form action={removeLogin}>
                            <input type="hidden" name="id" value={p.id} />
                            <input type="hidden" name="username" value={p.username} />
                            <button className="plain">Remove</button>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section className="card">
            <h2>Recent activity</h2>
            {activity.length === 0 && <p>Nothing yet.</p>}
            <ul className="list">
              {activity.map((entry) => (
                <li key={entry.id}>
                  <span>
                    {entry.what}
                    <br />
                    <small>
                      {entry.who},{" "}
                      {entry.at.toLocaleString("en-GB", {
                        timeZone: "Asia/Colombo",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </>
  );
}

/** Shown as it is typed, so the manager can pass it on. */
function Password() {
  return (
    <label>
      Password, at least {SHORTEST_PASSWORD} characters
      <input
        name="password"
        minLength={SHORTEST_PASSWORD}
        maxLength={LONGEST_PASSWORD}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="Empty: we make one up"
      />
    </label>
  );
}
