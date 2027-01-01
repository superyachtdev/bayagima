import type { Metadata } from "next";
import { unblockDates } from "../../actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { VillaNights } from "@/components/staff/villa-nights";
import { getDb } from "@/db";
import { syncVillaCalendar, VILLA } from "@/lib/availability";
import { readClashes } from "@/lib/bookings";
import { nightsBetween, todayInSriLanka, type Day } from "@/lib/dates";
import { readRoomType } from "@/lib/rate-store";
import { readVillaNights } from "@/lib/villa";

export const metadata: Metadata = { title: "The Villa" };

/** "1 Jan 2027 to 4 Jan 2027 (3 nights)" */
const stayText = ({ startsOn, endsOn }: { startsOn: Day; endsOn: Day }) =>
  `${W.fromTo(W.shortDay(startsOn), W.shortDay(endsOn))} (${W.nights(nightsBetween(startsOn, endsOn))})`;

/** The villa's calendar, its next guests, and the nights nobody can book. */
export default async function SimpleVillaPage() {
  const who = await requireStaff("villa-bookings", "villa-dates");
  const db = getDb();
  await syncVillaCalendar(db, process.env.AIRBNB_ICAL_URL);
  const today = todayInSriLanka();
  const [taken, clashes, { rates }] = await Promise.all([
    readVillaNights(db, today),
    readClashes(db),
    readRoomType(db, VILLA),
  ]);
  const guests = taken.flatMap(({ booking }) => booking ?? []);
  const clashing = new Set(clashes.map((c) => c.id));

  return (
    <EasyPage who={who} title={W.villa} back="/staff/simple">
      {who.can.includes("villa-dates") && (
        <section className="card">
          <VillaNights who={who} today={today} taken={taken} rates={rates} swipes />
        </section>
      )}
      {who.can.includes("villa-bookings") && (
        <>
          <h2>{W.villaGuests}</h2>
          {guests.length === 0 && <p>{W.noVillaGuests}</p>}
          {guests.map((b) => (
            <article key={b.id}>
              <h3>{b.name}</h3>
              <p>{stayText(b)}</p>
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
                    <b>{stayText(t)}</b>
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
        </>
      )}
    </EasyPage>
  );
}
