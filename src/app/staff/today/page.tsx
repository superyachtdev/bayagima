import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { finishJob } from "../repairs/actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { Icon, type IconName } from "@/components/staff/icon";
import { MaybeLink } from "@/components/staff/maybe-link";
import { Outlook } from "@/components/staff/outlook";
import { ResultForm } from "@/components/staff/result-form";
import { Disputes, NewsAlerts } from "@/components/staff/news-alerts";
import { StuckRefunds } from "@/components/staff/stuck-refunds";
import { Cleaning, State } from "@/components/staff/state";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { releaseHolds } from "@/lib/bookings";
import { runClock } from "@/lib/clock";
import { updateRate } from "@/lib/exchange-rate";
import { addDays, formatDay, momentInSriLanka, timeInSriLanka, todayInSriLanka, type Day, leavesOn } from "@/lib/dates";
import {
  countNightsSold,
  findBookings,
  readDay,
  specialDays,
  type StayInRoom,
} from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { holdsEnding } from "@/lib/holds";
import { readJobs } from "@/lib/jobs";
import { readRoomsToday, type RoomToday } from "@/lib/housekeeping";
import { money, stayLength } from "@/lib/rates";
import { both, rupees, toRupees } from "@/lib/rupees";
import { readLateGroups } from "@/lib/room-groups";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Today" };

const NIGHTS = 14;
const LISTS = ["arriving", "leaving", "staying", "owing"] as const;
type List = (typeof LISTS)[number];
const NOBODY: Record<List, string> = {
  arriving: "Nobody arrives.",
  leaving: "Nobody leaves.",
  staying: "Nobody is staying on from the night before.",
  owing: "Every bill is settled.",
};

/** The first page of the front desk: who comes and goes, the rooms, and the coming nights. */
export default async function TodayPage({ searchParams }: PageProps<"/staff/today">) {
  const who = await requireStaff("bookings");
  // Signing in leads here.
  if (who.simple) redirect("/staff/simple");
  const today = todayInSriLanka();
  const query = await searchParams;
  const day = z.iso.date().catch(today).parse(query.day);
  const list = z.enum(LISTS).catch("arriving").parse(query.show);
  const db = getDb();
  // The timer does this too. Here it also learns the address of the site.
  const url = await siteUrl();
  after(() => runClock(db, url).catch(() => console.error("The timer’s work failed")));
  after(() => updateRate(db).catch(() => console.error("The exchange rate failed")));
  await releaseHolds(db);
  const [found, rooms, sold, latest, { rupees: rate }, lateGroups, { open: jobs }, holds] = await Promise.all([
    readDay(db, day),
    readRoomsToday(db, today),
    countNightsSold(db, { start: day, end: addDays(day, NIGHTS) }),
    findBookings(db, { limit: 5 }),
    readSettings(db),
    readLateGroups(db, today),
    readJobs(db, today),
    holdsEnding(db, momentInSriLanka(addDays(today, 1), "00:00")),
  ]);
  const { arriving, missing, leaving, overdue, staying, owing } = found;
  const asked = jobs.filter(({ job }) => job.bookingId);
  const isToday = day === today;
  const name = formatDay(day, { weekday: "long", day: "numeric", month: "long" });
  const at = (to: Day, show: List = list) => {
    const parts = [to !== today && `day=${to}`, show !== "arriving" && `show=${show}`].filter(
      Boolean,
    );
    return `/staff/today${parts.length > 0 ? `?${parts.join("&")}` : ""}`;
  };

  const tonight = sold.find((n) => n.night === day);
  const open = rooms.length - (tonight?.closed ?? 0);
  const taken = tonight?.sold ?? 0;
  const inUse = rooms.filter((r) => !r.closed);
  const dirty = inUse.filter((r) => r.cleaning === "dirty");
  const faults = rooms.reduce((sum, r) => sum + r.repairs, 0);
  const still = (stays: StayInRoom[], key: "arrivedAt" | "leftAt") =>
    stays.filter((s) => !s.booking[key]).length;
  const inHouse = isToday
    ? [
        ...staying,
        ...arriving.filter((s) => s.booking.arrivedAt && !s.booking.leftAt),
        ...leaving,
        ...overdue,
      ]
        .filter((s) => s.booking.arrivedAt && !s.booking.leftAt)
        .filter((s, i, all) => all.findIndex((o) => o.booking.id === s.booking.id) === i)
    : staying;
  const guests = inHouse.reduce((sum, s) => sum + s.booking.adults + s.booking.children, 0);
  const toGet = owing.reduce((sum, s) => sum + Math.max(owedOf(s.booking), 0), 0);
  const currency = owing[0]?.booking.currency ?? "usd";

  return (
    <>
      <Bar who={who} here="/staff/today" />
      <main>
        <Head title={isToday ? "Today" : name} about={isToday ? name : undefined}>
          <span className="seg">
            <Link href={at(addDays(day, -1))} aria-label="Day before">
              <Icon name="back" />
            </Link>
            <Link href={at(today)}>Today</Link>
            <Link href={at(addDays(day, 1))} aria-label="Day after">
              <Icon name="next" />
            </Link>
          </span>
          {/* Not a Next.js page, so it opens like any other address. */}
          <a href="/staff/list" className="as-button plain">
            <Icon name="print" /> Desk list
          </a>
        </Head>
        <StuckRefunds can={who.can} />
        <Disputes can={who.can} of="hotel" />
        {isToday && <NewsAlerts can={who.can} />}

        <div className="tiles">
          <Tile icon="arrive" name="Arrivals" value={arriving.length} href={at(day, "arriving")}>
            {arriving.length > 0 ? `${still(arriving, "arrivedAt")} still to come` : "Nobody"}
          </Tile>
          <Tile icon="depart" name="Departures" value={leaving.length} href={at(day, "leaving")}>
            {leaving.length > 0 ? `${still(leaving, "leftAt")} still to leave` : "Nobody"}
          </Tile>
          <Tile icon="guests" name="In the house" value={guests} href={at(day, "staying")}>
            {guests === 1 ? "guest" : "guests"} in {inHouse.length}{" "}
            {inHouse.length === 1 ? "room" : "rooms"}
          </Tile>
          <Tile
            icon="calendar"
            name={isToday ? "Tonight" : "That night"}
            value={`${open > 0 ? Math.round((taken / open) * 100) : 0}%`}
            href={`/staff/calendar?from=${day}`}
          >
            {taken} of {open} rooms sold
          </Tile>
          {isToday && (
            <Tile
              icon="housekeeping"
              name="To clean"
              value={dirty.length}
              href={who.can.includes("housekeeping") && "/staff/housekeeping"}
            >
              {dirty.filter((r) => r.arrivesToday).length} for arrivals today
            </Tile>
          )}
          <Tile
            icon="money"
            name="Still to pay"
            value={money(toGet, currency)}
            href={at(day, "owing")}
          >
            {rate > 0 && `${rupees(toRupees(toGet, rate))}, `}
            {owing.length} {owing.length === 1 ? "open bill" : "open bills"}
          </Tile>
        </div>

        {isToday && asked.length > 0 && (
          <div className="bad">
            <b>Guests ask for:</b>
            {asked.map(({ job, room }) => (
              <ResultForm key={job.id} action={finishJob} className="wish">
                <input type="hidden" name="id" value={job.id} />
                <Link href={`/staff/bookings/${job.bookingId}`}>{room ?? "No room"}</Link>: {job.what}{" "}
                <button className="plain small">Done</button>
              </ResultForm>
            ))}
          </div>
        )}
        <Alert title="Should have checked out" stays={overdue} />
        <Alert
          title="Has not paid the rest"
          stays={owing.filter(
            ({ booking: b }) =>
              !b.arrivedAt && owedOf(b) > 0 && b.balanceOn !== null && b.balanceOn < day,
          )}
        />
        <Alert title="Has not arrived yet" stays={missing} />
        {isToday && holds.length > 0 && (
          <div className="bad">
            <b>Holds that end today:</b>{" "}
            {holds.map((b, i) => (
              <span key={b.id}>
                {i > 0 && ", "}
                <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link> (at {timeInSriLanka(b.heldUntil)})
              </span>
            ))}
          </div>
        )}
        {lateGroups.length > 0 && (
          <div className="bad">
            <b>Rooms to give back:</b>{" "}
            {lateGroups.map(({ group, unnamed }, i) => (
              <span key={group.id}>
                {i > 0 && ", "}
                <Link href={`/staff/bookings/groups/${group.id}`}>{group.name}</Link> ({unnamed}{" "}
                without a name)
              </span>
            ))}
          </div>
        )}

        <div className="cols">
          <section className="card card--flush">
            <Tabs
              label="Guests to show"
              tabs={[
                { name: "Arrivals", count: arriving.length, show: "arriving" as const },
                { name: "Departures", count: leaving.length, show: "leaving" as const },
                { name: "Staying", count: staying.length, show: "staying" as const },
                { name: "Still to pay", count: owing.length, show: "owing" as const },
              ].map((tab) => ({ ...tab, href: at(day, tab.show), here: tab.show === list }))}
            />
            <Stays
              list={list}
              stays={found[list]}
              rooms={isToday ? rooms : []}
              isToday={isToday}
              mayCheckIn={who.can.includes("check-in")}
              rate={rate}
            />
          </section>

          <div>
            <section className="card">
              <h2>Next {NIGHTS} nights</h2>
              <Outlook start={day} nights={NIGHTS} rooms={rooms.length} sold={sold} />
            </section>
            {isToday && (
              <section className="card">
                <h2>Rooms</h2>
                <ul className="list">
                  {(["dirty", "clean", "checked"] as const).map((state) => (
                    <li key={state}>
                      <Cleaning state={state} />
                      <b>{inUse.filter((r) => r.cleaning === state).length}</b>
                    </li>
                  ))}
                  <li>
                    <MaybeLink href={who.can.includes("repairs") && "/staff/repairs"}>
                      Open repairs
                    </MaybeLink>
                    <b>{faults}</b>
                  </li>
                </ul>
              </section>
            )}
            <section className="card">
              <h2>Latest bookings</h2>
              {latest.length === 0 && <p>None yet.</p>}
              <ul className="list">
                {latest.map(({ booking: b, type }) => (
                  <li key={b.id}>
                    <span>
                      <Link href={`/staff/bookings/${b.id}`} prefetch={false}>
                        {b.name || b.reference}
                      </Link>
                      <br />
                      <small>
                        {formatDay(b.startsOn, { day: "numeric", month: "short" })}, {stayLength(b)}
                        , {type}
                      </small>
                    </span>
                    <State of={b} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}

type TileProps = {
  icon: IconName;
  name: string;
  value: React.ReactNode;
  href: string | false;
  children: React.ReactNode;
};

function Tile({ icon, name, value, href, children }: TileProps) {
  return (
    <MaybeLink href={href} className="tile" scroll={false}>
      <span className="tile__name">
        <Icon name={icon} /> {name}
      </span>
      <b>{value}</b>
      <small>{children}</small>
    </MaybeLink>
  );
}

function Alert({ title, stays }: { title: string; stays: StayInRoom[] }) {
  if (stays.length === 0) return null;
  return (
    <div className="bad">
      <b>{title}:</b>{" "}
      {stays.map(({ booking: b, room }, i) => (
        <span key={b.id}>
          {i > 0 && ", "}
          <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link> ({room.name})
        </span>
      ))}
    </div>
  );
}

type StaysProps = {
  list: List;
  stays: StayInRoom[];
  rooms: RoomToday[];
  isToday: boolean;
  mayCheckIn: boolean;
  /** Rupees for one dollar. */
  rate: number;
};

function Stays({ list, stays, rooms, isToday, mayCheckIn, rate }: StaysProps) {
  if (stays.length === 0) return <p className="none">{NOBODY[list]}</p>;
  const short = (day: Day) => formatDay(day, { day: "numeric", month: "short" });
  return (
    <div className="scroll">
      <table className="grid grid--cards">
        <thead>
          <tr>
            <th>Guest</th>
            <th>Room</th>
            <th>Stay</th>
            <th>Status</th>
            <th className="num">To pay</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {stays.map((s) => {
            const { booking: b, room } = s;
            const cleaning = rooms.find((r) => r.room.id === room.id)?.cleaning;
            const owed = owedOf(b);
            const href = `/staff/bookings/${b.id}`;
            const people = b.adults + b.children;
            return (
              <tr key={b.id}>
                <td>
                  <Link href={href} prefetch={false}>
                    {b.name}
                  </Link>
                  <Notes stay={s} />
                </td>
                <td data-name="Room">
                  {room.name}
                  <small> {s.type}</small>
                  {list === "arriving" && !b.arrivedAt && cleaning && <Cleaning state={cleaning} />}
                </td>
                <td data-name="Stay">
                  <span className="nowrap">
                    {short(b.startsOn)} to {short(leavesOn(b))}
                  </span>
                  <small>
                    {" "}
                    {stayLength(b)}, {people} {people === 1 ? "guest" : "guests"}
                  </small>
                </td>
                <td>
                  <State of={b} />
                </td>
                <td className="num" data-name="To pay">
                  {owed > 0
                    ? both(owed, b.currency, rate)
                    : owed < 0
                      ? `We owe ${both(-owed, b.currency, rate)}`
                      : "Paid"}
                </td>
                <td className="num">
                  {mayCheckIn && isToday && list === "arriving" && !b.arrivedAt && (
                    <Link href={`${href}#desk`} className="as-button small">
                      Check in
                    </Link>
                  )}
                  {mayCheckIn && isToday && list === "leaving" && b.arrivedAt && !b.leftAt && (
                    <Link href={`${href}#desk`} className="as-button small">
                      Check out
                    </Link>
                  )}
                  {list === "owing" && (
                    <Link href={`${href}#bills`} className="as-button plain small">
                      Open bill
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Notes({ stay }: { stay: StayInRoom }) {
  const { booking: b, allergies, likes, staysBefore } = stay;
  const lines = [
    ...specialDays(stay),
    staysBefore > 0 && `Has stayed ${staysBefore === 1 ? "once" : `${staysBefore} times`} before`,
    likes && `Likes: ${likes}`,
    b.arrivalTime && !b.arrivedAt && `Expected: ${b.arrivalTime}`,
    b.note && `“${b.note}”`,
  ].filter((line) => typeof line === "string" && line !== "");
  return (
    <>
      {allergies && <small className="warn">Allergies: {allergies}</small>}
      {lines.map((line) => (
        <small key={String(line)}>{line}</small>
      ))}
    </>
  );
}
