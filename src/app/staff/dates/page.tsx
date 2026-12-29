import type { Metadata } from "next";
import { headers } from "next/headers";
import { blockDates, readAirbnbNow, unblockDates } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { HostTools, when } from "@/components/staff/host-tools";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { calendarFeeds } from "@/db/schema";
import { AIRBNB_FEED, syncVillaCalendar } from "@/lib/availability";
import { describeStay } from "@/lib/bookings";
import { monthAt, todayInSriLanka } from "@/lib/dates";
import { HOST_FEED, readHostSettings, SENT_FEED } from "@/lib/host-tools";
import { OWNER_ID } from "@/lib/staff";
import { readVillaNights } from "@/lib/villa";

export const metadata: Metadata = { title: "Villa dates" };

const MONTHS = 6;

type Taken = Awaited<ReturnType<typeof readVillaNights>>[number];
const whyTaken = ({ kind, reserved, booking }: Taken) =>
  booking
    ? `Booked on the website, ${booking.reference}`
    : kind === "ours"
      ? "Blocked by us"
      : reserved
        ? "Reserved on Airbnb"
        : "Closed on Airbnb";

export default async function DatesPage() {
  const who = await requireStaff("villa-dates");
  const db = getDb();
  await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);

  const today = todayInSriLanka();
  const [taken, feeds, settings] = await Promise.all([
    readVillaNights(db, today),
    db.select().from(calendarFeeds),
    readHostSettings(db),
  ]);
  const airbnb = feeds.find((f) => f.id === AIRBNB_FEED);
  const months = Array.from({ length: MONTHS }, (_, i) => monthAt(today, i));
  const host = (await headers()).get("host");

  return (
    <>
      <Bar who={who} here="/staff/dates" />
      <main>
        <Head title="Villa dates" about="Nights guests can’t book, here and on Airbnb." />

        <div className="cols">
          <section className="card">
            <h2>Nights that are taken</h2>
            <p className="turns">
              <span className="key key--website">Our website</span>
              <span className="key key--airbnb">Airbnb</span>
              <span className="key key--ours">Blocked by us</span>
            </p>
            <div className="cal nights">
              {months.map((month) => (
                <div key={month.name}>
                  <h3>{month.name}</h3>
                  <div className="cal__grid">
                    {Array.from({ length: month.blanks }, (_, i) => (
                      <i key={i} />
                    ))}
                    {month.days.map((day) => {
                      const by = taken.find((t) => t.startsOn <= day && day < t.endsOn);
                      const look = [
                        day < today && "is-past",
                        day === today && "is-today",
                        by && `is-${by.kind}`,
                      ].filter(Boolean);
                      return (
                        <span
                          key={day}
                          className={look.join(" ") || undefined}
                          title={by && whyTaken(by)}
                        >
                          {Number(day.slice(8))}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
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
              <h2>Block dates</h2>
              <p>
                For family stays, repairs or phone bookings. Guests can’t book these nights here or
                on Airbnb.
              </p>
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
            </section>

            <section className="card">
              <h2>Airbnb</h2>
              {airbnb?.lastSuccessAt ? (
                <p>
                  Last read {when(airbnb.lastSuccessAt)}, Sri Lanka time. We read Airbnb every five
                  minutes.{!settings.on && " Airbnb reads our dates about every three hours."}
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
