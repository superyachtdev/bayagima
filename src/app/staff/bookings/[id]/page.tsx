import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { setArrivalTime } from "../../guest-actions";
import { moveBooking, openAgain, stopWaiting } from "../../hotel-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Bills } from "@/components/staff/bills";
import { Cancel } from "@/components/staff/cancel";
import { Desk } from "@/components/staff/desk";
import { Fact } from "@/components/staff/fact";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readBills, readExtras } from "@/lib/bills";
import { describeStay, type Booking } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { readPeople, readStay } from "@/lib/front-desk";
import { readHotel, type Hotel, type Room } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readRoomsToday } from "@/lib/housekeeping";
import { money } from "@/lib/rates";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Booking" };

const STATUS = {
  held: "Waiting for payment",
  confirmed: "Booked",
  closed: "Closed room",
  expired: "Never paid, so it ended",
  clashed: "Not possible, and not charged",
  cancelled: "Cancelled",
} satisfies Record<Booking["status"], string>;

export default async function HotelBookingPage({ params }: PageProps<"/staff/bookings/[id]">) {
  const who = await requireStaff();
  const db = getDb();
  const { id } = await params;
  const [stay, hotel] = await Promise.all([readStay(db, id), readHotel(db)]);
  if (!stay) notFound();
  const { booking: b, type, room } = stay;
  const isManager = who.role === "manager";
  const today = todayInSriLanka();
  const [{ bills, papers }, people, rooms, extras, settings] = await Promise.all([
    readBills(db, b),
    readPeople(db, id),
    b.status === "confirmed" ? readRoomsToday(db, today) : [],
    readExtras(db),
    readSettings(db),
  ]);
  const say = (cents: number) => money(cents, b.currency);
  const isClosed = b.status === "closed";

  return (
    <>
      <Bar who={who} here="/staff/calendar" />
      <main>
        <h1>{isClosed ? `${room?.name} is closed` : b.name || "Unfinished booking"}</h1>
        <p>
          <Link href={`/staff/calendar?from=${b.startsOn}`}>See it on the calendar</Link>
          {b.guestId && (
            <>
              {" · "}
              <Link href={`/staff/guests/${b.guestId}`}>Guest profile</Link>
            </>
          )}
        </p>
        <dl className="facts">
          <Fact name="Status">
            {b.leftAt ? "Checked out" : b.arrivedAt ? "Checked in" : STATUS[b.status]}
          </Fact>
          <Fact name="Dates">{describeStay(b)}</Fact>
          <Fact name="Room">{room ? `${room.name}, ${type.name}` : type.name}</Fact>
          {b.note && <Fact name={isClosed ? "Why" : "Note"}>{b.note}</Fact>}
          {!isClosed && (
            <>
              <Fact name="Guests">
                {b.adults} {b.adults === 1 ? "adult" : "adults"}
                {b.children > 0 && `, ${b.children} ${b.children === 1 ? "child" : "children"}`}
              </Fact>
              {b.arrivalTime && <Fact name="Expected">{b.arrivalTime}</Fact>}
              {b.offerCode && <Fact name="Offer">{b.offerCode}</Fact>}
              {b.email && (
                <Fact name="Email">
                  <a href={`mailto:${b.email}?subject=Your stay at Bayagima, ${b.reference}`}>
                    {b.email}
                  </a>
                </Fact>
              )}
              {b.phone && (
                <Fact name="Phone">
                  <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`}>{b.phone}</a>
                </Fact>
              )}
              <Fact name="Reference">
                {b.reference}, {b.source === "staff" ? "added by staff" : "booked on the website"}
              </Fact>
              <Fact name="Price">
                {say(b.totalCents)}
                {b.extrasCents !== 0 && ` and ${say(b.extrasCents)} for extras`}, {say(b.paidCents)}{" "}
                paid
                {b.refundedCents > 0 && `, ${say(b.refundedCents)} refunded`}
              </Fact>
            </>
          )}
        </dl>

        {b.status === "held" && (
          <>
            <h2>Payment link</h2>
            <p>
              Send this to the guest. It works until{" "}
              {b.heldUntil.toLocaleString("en-GB", {
                timeZone: "Asia/Colombo",
                dateStyle: "medium",
                timeStyle: "short",
              })}
              , Sri Lanka time. Then the room is free again.
            </p>
            <p>
              <code>{`${await siteUrl()}/reserve/booking/${b.id}`}</code>
            </p>
            <ResultForm action={stopWaiting}>
              <input type="hidden" name="id" value={b.id} />
              <button className="plain">Stop waiting and free the room</button>
            </ResultForm>
          </>
        )}

        {b.status === "confirmed" && (
          <>
            <Desk
              booking={b}
              people={people}
              room={rooms.find((r) => r.room.id === room?.id)}
              settled={bills.every((bill) => bill.owedCents === 0)}
              manager={isManager}
              today={today}
            />
            <Bills
              booking={b}
              bills={bills}
              papers={papers}
              extras={extras}
              settings={settings}
              manager={isManager}
            />
          </>
        )}

        {b.status === "confirmed" && !b.arrivedAt && (
          <>
            <h2>When they arrive</h2>
            <ResultForm action={setArrivalTime} className="row">
              <input type="hidden" name="id" value={b.id} />
              <label>
                Time or flight. Guests can also enter this on their booking page
                <input
                  key={b.arrivalTime}
                  name="arrivalTime"
                  maxLength={120}
                  defaultValue={b.arrivalTime}
                />
              </label>
              <button className="plain">Save</button>
            </ResultForm>
          </>
        )}

        {(b.status === "confirmed" || isClosed) && !b.leftAt && room && (
          <>
            <h2>Change the dates or the room</h2>
            <Change booking={b} room={room} hotel={hotel} manager={isManager} />
          </>
        )}

        {isClosed && (
          <form action={openAgain}>
            <h2>Open the room again</h2>
            <input type="hidden" name="id" value={b.id} />
            <button>Open it again</button>
          </form>
        )}
        {b.status === "confirmed" && !b.arrivedAt && isManager && (
          <Cancel booking={b} today={today} />
        )}
      </main>
    </>
  );
}

type ChangeProps = { booking: Booking; room: Room; hotel: Hotel; manager: boolean };

function Change({ booking: b, room, hotel, manager }: ChangeProps) {
  return (
    <ResultForm action={moveBooking} className="row">
      <input type="hidden" name="id" value={b.id} />
      {/* The key starts the fields afresh once the booking has changed. */}
      <Fragment key={[b.startsOn, b.endsOn, room.id, b.totalCents].join()}>
        <label>
          {b.status === "closed" ? "From" : "Arrives"}
          <input name="arrive" type="date" required readOnly={!!b.arrivedAt} defaultValue={b.startsOn} />
        </label>
        <label>
          {b.status === "closed" ? "Open again on" : "Leaves"}
          <input name="leave" type="date" required defaultValue={b.endsOn} />
        </label>
        <label>
          Room
          <select name="room" defaultValue={`${room.roomTypeId}:${room.unit}`}>
            {hotel.types.map((type) => (
              <optgroup key={type.id} label={type.name}>
                {type.rooms.map((r) => (
                  <option key={r.id} value={`${type.id}:${r.unit}`}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {b.status === "confirmed" && (
          <label>
            Price
            <select name="price" defaultValue="keep">
              <option value="keep">Keep {money(b.totalCents, b.currency)}</option>
              <option value="normal">Normal price for the new dates and room</option>
              {manager && <option value="agreed">Agreed total, entered here</option>}
            </select>
          </label>
        )}
        {b.status === "confirmed" && manager && (
          <label>
            Agreed total
            <input name="agreed" inputMode="decimal" />
          </label>
        )}
      </Fragment>
      <button>Save the change</button>
    </ResultForm>
  );
}
