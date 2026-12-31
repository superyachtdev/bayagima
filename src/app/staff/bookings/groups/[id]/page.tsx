import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { editGroup, giveBack, moreRooms, setSleeper } from "../../actions";
import { RoomsWanted } from "../rooms-wanted";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PrintButton } from "@/components/staff/print-button";
import { ResultForm } from "@/components/staff/result-form";
import { State } from "@/components/staff/state";
import { Tile } from "@/components/staff/tile";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { describeStay } from "@/lib/bookings";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readHotel } from "@/lib/hotel";
import { money, sumOf } from "@/lib/rates";
import { isUnnamed, readRoomGroup } from "@/lib/room-groups";
import { siteUrl } from "@/lib/site-url";
import { isFirst } from "@/lib/place";

export const metadata: Metadata = { title: "Group" };

/** One wedding or group: its rooms, who sleeps in them, and what is still to pay. */
export default async function RoomGroupPage({ params }: PageProps<"/staff/bookings/groups/[id]">) {
  const who = await requireStaff("bookings");
  const db = getDb();
  const { id } = await params;
  const [found, hotel] = await Promise.all([readRoomGroup(db, id), readHotel(db)]);
  if (!found) notFound();
  const { group } = found;
  const today = todayInSriLanka();
  const rooms = found.rooms.filter((r) => r.booking.status === "confirmed");
  const unnamed = rooms.filter((r) => isUnnamed(group, r.booking));
  const free = unnamed.filter((r) => r.booking.paidCents === 0 && r.booking.extrasCents === 0);
  const shared = rooms.filter((r) => r.booking.groupId);
  const sum = (of: (b: (typeof rooms)[number]["booking"]) => number) =>
    sumOf(rooms.map((r) => ({ cents: of(r.booking) })));
  const currency = rooms[0]?.booking.currency ?? "usd";
  const from = rooms[0]?.booking.startsOn;
  const until = rooms.map((r) => r.booking.endsOn).sort().at(-1);
  const day = (d: string) => formatDay(d, { day: "numeric", month: "short", year: "numeric" });
  const mayBook = who.can.includes("book");

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title={group.name}
          about={[group.organiser, group.email, group.phone].filter(Boolean).join(", ")}
        >
          <PrintButton label="Print the room list" />
          <Link href="/staff/bookings/groups" className="as-button plain">
            All groups
          </Link>
        </Head>
        <dl className="tiles">
          <Tile name="First night" value={from ? day(from) : "None"}>
            {until && `Until ${day(until)}`}
          </Tile>
          <Tile name="Rooms" value={rooms.length}>
            {unnamed.length > 0 && `${unnamed.length} without a name`}
          </Tile>
          <Tile name="Total" value={money(sum((b) => b.totalCents + b.extrasCents), currency)}>
            {group.percentOff > 0 && `${group.percentOff}% off`}
          </Tile>
          <Tile name="Still to pay" value={money(sum(owedOf), currency)} />
        </dl>
        {group.releaseOn && unnamed.length > 0 && (
          <p className={group.releaseOn <= today ? "bad" : "good"}>
            Names are due by{" "}
            {formatDay(group.releaseOn, { day: "numeric", month: "long", year: "numeric" })}.
          </p>
        )}

        <section className="card">
          <h2>Rooms</h2>
          <ul className="list">
            {rooms.map(({ booking: b, room, type }) => (
              <li key={b.id}>
                <div className="wide">
                  <Link href={`/staff/bookings/${b.id}`}>{room || type}</Link>,{" "}
                  {isUnnamed(group, b) ? "no name yet" : <b>{b.name}</b>} <State of={b} />
                  <br />
                  <small>
                    {type}, {describeStay(b)}, {money(b.totalCents, b.currency)}
                    {!b.groupId && ", pays for the room"}
                  </small>
                  {mayBook && !b.arrivedAt && (
                    <details className="fold no-print">
                      <summary>{isUnnamed(group, b) ? "Add the guest" : "Change the guest"}</summary>
                      <ResultForm action={setSleeper} className="row">
                        <input type="hidden" name="id" value={b.id} />
                        <input type="hidden" name="group" value={group.id} />
                        <label>
                          Full name
                          <input
                            name="name"
                            required
                            minLength={2}
                            maxLength={120}
                            defaultValue={isUnnamed(group, b) ? "" : b.name}
                          />
                        </label>
                        <label>
                          Email, only if they pay for the room themselves
                          <input
                            name="email"
                            type="email"
                            maxLength={254}
                            defaultValue={b.groupId ? "" : b.email}
                          />
                        </label>
                        <label>
                          Phone
                          <input
                            name="phone"
                            type="tel"
                            maxLength={40}
                            defaultValue={b.phone === group.phone ? "" : b.phone}
                          />
                        </label>
                        <button>Save</button>
                      </ResultForm>
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="cols no-print">
          <section className="card">
            <h2>Details</h2>
            <ResultForm action={editGroup}>
              <input type="hidden" name="id" value={group.id} />
              <fieldset disabled={!mayBook}>
                <div className="row">
                  <label>
                    Name of the group
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={120}
                      defaultValue={group.name}
                    />
                  </label>
                  <label>
                    Names due by
                    <input name="releaseOn" type="date" defaultValue={group.releaseOn ?? ""} />
                  </label>
                </div>
                <label>
                  Notes
                  <textarea name="notes" rows={3} maxLength={2000} defaultValue={group.notes} />
                </label>
                {mayBook && <button>Save</button>}
              </fieldset>
            </ResultForm>
          </section>
          <div>
            {shared.length > 0 && isFirst() && (
              <section className="card">
                <h2>Organiser’s page</h2>
                <p>
                  The organiser sees their {shared.length === 1 ? "room" : `${shared.length} rooms`}{" "}
                  here, and can pay for them by card.
                </p>
                <p>
                  <code>{`${await siteUrl()}/reserve/booking/${shared[0].booking.groupId}`}</code>
                </p>
              </section>
            )}
            {mayBook && (
              <section className="card">
                <details className="fold">
                  <summary>Add more rooms</summary>
                  <ResultForm action={moreRooms} key={rooms.length}>
                    <input type="hidden" name="id" value={group.id} />
                    <RoomsWanted hotel={hotel} today={today} arrive={from} leave={until} />
                    <button>Add them</button>
                  </ResultForm>
                </details>
                {free.length > 0 && who.can.includes("hotel-refunds") && (
                  <details className="fold">
                    <summary>Give back rooms without a name</summary>
                    <ResultForm action={giveBack}>
                      <input type="hidden" name="id" value={group.id} />
                      <p>
                        {free.length === 1
                          ? "One room has no name and nothing paid. Others can then book it."
                          : `${free.length} rooms have no name and nothing paid. Others can then book them.`}
                      </p>
                      <button className="stop">Give them back</button>
                    </ResultForm>
                  </details>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
