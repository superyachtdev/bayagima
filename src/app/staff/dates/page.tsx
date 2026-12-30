import type { Metadata } from "next";
import { headers } from "next/headers";
import { readAirbnbNow, unblockDates } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { HostTools, when } from "@/components/staff/host-tools";
import { VillaNights, whyTaken } from "@/components/staff/villa-nights";
import { getDb } from "@/db";
import { calendarFeeds } from "@/db/schema";
import { AIRBNB_FEED, syncVillaCalendar, VILLA } from "@/lib/availability";
import { describeStay } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { HOST_FEED, readHostSettings, SENT_FEED } from "@/lib/host-tools";
import { readRoomType } from "@/lib/rate-store";
import { OWNER_ID } from "@/lib/staff";
import { readVillaNights } from "@/lib/villa";

export const metadata: Metadata = { title: "Villa dates" };

export default async function DatesPage() {
  const who = await requireStaff("villa-dates");
  const db = getDb();
  await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);

  const today = todayInSriLanka();
  const [taken, feeds, settings, { rates }] = await Promise.all([
    readVillaNights(db, today),
    db.select().from(calendarFeeds),
    readHostSettings(db),
    readRoomType(db, VILLA),
  ]);
  const airbnb = feeds.find((f) => f.id === AIRBNB_FEED);
  const host = (await headers()).get("host");

  return (
    <>
      <Bar who={who} here="/staff/dates" />
      <main>
        <Head title="Villa dates" about="Which nights guests can book, and what they cost." />

        <div className="cols">
          <section className="card">
            <VillaNights who={who} today={today} taken={taken} rates={rates} />
            <h3>Nights that are taken</h3>
            {taken.length === 0 && <p>None.</p>}
            <ul className="list">
              {taken.map((t) => (
                <li key={t.key}>
                  <span>
                    <b>{describeStay(t)}</b>
                    <br />
                    {whyTaken(t)}
                  </span>
                  {t.blockId !== null && (
                    <form action={unblockDates}>
                      <input type="hidden" name="id" value={t.blockId} />
                      <button className="plain">Unblock</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <div>
            <section className="card">
              <h2>Airbnb</h2>
              {airbnb?.lastSuccessAt ? (
                <p>
                  Last read {when(airbnb.lastSuccessAt)}, Sri Lanka time. We read Airbnb every five
                  minutes.
                  {!settings.on && " Airbnb reads our dates about every three hours."}
                </p>
              ) : (
                <p className="bad">
                  Airbnb’s calendar has never been read, so guests can’t book here yet.
                </p>
              )}
              {airbnb?.lastError && <p className="bad">The last try failed: {airbnb.lastError}</p>}
              <form action={readAirbnbNow}>
                <button>{settings.on ? "Update both now" : "Read Airbnb now"}</button>
              </form>
              {!settings.on && (
                <p>
                  The link to give Airbnb: <code>{`https://${host}/calendar/villa.ics`}</code>
                </p>
              )}
            </section>

            {(settings.on || who.id === OWNER_ID) && (
              <HostTools
                settings={settings}
                read={feeds.find((f) => f.id === HOST_FEED)}
                sent={feeds.find((f) => f.id === SENT_FEED)}
                isOwner={who.id === OWNER_ID}
              />
            )}
          </div>
        </div>
      </main>
    </>
  );
}
