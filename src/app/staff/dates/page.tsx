import type { Metadata } from "next";
import { and, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { blockDates, readAirbnbNow, unblockDates } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { bookings, calendarBlocks, calendarFeeds } from "@/db/schema";
import { AIRBNB_FEED, OWN_FEED, syncVillaCalendar, VILLA } from "@/lib/availability";
import { describeStay } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";

export const metadata: Metadata = { title: "Villa dates" };

export default async function DatesPage() {
  const who = await requireStaff();
  const db = getDb();
  await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);

  const today = todayInSriLanka();
  const [blocks, booked, [airbnb]] = await Promise.all([
    db.select().from(calendarBlocks).where(gt(calendarBlocks.endsOn, today)),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.roomTypeId, VILLA),
          eq(bookings.status, "confirmed"),
          gt(bookings.endsOn, today),
        ),
      ),
    db.select().from(calendarFeeds).where(eq(calendarFeeds.id, AIRBNB_FEED)),
  ]);
  const taken = [
    ...blocks.map((b) => ({
      ...b,
      key: `block-${b.id}`,
      why:
        b.feedId === OWN_FEED
          ? "Blocked by us"
          : b.reserved
            ? "Reserved on Airbnb"
            : "Closed on Airbnb",
    })),
    ...booked.map((b) => ({
      ...b,
      key: b.id,
      feedId: null,
      why: `Booked on the website, ${b.reference}`,
    })),
  ].sort((a, b) => (a.startsOn < b.startsOn ? -1 : 1));
  const host = (await headers()).get("host");

  return (
    <>
      <Bar who={who} here="/staff/dates" />
      <main>
        <h1>The Villa: dates</h1>

        <h2>Block dates</h2>
        <p>For family stays, repairs or phone bookings. Guests can’t book these nights here or on Airbnb.</p>
        <ResultForm action={blockDates} className="row">
          <label>
            First night
            <input name="first" type="date" min={today} required />
          </label>
          <label>
            Last night
            <input name="last" type="date" min={today} required />
          </label>
          <button>Block</button>
        </ResultForm>

        <h2>Nights that are taken</h2>
        {taken.length === 0 && <p>None.</p>}
        <ul className="list">
          {taken.map((t) => (
            <li key={t.key}>
              <span>
                <b>{describeStay(t)}</b>
                <br />
                {t.why}
              </span>
              {t.feedId === OWN_FEED && (
                <form action={unblockDates}>
                  <input type="hidden" name="id" value={t.id} />
                  <button className="plain">Unblock</button>
                </form>
              )}
            </li>
          ))}
        </ul>

        <h2>Airbnb</h2>
        {airbnb?.lastSuccessAt ? (
          <p>
            Last read{" "}
            {airbnb.lastSuccessAt.toLocaleString("en-GB", {
              timeZone: "Asia/Colombo",
              dateStyle: "medium",
              timeStyle: "short",
            })}
            , Sri Lanka time. Airbnb reads our dates about every three hours.
          </p>
        ) : (
          <p className="bad">Airbnb’s calendar has never been read, so guests can’t book here yet.</p>
        )}
        {airbnb?.lastError && <p className="bad">The last try failed: {airbnb.lastError}</p>}
        <form action={readAirbnbNow}>
          <button>Read Airbnb now</button>
        </form>
        <p>
          The link to give Airbnb: <code>{`https://${host}/calendar/villa.ics`}</code>
        </p>
      </main>
    </>
  );
}
