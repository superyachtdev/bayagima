import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { moveBooking, openAgain, recordPayment, stopWaiting } from "../../hotel-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Cancel } from "@/components/staff/cancel";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describeStay, type Booking } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { readStay } from "@/lib/front-desk";
import { readHotel, type Hotel, type Room } from "@/lib/hotel";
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
  const owed = b.totalCents - b.paidCents;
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
          <Fact name="Status">{STATUS[b.status]}</Fact>
          <Fact name="Dates">{describeStay(b)}</Fact>
          <Fact name="Room">{room ? `${room.name}, ${type.name}` : type.name}</Fact>
          {b.note && <Fact name={isClosed ? "Why" : "Note"}>{b.note}</Fact>}
          {!isClosed && (
            <>
              <Fact name="Guests">
                {b.adults} {b.adults === 1 ? "adult" : "adults"}
                {b.children > 0 && `, ${b.children} ${b.children === 1 ? "child" : "children"}`}
              </Fact>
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
                {say(b.totalCents)}, {say(b.paidCents)} paid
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
            <h2>Money</h2>
            <p>
              {owed > 0 && `Still to pay: ${say(owed)}.`}
              {owed === 0 && "Paid in full."}
              {owed < 0 && `The guest has paid ${say(-owed)} too much. Give it back, then save it here.`}
            </p>
            {owed !== 0 && (
              <ResultForm action={recordPayment} className="row" key={owed}>
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="way" value={owed > 0 ? "in" : "back"} />
                <label>
                  {owed > 0 ? "Amount received" : "Amount given back"}
                  <input
                    name="amount"
                    inputMode="decimal"
                    required
                    defaultValue={Math.abs(owed) / 100}
                  />
                </label>
                <label>
                  How
                  <select name="method">
                    <option value="cash">Cash</option>
                    <option value="card machine">Card machine</option>
                    <option value="bank transfer">Bank transfer</option>
                  </select>
                </label>
                <button>{owed > 0 ? "Save payment" : "Save"}</button>
              </ResultForm>
            )}
          </>
        )}

        {(b.status === "confirmed" || isClosed) && room && (
          <>
            <h2>Change the dates or the room</h2>
            <Change booking={b} room={room} hotel={hotel} manager={who.role === "manager"} />
          </>
        )}

        {isClosed && (
          <form action={openAgain}>
            <h2>Open the room again</h2>
            <input type="hidden" name="id" value={b.id} />
            <button>Open it again</button>
          </form>
        )}
        {b.status === "confirmed" && who.role === "manager" && (
          <Cancel booking={b} today={todayInSriLanka()} />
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
          <input name="arrive" type="date" required defaultValue={b.startsOn} />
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

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}
