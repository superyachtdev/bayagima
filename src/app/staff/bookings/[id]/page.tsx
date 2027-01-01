import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Fragment } from "react";
import { setArrivalTime } from "../../guest-actions";
import { addPaper, removePaper, saveBookingContact, saveDoorCode, splitRooms } from "../actions";
import { moveBooking, openAgain, stopWaiting } from "../../hotel-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { Slip } from "@/components/staff/slip";
import { State } from "@/components/staff/state";
import { Bills } from "@/components/staff/bills";
import { CameFrom } from "@/components/staff/came-from";
import { Cancel, NoShow } from "@/components/staff/cancel";
import { Desk } from "@/components/staff/desk";
import { Fact } from "@/components/staff/fact";
import { HoldCard } from "@/components/staff/hold";
import { Icon } from "@/components/staff/icon";
import { Tile } from "@/components/staff/tile";
import { MaybeLink } from "@/components/staff/maybe-link";
import { StaffPhoto } from "@/components/staff/job-tabs";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { owedOf, readBills, readExtras } from "@/lib/bills";
import { readGroup, type Booking } from "@/lib/bookings";
import { addDays, formatDay, nightsBetween, timeInSriLanka, todayInSriLanka, type Day, leavesOn } from "@/lib/dates";
import { readPeople, readStay } from "@/lib/front-desk";
import { readHotel, type Hotel, type Room } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readRoomsToday } from "@/lib/housekeeping";
import { readStepsOn } from "@/lib/orders";
import type { Permission } from "@/lib/permissions";
import { money, stayLength } from "@/lib/rates";
import { inRupees, rupees } from "@/lib/rupees";
import { PARTNER_KINDS, readPartner, readPartners, commissionOf } from "@/lib/partners";
import { listPhotos } from "@/lib/photos";
import { readRoomGroup } from "@/lib/room-groups";
import { sourceOf } from "@/lib/sources";
import { readLogOf } from "@/lib/staff";
import { siteUrl } from "@/lib/site-url";
import { readTable } from "@/lib/tables";
import { isFirst, place, zoneName } from "@/lib/place";

export const metadata: Metadata = { title: "Booking" };

export default async function HotelBookingPage({ params }: PageProps<"/staff/bookings/[id]">) {
  const who = await requireStaff("bookings");
  const db = getDb();
  const { id } = await params;
  const [stay, hotel] = await Promise.all([readStay(db, id), readHotel(db)]);
  if (!stay) {
    if (await readTable(db, id)) redirect(`/staff/simple/tables/${id}`);
    notFound();
  }
  const { booking: b, type, room, rooms: roomsOn } = stay;
  const may = (p: Permission) => who.can.includes(p);
  const today = todayInSriLanka();
  const [{ bills, papers }, people, rooms, extras, settings, steps, group, partners, wedding, history, papersOf] = await Promise.all([
    readBills(db, b),
    readPeople(db, id),
    b.status === "confirmed" ? readRoomsToday(db, today) : [],
    readExtras(db),
    readSettings(db),
    readStepsOn(db, id),
    readGroup(db, id),
    readPartners(db),
    b.roomGroupId ? readRoomGroup(db, b.roomGroupId) : null,
    readLogOf(db, b.reference),
    may("check-in") ? listPhotos(db, "booking", id) : [],
  ]);
  const partner = b.partnerId ? await readPartner(db, b.partnerId) : null;
  const together = wedding ? [] : group.filter((o) => o.id !== id);
  const say = (cents: number) => money(cents, b.currency);
  const owedLkr = bills.reduce(
    (sum, bill) => sum + (inRupees(bill, settings.rupees)?.owed ?? 0),
    0,
  );
  const isClosed = b.status === "closed";
  const isHold = b.status === "on-hold" || b.status === "released";
  // Only a booking that stands has something to pay.
  const owed = b.status === "confirmed" ? owedOf(b) : 0;
  const date = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title={
            <>
              {isClosed ? `${room?.name} is closed` : b.name || "Unfinished booking"}{" "}
              <State of={b} />
            </>
          }
          about={`${b.reference}, ${sourceOf(b).toLowerCase()}`}
        >
          <Link href={`/staff/calendar?from=${b.startsOn}`} className="as-button plain">
            <Icon name="calendar" /> On the calendar
          </Link>
          {!isClosed && !isHold && may("messages") && (
            <Link href={`/staff/bookings/${b.id}/comms`} className="as-button plain">
              <Icon name="emails" /> Guest comms
            </Link>
          )}
          {b.guestId && may("guests") && (
            <Link href={`/staff/guests/${b.guestId}`} className="as-button plain">
              <Icon name="guests" /> Guest profile
            </Link>
          )}
        </Head>

        <dl className="tiles">
          <Tile name="Arrives" value={date(b.startsOn)}>
            {formatDay(b.startsOn, { weekday: "long" })}
            {b.arrivalTime && `, ${b.arrivalTime}`}
          </Tile>
          <Tile name="Leaves" value={date(leavesOn(b))}>
            {formatDay(leavesOn(b), { weekday: "long" })}, {stayLength(b)}
          </Tile>
          <Tile name="Room" value={roomsOn.join(", then ") || "None"}>
            {type.name}
          </Tile>
          {!isClosed && !isHold && (
            <Tile name={owed < 0 ? "We owe the guest" : "Still to pay"} value={say(Math.abs(owed))}>
              {owed !== 0 && owedLkr !== 0 && `${rupees(Math.abs(owedLkr))}, `}
              of {say(b.totalCents + b.extrasCents)}
            </Tile>
          )}
        </dl>

        <div className="cols">
          <div>
            {b.status === "held" && isFirst() && may("book") && (
              <section className="card">
                <h2>Payment link</h2>
                <p>
                  Send this to the guest. It works until{" "}
                  {b.heldUntil.toLocaleString("en-GB", {
                    timeZone: place().timeZone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  , {zoneName()}. Then the room is free again.
                </p>
                <p>
                  <code>{`${await siteUrl()}/reserve/booking/${b.groupId ?? b.id}`}</code>
                </p>
                <ResultForm action={stopWaiting}>
                  <input type="hidden" name="id" value={b.id} />
                  <button className="plain">Stop waiting and free the room</button>
                </ResultForm>
              </section>
            )}

            {isHold && (
              <section className="card">
                <h2>{b.status === "released" ? "This hold has ended" : "On hold, without payment"}</h2>
                <p>
                  {b.status === "released"
                    ? "The room is no longer kept for them. You can still make a booking if a room is free."
                    : `Nobody else can book the room until ${date(todayInSriLanka(b.heldUntil))}, ${timeInSriLanka(b.heldUntil)}. Then it is free again by itself.`}
                </p>
                {may("book") &&
                  (b.status === "released" ? (
                    <Link href={`/staff/bookings/new?hold=${b.id}`} className="as-button">
                      Make it a booking
                    </Link>
                  ) : (
                    <HoldCard
                      id={b.id}
                      kept={{
                        name: b.name,
                        phone: b.phone,
                        note: b.note,
                        day: todayInSriLanka(b.heldUntil),
                        time: timeInSriLanka(b.heldUntil),
                      }}
                      today={today}
                      arrive={b.startsOn}
                    />
                  ))}
              </section>
            )}

            {b.status === "confirmed" && (
              <>
                {may("check-in") && (
                  <Desk
                    booking={b}
                    people={people}
                    room={rooms.find((r) => r.room.id === room?.id)}
                    settled={bills.every((bill) => bill.owedCents === 0)}
                    mayOwe={may("leave-owing")}
                    today={today}
                  />
                )}
                <Bills
                  booking={b}
                  bills={bills}
                  steps={steps}
                  papers={papers}
                  extras={extras}
                  settings={settings}
                  can={who.can}
                />
              </>
            )}

            {may("book") && b.status === "confirmed" && !b.arrivedAt && (
              <section className="card">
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
              </section>
            )}

            {may("check-in") && b.status === "confirmed" && !b.leftAt && (
              <details className="card">
                <summary>Door code{b.doorCode && `: ${b.doorCode}`}</summary>
                <ResultForm action={saveDoorCode} className="row">
                  <input type="hidden" name="id" value={b.id} />
                  <label>
                    For a lock with a code. The guest sees it on their booking page from the day they
                    arrive, once everything is paid
                    <input
                      name="doorCode"
                      maxLength={40}
                      defaultValue={b.doorCode}
                      autoComplete="off"
                    />
                  </label>
                  <button className="plain">Save</button>
                </ResultForm>
              </details>
            )}

            {(((b.status === "confirmed" || b.status === "on-hold") && may("book")) || (isClosed && may("close-rooms"))) &&
              !b.leftAt &&
              room && (
                <section className="card">
                  <h2>Change the dates or the room</h2>
                  <Change booking={b} room={room} hotel={hotel} mayAgree={may("agree-price")} />
                  {b.status === "confirmed" && nightsBetween(b.startsOn, b.endsOn) > 1 && (
                    <details className="fold">
                      <summary>Change rooms on the way</summary>
                      <ResultForm action={splitRooms} className="row">
                        <input type="hidden" name="id" value={b.id} />
                        <label>
                          They move on
                          <input
                            name="from"
                            type="date"
                            required
                            min={addDays(b.startsOn > today ? b.startsOn : today, 1)}
                            max={addDays(b.endsOn, -1)}
                          />
                        </label>
                        <label>
                          To
                          <select name="room">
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
                        <button className="plain">Plan the move</button>
                      </ResultForm>
                      <p>The price stays the same.</p>
                    </details>
                  )}
                </section>
              )}

            {isClosed && may("close-rooms") && (
              <form action={openAgain} className="card">
                <h2>Open the room again</h2>
                <p>Guests can then book it on these nights.</p>
                <input type="hidden" name="id" value={b.id} />
                <button>Open it again</button>
              </form>
            )}
            {b.status === "confirmed" && !b.arrivedAt && may("hotel-refunds") && (
              <section className="card">
                <Cancel booking={b} today={today} />
                {b.startsOn <= today && <NoShow booking={b} />}
              </section>
            )}
          </div>

          {!isClosed && (
            <section className="card">
              <h2>Details</h2>
              <dl className="facts">
                {!isHold && (
                  <Fact name="Guests">
                    {b.adults} {b.adults === 1 ? "adult" : "adults"}
                    {b.children > 0 && `, ${b.children} ${b.children === 1 ? "child" : "children"}`}
                  </Fact>
                )}
                {b.phone && (
                  <Fact name="Phone">
                    <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`}>{b.phone}</a>
                  </Fact>
                )}
                {b.email && (
                  <Fact name="Email">
                    <a href={`mailto:${b.email}?subject=Your stay at ${place().name}, ${b.reference}`}>
                      {b.email}
                    </a>
                  </Fact>
                )}
                {b.note && <Fact name="Note">{b.note}</Fact>}
                {b.planName && <Fact name="Rate">{b.planName}</Fact>}
                {together.length > 0 && (
                  <Fact name="Booked together with">
                    {together.map((o, i) => (
                      <Fragment key={o.id}>
                        {i > 0 && ", "}
                        <Link href={`/staff/bookings/${o.id}`}>{o.reference}</Link>
                      </Fragment>
                    ))}
                  </Fact>
                )}
                {wedding && (
                  <Fact name="Part of">
                    <Link href={`/staff/bookings/groups/${wedding.group.id}`}>
                      {wedding.group.name}
                    </Link>
                  </Fact>
                )}
                {partner && (
                  <Fact name={PARTNER_KINDS[partner.kind]}>
                    <MaybeLink href={may("partners") && `/staff/bookings/partners/${partner.id}`}>
                      {partner.name}
                    </MaybeLink>
                    {b.commissionPercent > 0 &&
                      `, ${b.commissionPercent}% commission, ${say(commissionOf(b))}`}
                  </Fact>
                )}
                {b.siteRef && (
                  <Fact name="Their number">
                    {b.siteRef}. To cancel it or change the dates, use the booking site, and it
                    changes here by itself
                  </Fact>
                )}
                {b.offerCode && <Fact name="Offer">{b.offerCode}</Fact>}
                {!isHold && <Fact name="Room price">{say(b.totalCents)}</Fact>}
                {b.extrasCents !== 0 && <Fact name="Extras">{say(b.extrasCents)}</Fact>}
                {!isHold && (
                  <Fact name="Paid">
                    {say(b.paidCents)}
                    {b.refundedCents > 0 && `, ${say(b.refundedCents)} refunded`}
                  </Fact>
                )}
                {owed > 0 && b.balanceOn && <Fact name="The rest is due">{date(b.balanceOn)}</Fact>}
                {b.status === "confirmed" && isFirst() && (
                  <Fact name="Guest’s page">
                    <a href={`/reserve/booking/${b.groupId ?? b.id}`} target="_blank" rel="noopener">
                      {owed > 0 ? "They can pay the rest there" : "Open"}
                    </a>
                  </Fact>
                )}
                <Fact name={isHold ? "On hold since" : "Booked on"}>{date(todayInSriLanka(b.createdAt))}</Fact>
              </dl>
              {b.status === "confirmed" && may("book") && (
                <details className="fold">
                  <summary>Change the guest or how they reached us</summary>
                  <ResultForm action={saveBookingContact}>
                    <input type="hidden" name="id" value={b.id} />
                    <label>
                      Full name
                      <input
                        name="name"
                        required
                        minLength={2}
                        maxLength={120}
                        defaultValue={b.name}
                      />
                    </label>
                    <label>
                      Email
                      <input name="email" type="email" maxLength={254} defaultValue={b.email} />
                    </label>
                    <label>
                      Phone
                      <input name="phone" type="tel" maxLength={40} defaultValue={b.phone} />
                    </label>
                    <CameFrom partners={partners} booking={b} />
                    <button>Save</button>
                  </ResultForm>
                </details>
              )}
              {may("check-in") && !isHold && (
                <details className="fold">
                  <summary>Papers{papersOf.length > 0 && ` (${papersOf.length})`}</summary>
                  <div className="thumbs">
                    {papersOf.map((p) => (
                      <div key={p.id}>
                        <StaffPhoto id={p.id} alt={p.name || "Photo"} />
                        <p>{p.name}</p>
                        <ResultForm action={removePaper}>
                          <input type="hidden" name="id" value={b.id} />
                          <button className="plain small" name="photo" value={p.id}>
                            Delete
                          </button>
                        </ResultForm>
                      </div>
                    ))}
                  </div>
                  <ResultForm action={addPaper} key={papersOf.length}>
                    <input type="hidden" name="id" value={b.id} />
                    <label>
                      What it is, such as “Signed registration card”
                      <input name="name" maxLength={80} />
                    </label>
                    <PhotoField label="Photo" />
                    <button>Add</button>
                  </ResultForm>
                  <p>
                    <small>
                      {settings.keepPassportDays > 0
                        ? `Deleted ${settings.keepPassportDays} days after they leave, together with the passport details.`
                        : "Kept until you delete them. Settings can delete them with the passport details."}
                    </small>
                  </p>
                </details>
              )}
              {history.length > 0 && (
                <details className="fold">
                  <summary>What was changed</summary>
                  <ul className="list">
                    {history.map((h) => (
                      <li key={h.id}>
                        <span>
                          {h.what}
                          <br />
                          <small>
                            {h.who},{" "}
                            {h.at.toLocaleString("en-GB", {
                              timeZone: place().timeZone,
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
          {isClosed && b.note && (
            <section className="card">
              <h2>Why</h2>
              <p>{b.note}</p>
            </section>
          )}
        </div>
        {b.status === "confirmed" && (
          <Slip
            booking={b}
            bills={bills}
            room={room ? `${room.name}, ${stayLength(b)}` : type.name}
            settings={settings}
          />
        )}
      </main>
    </>
  );
}

type ChangeProps = { booking: Booking; room: Room; hotel: Hotel; mayAgree: boolean };

function Change({ booking: b, room, hotel, mayAgree }: ChangeProps) {
  return (
    <ResultForm action={moveBooking} className="row">
      <input type="hidden" name="id" value={b.id} />
      {/* The key starts the fields afresh once the booking has changed. */}
      <Fragment key={[b.startsOn, leavesOn(b), room.id, b.totalCents].join()}>
        <label>
          {b.status === "closed" ? "From" : "Arrives"}
          <input
            name="arrive"
            type="date"
            required
            readOnly={!!b.arrivedAt}
            defaultValue={b.startsOn}
          />
        </label>
        <label>
          {b.status === "closed" ? "Open again on" : "Leaves"}
          <input name="leave" type="date" required defaultValue={leavesOn(b)} />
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
              {mayAgree && <option value="agreed">Agreed total, entered here</option>}
            </select>
          </label>
        )}
        {b.status === "confirmed" && mayAgree && (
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
