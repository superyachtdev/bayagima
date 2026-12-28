import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { getDb } from "@/db";
import { addDays, formatDay, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { forgetPassports, readDay, type StayInRoom } from "@/lib/front-desk";
import { owedOf } from "@/lib/bills";
import { readSettings } from "@/lib/hotel-settings";
import { countNights, money } from "@/lib/rates";

export const metadata: Metadata = { title: "Today" };

/** Who comes, goes and stays at the hotel on one day. */
export default async function TodayPage({ searchParams }: PageProps<"/staff/today">) {
  const who = await requireStaff();
  const today = todayInSriLanka();
  const day = z.iso.date().catch(today).parse((await searchParams).day);
  const db = getDb();
  await forgetPassports(db, (await readSettings(db)).keepPassportDays, today);
  const { arriving, missing, leaving, overdue, staying, owing } = await readDay(db, day);
  const name = formatDay(day, { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <Bar who={who} here="/staff/today" />
      <main>
        <h1>{day === today ? `Today, ${name}` : name}</h1>
        <nav className="turns" aria-label="Day">
          <Link href={`/staff/today?day=${addDays(day, -1)}`}>Day before</Link>
          {day !== today && <Link href="/staff/today">Today</Link>}
          <Link href={`/staff/today?day=${addDays(day, 1)}`}>Day after</Link>
          <Link href="/staff/bookings/new">New booking</Link>
        </nav>

        {overdue.length > 0 && <Stays title="Should have checked out" stays={overdue} />}
        {missing.length > 0 && <Stays title="Has not arrived yet" stays={missing} />}
        <Stays title="Arriving" none="Nobody arrives." stays={arriving} />
        <Stays title="Leaving" none="Nobody leaves." stays={leaving} />
        <Stays title="Staying" none="Nobody is staying on from the night before." stays={staying} />

        {owing.length > 0 && (
          <>
            <h2>Still to pay</h2>
            <ul className="list">
              {owing.map(({ booking: b }) => (
                <li key={b.id}>
                  <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link>
                  <span>
                    {owedOf(b) > 0
                      ? money(owedOf(b), b.currency)
                      : `We owe them ${money(-owedOf(b), b.currency)}`}
                    , {b.leftAt ? "left" : b.arrivedAt ? "leaves" : "arrives"}{" "}
                    {formatDay(b.arrivedAt ? b.endsOn : b.startsOn, { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

function Stays({ title, none, stays }: { title: string; none?: string; stays: StayInRoom[] }) {
  return (
    <>
      <h2>
        {title}
        {stays.length > 0 && ` (${stays.length})`}
      </h2>
      {stays.length === 0 && none && <p>{none}</p>}
      <ul className="list">
        {stays.map(({ booking: b, room, type, allergies }) => (
          <li key={b.id}>
            <span>
              <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link>, {room.name}
              <br />
              {type}, {b.adults + b.children} {b.adults + b.children === 1 ? "guest" : "guests"},{" "}
              {countNights(nightsBetween(b.startsOn, b.endsOn))}
              {allergies && (
                <>
                  <br />
                  <b className="warn">Allergies: {allergies}</b>
                </>
              )}
              {b.note && (
                <>
                  <br />“{b.note}”
                </>
              )}
            </span>
            <span>
              {b.leftAt ? "Checked out" : b.arrivedAt ? "Checked in" : "Not here yet"}
              <br />
              {owedOf(b) > 0 ? `To pay: ${money(owedOf(b), b.currency)}` : "Paid"}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
