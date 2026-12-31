import type { Metadata } from "next";
import Link from "next/link";
import { newGroup } from "../actions";
import { RoomsWanted } from "./rooms-wanted";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describeStay } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { readHotel } from "@/lib/hotel";
import { readGroupsAhead } from "@/lib/room-groups";

export const metadata: Metadata = { title: "Weddings and groups" };

export default async function RoomGroupsPage() {
  const who = await requireStaff("bookings");
  const db = getDb();
  const today = todayInSriLanka();
  const [groups, hotel] = await Promise.all([readGroupsAhead(db, today), readHotel(db)]);
  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title="Weddings and groups"
          about="Keep several rooms for one organiser, and fill in the guests as you hear their names."
        />
        {groups.length > 0 && (
          <section className="card">
            <ul className="list">
              {groups.map(({ group, from, until, rooms, unnamed }) => (
                <li key={group.id}>
                  <span>
                    <Link href={`/staff/bookings/groups/${group.id}`}>{group.name}</Link>
                    <br />
                    <small>{describeStay({ startsOn: from, endsOn: until })}</small>
                  </span>
                  <span>
                    {rooms} {rooms === 1 ? "room" : "rooms"}
                    {unnamed > 0 && `, ${unnamed} without a name`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.length === 0 && <p className="card none">No groups are coming.</p>}
        {who.can.includes("book") && (
          <section className="card">
            <details className="fold">
              <summary>Add a group</summary>
              <ResultForm action={newGroup}>
                <div className="row">
                  <label>
                    Name of the group
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={120}
                      placeholder="Perera wedding"
                    />
                  </label>
                  <label>
                    Organiser
                    <input name="organiser" required minLength={2} maxLength={120} />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" maxLength={254} />
                  </label>
                  <label>
                    Phone
                    <input name="phone" type="tel" maxLength={40} />
                  </label>
                </div>
                <RoomsWanted hotel={hotel} today={today} />
                <div className="row">
                  {who.can.includes("agree-price") ? (
                    <label>
                      % off the usual price
                      <input
                        name="percentOff"
                        type="number"
                        min={0}
                        max={90}
                        required
                        defaultValue={0}
                      />
                    </label>
                  ) : (
                    <input type="hidden" name="percentOff" value="0" />
                  )}
                  <label>
                    Names due by, if you want a reminder to give rooms back
                    <input name="releaseOn" type="date" min={today} />
                  </label>
                </div>
                <label>
                  Notes
                  <textarea name="notes" rows={2} maxLength={2000} />
                </label>
                <button>Keep the rooms</button>
              </ResultForm>
            </details>
          </section>
        )}
      </main>
    </>
  );
}
