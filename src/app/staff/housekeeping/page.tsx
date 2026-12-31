import type { Metadata } from "next";
import { assignRoom, markRoom, saveCleanLists, shareRooms } from "../house-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Cleaned, CleanList } from "@/components/staff/clean-list";
import { Head, Tabs } from "@/components/staff/head";
import { MaybeLink } from "@/components/staff/maybe-link";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { listFor, readCleanings, readRoomsToday, type RoomToday } from "@/lib/housekeeping";
import { listStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Housekeeping" };

const STATES = { dirty: "Dirty", clean: "Clean", checked: "Checked" };

/** What to clean today. Made for a phone, and it never says who the guests are. */
export default async function HousekeepingPage({ searchParams }: PageProps<"/staff/housekeeping">) {
  const who = await requireStaff("housekeeping");
  const checks = who.can.includes("room-checks");
  const db = getDb();
  const today = todayInSriLanka();
  const mine = (await searchParams).mine === "1";
  const [all, people, settings, cleanings] = await Promise.all([
    readRoomsToday(db, today),
    checks ? listStaff(db) : [],
    readSettings(db),
    readCleanings(db, new Date(`${today}T00:00:00+05:30`)),
  ]);
  const rooms = all.filter((r) => !mine || r.room.cleanerId === who.id);
  const dirty = rooms.filter((r) => r.cleaning === "dirty" && !r.closed);
  // Rooms that someone is waiting for come first.
  dirty.sort((a, b) => Number(b.arrivesToday) - Number(a.arrivesToday));
  const groups = [
    { name: "To clean", rooms: dirty },
    { name: "To check", rooms: rooms.filter((r) => r.cleaning === "clean" && !r.closed) },
    { name: "Ready", rooms: rooms.filter((r) => r.cleaning === "checked" && !r.closed) },
    { name: "Closed", rooms: rooms.filter((r) => r.closed) },
  ];

  return (
    <>
      <Bar who={who} here="/staff/housekeeping" />
      <main>
        <Head
          title="Housekeeping"
          about={`${formatDay(today, { weekday: "long", day: "numeric", month: "long" })}. ${dirty.length} to clean, ${groups[1].rooms.length} to check, ${groups[2].rooms.length} ready.`}
        />
        <Tabs
          label="Rooms to show"
          tabs={[
            { name: "All rooms", href: "/staff/housekeeping", here: !mine },
            { name: "My rooms", href: "/staff/housekeeping?mine=1", here: mine },
          ]}
        />
        {rooms.length === 0 && <p>No rooms are assigned to you.</p>}
        {groups.map(
          (group) =>
            group.rooms.length > 0 && (
              <section key={group.name}>
                <h2>
                  {group.name} ({group.rooms.length})
                </h2>
                <div className="rooms">
                  {group.rooms.map((r) => (
                    <article
                      key={r.room.id}
                      className={r.closed ? undefined : `is-${r.cleaning}-room`}
                    >
                      <h3>{r.room.name}</h3>
                      <p>
                        {r.type}. {whatHappens(r)}
                        {r.cleaner && ` For ${r.cleaner}.`}
                      </p>
                      {r.repairs > 0 && (
                        <p>
                          <MaybeLink href={who.can.includes("repairs") && "/staff/repairs"}>
                            {r.repairs} open {r.repairs === 1 ? "repair" : "repairs"}
                          </MaybeLink>
                        </p>
                      )}
                      {checks && r.cleaning === "clean" && cleanings.has(r.room.id) && (
                        <Cleaned {...cleanings.get(r.room.id)!} />
                      )}
                      {r.cleaning === "dirty" && !r.closed && (
                        <CleanList room={r} list={listFor(settings, r)} />
                      )}
                      <ResultForm action={markRoom} className="states">
                        <input type="hidden" name="room" value={r.room.id} />
                        {(Object.keys(STATES) as (keyof typeof STATES)[])
                          .filter((state) => state !== "checked" || checks)
                          // With a list, the button is at the end of it.
                          .filter(
                            (state) =>
                              checks ||
                              state !== "clean" ||
                              r.cleaning !== "dirty" ||
                              listFor(settings, r).length === 0,
                          )
                          .map((state) => (
                            <button
                              key={state}
                              name="cleaning"
                              value={state}
                              aria-pressed={r.cleaning === state}
                              className={r.cleaning === state ? `is-${state}` : "plain"}
                            >
                              {STATES[state]}
                            </button>
                          ))}
                      </ResultForm>
                      {checks && (
                        <details>
                          <summary>Who cleans it</summary>
                          <ResultForm action={assignRoom} className="row">
                            <input type="hidden" name="room" value={r.room.id} />
                            <label>
                              Name
                              <select
                                name="cleaner"
                                defaultValue={r.room.cleanerId ?? ""}
                                key={r.room.cleanerId}
                              >
                                <option value="">Nobody yet</option>
                                {people.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button className="plain">Save</button>
                          </ResultForm>
                        </details>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ),
        )}
        {checks && (
          <section className="card">
            {dirty.length > 0 && people.length > 0 && (
              <details className="fold">
                <summary>Share out today’s rooms</summary>
                <ResultForm action={shareRooms}>
                  <p>Tick who cleans today. Everyone gets about the same work.</p>
                  <div className="turns">
                    {people.map((p) => (
                      <label key={p.id} className="tick">
                        <input
                          type="checkbox"
                          name="cleaner"
                          value={p.id}
                          defaultChecked={all.some((r) => r.room.cleanerId === p.id)}
                        />
                        {p.name}
                      </label>
                    ))}
                  </div>
                  <button>Share them out</button>
                </ResultForm>
              </details>
            )}
            <details className="fold">
              <summary>Cleaning checklists</summary>
              <ResultForm action={saveCleanLists}>
                <p>
                  One thing on each line. Whoever cleans ticks them off, and can add a photo. Leave
                  a list empty to go without.
                </p>
                <div className="halves">
                  <label>
                    When the guest leaves
                    <textarea
                      name="leaving"
                      rows={8}
                      defaultValue={settings.cleanLeaving.join("\n")}
                      placeholder={"Fresh sheets and towels\nBathroom\nMinibar\nTerrace"}
                    />
                  </label>
                  <label>
                    When the guest stays
                    <textarea
                      name="staying"
                      rows={8}
                      defaultValue={settings.cleanStaying.join("\n")}
                      placeholder={"Make the bed\nTowels\nWater"}
                    />
                  </label>
                </div>
                <button>Save</button>
              </ResultForm>
            </details>
          </section>
        )}
      </main>
    </>
  );
}

function whatHappens(r: RoomToday): string {
  if (r.closed) return "Closed today.";
  const now = r.leavesToday
    ? "The guest leaves today."
    : r.hasGuest
      ? "The guest stays."
      : "Empty.";
  return r.arrivesToday ? `${now} Someone arrives today.` : now;
}
