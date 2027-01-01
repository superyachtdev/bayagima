import type { Metadata } from "next";
import Link from "next/link";
import { desc } from "drizzle-orm";
import { changeGroup, newLogin, newPassword, removeLogin, resetApp } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { staffLog } from "@/db/schema";
import {
  listStaff,
  LONGEST_PASSWORD,
  mayManage,
  OWNER_ID,
  readGroups,
  SHORTEST_PASSWORD,
} from "@/lib/staff";
import { nameOnly, whatWithNames } from "@/lib/staff-names";
import { readWithApp } from "@/lib/two-step";
import { FIRST, place } from "@/lib/place";

export const metadata: Metadata = { title: "Logins" };

export default async function LoginsPage() {
  const who = await requireStaff("logins");
  const db = getDb();
  const [people, groups, activity, withApp] = await Promise.all([
    listStaff(db),
    readGroups(db),
    db.select().from(staffLog).orderBy(desc(staffLog.id)).limit(50),
    readWithApp(db),
  ]);

  const options = groups
    .filter((g) => mayManage(who, g))
    .map((g) => (
      <option key={g.id} value={g.id}>
        {g.name}
      </option>
    ));

  return (
    <>
      <Bar who={who} here="/staff/logins" />
      <main>
        <Head title="Logins" about="Who can sign in, and what they did lately.">
          {who.id === OWNER_ID && (
            <Link href="/staff/groups" className="as-button plain">
              Groups and permissions
            </Link>
          )}
        </Head>

        <div className="cols">
          <div>
            <section className="card">
              <h2>New login</h2>
              <p>Type a password, or leave it empty and we make up a strong one.</p>
              <ResultForm action={newLogin} className="row">
                <label>
                  Full name
                  <input name="name" required maxLength={80} />
                </label>
                <label>
                  Username, for signing in
                  <input name="username" required maxLength={40} autoCapitalize="none" />
                </label>
                <label>
                  Group
                  <select name="groupId" required defaultValue="">
                    <option value="" disabled>
                      Choose
                    </option>
                    {options}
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
                      {p.group}
                      {p.twoStep && !p.visits && (
                        <>
                          <br />
                          <small>
                            {withApp.has(p.id)
                              ? "Signs in with an authenticator app"
                              : "Sets up an authenticator app at the next sign-in"}
                          </small>
                        </>
                      )}
                    </span>
                    {p.visits && p.id !== OWNER_ID ? (
                      <span>Signs in at {FIRST.name}</span>
                    ) : p.id === OWNER_ID ? (
                      <span>Password set in Cloudflare</span>
                    ) : !mayManage(who, p) ? (
                      <span>Only the owner can change this one</span>
                    ) : (
                      <div className="turns">
                        <details>
                          <summary>Change password</summary>
                          <p>
                            Signs in with the username <b>{p.username}</b>.
                          </p>
                          <ResultForm action={newPassword}>
                            <input type="hidden" name="id" value={p.id} />
                            <Password />
                            <button>Save password</button>
                          </ResultForm>
                        </details>
                        {p.id !== who.id && (
                          <details>
                            <summary>Change group</summary>
                            <ResultForm action={changeGroup}>
                              <input type="hidden" name="id" value={p.id} />
                              <label>
                                Group
                                <select
                                  name="groupId"
                                  required
                                  key={p.groupId}
                                  defaultValue={p.groupId ?? ""}
                                >
                                  <option value="" disabled>
                                    Choose
                                  </option>
                                  {options}
                                </select>
                              </label>
                              <button>Save group</button>
                            </ResultForm>
                          </details>
                        )}
                        {p.id !== who.id && p.twoStep && withApp.has(p.id) && (
                          <details>
                            <summary>Lost phone</summary>
                            <p>
                              First make sure it is really {p.name} who asks. They are signed out,
                              and set up the app again with their password.
                            </p>
                            <ResultForm action={resetApp}>
                              <input type="hidden" name="id" value={p.id} />
                              <button>Reset their app</button>
                            </ResultForm>
                          </details>
                        )}
                        {p.id !== who.id && (
                          <form action={removeLogin}>
                            <input type="hidden" name="id" value={p.id} />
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
                    {whatWithNames(entry.what, people)}
                    <br />
                    <small>
                      {nameOnly(entry.who)},{" "}
                      {entry.at.toLocaleString("en-GB", {
                        timeZone: place().timeZone,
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
