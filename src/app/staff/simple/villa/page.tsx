import type { Metadata } from "next";
import { blockDates, unblockDates } from "../../actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { syncVillaCalendar } from "@/lib/availability";
import { describeStay, readClashes } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { readVillaNights } from "@/lib/villa";

export const metadata: Metadata = { title: "The Villa" };

/** The villa's next guests, and the nights nobody can book. */
export default async function SimpleVillaPage() {
  const who = await requireStaff("villa-bookings", "villa-dates");
  const db = getDb();
  await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);
  const today = todayInSriLanka();
  const [taken, clashes] = await Promise.all([readVillaNights(db, today), readClashes(db)]);
  const guests = taken.flatMap(({ booking }) => booking ?? []);
  const clashing = new Set(clashes.map((c) => c.id));

  return (
    <EasyPage who={who} title={W.villa} back="/staff/simple">
      {who.can.includes("villa-bookings") && (
        <>
          <h2>{W.villaGuests}</h2>
          {guests.length === 0 && <p>{W.noVillaGuests}</p>}
          {guests.map((b) => (
            <article key={b.id}>
              <h3>{b.name}</h3>
              <p>{describeStay(b)}</p>
              {b.startsOn <= today && (
                <p>
                  <b>{W.hereNow}</b>
                </p>
              )}
              {clashing.has(b.id) && <p className="bad">{W.clash}</p>}
              {b.note && <p>“{b.note}”</p>}
              {b.phone && (
                <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`} className="as-button plain">
                  {W.call} {b.phone}
                </a>
              )}
            </article>
          ))}
        </>
      )}
      {who.can.includes("villa-dates") && (
        <>
          <h2>{W.villaDates}</h2>
          {taken.length === 0 && <p>{W.noVillaDates}</p>}
          {taken.length > 0 && (
            <ul className="list card">
              {taken.map((t) => (
                <li key={t.key}>
                  <span>
                    <b>{describeStay(t)}</b>
                    <br />
                    {t.booking
                      ? W.onWebsite
                      : t.kind === "ours"
                        ? W.byUs
                        : t.reserved
                          ? W.reservedAirbnb
                          : W.closedAirbnb}
                  </span>
                  {t.blockId !== null && (
                    <details>
                      <summary>{W.openAgain}</summary>
                      <p>{W.openAgainSure}</p>
                      <form action={unblockDates}>
                        <input type="hidden" name="id" value={t.blockId} />
                        <button className="plain">{W.yesOpen}</button>
                      </form>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          <section className="card">
            <h2>{W.closeNights}</h2>
            <p>{W.closeHelp}</p>
            <ResultForm action={blockDates}>
              <label>
                {W.firstNight}
                <input name="first" type="date" min={today} required />
              </label>
              <label>
                {W.lastNight}
                <input name="last" type="date" min={today} required />
              </label>
              <button>{W.closeNights}</button>
            </ResultForm>
          </section>
        </>
      )}
    </EasyPage>
  );
}
