import type { Metadata } from "next";
import { assignRoom, markRoom } from "../house-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { MaybeLink } from "@/components/staff/maybe-link";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readRoomsToday, type RoomToday } from "@/lib/housekeeping";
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
  const [all, people] = await Promise.all([readRoomsToday(db, today), checks ? listStaff(db) : []]);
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
                      <ResultForm action={markRoom} className="states">
                        <input type="hidden" name="room" value={r.room.id} />
                        {(Object.keys(STATES) as (keyof typeof STATES)[])
                          .filter((state) => state !== "checked" || checks)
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
