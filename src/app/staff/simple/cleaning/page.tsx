import type { Metadata } from "next";
import Link from "next/link";
import { markRoom } from "../../house-actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { CleanList } from "@/components/staff/clean-list";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { listFor, readRoomsToday, type RoomToday } from "@/lib/housekeeping";

export const metadata: Metadata = { title: "Rooms to clean" };

/** Like the normal page, it never says who the guests are. */
export default async function CleaningPage() {
  const who = await requireStaff("housekeeping");
  const checks = who.can.includes("room-checks");
  const settings = await readSettings(getDb());
  const all = (await readRoomsToday(getDb(), todayInSriLanka())).filter((r) => !r.closed);
  const isMine = (r: RoomToday) => r.room.cleanerId === who.id;
  const dirty = all
    .filter((r) => r.cleaning === "dirty")
    .sort((a, b) => Number(b.arrivesToday) - Number(a.arrivesToday));
  const mine = dirty.filter(isMine);
  const others = dirty.filter((r) => !isMine(r));
  const toCheck = checks ? all.filter((r) => r.cleaning === "clean") : [];
  const done = all.filter((r) => r.cleaning === "checked" || (!checks && r.cleaning === "clean"));

  const room = (r: RoomToday, to: RoomToday["cleaning"], label: string, plain = false) => (
    <article key={r.room.id} className={`is-${r.cleaning}-room`}>
      <h3>{r.room.name}</h3>
      {r.cleaning === "dirty" && (
        <>
          <p>{r.leavesToday ? W.guestLeaves : r.hasGuest ? W.guestStays : W.empty}</p>
          {r.arrivesToday && (
            <p>
              <b className="warn">{W.firstPlease}</b>
            </p>
          )}
        </>
      )}
      {r.cleaning === "dirty" && <CleanList room={r} list={listFor(settings, r)} />}
      {(r.cleaning !== "dirty" || listFor(settings, r).length === 0) && (
      <ResultForm action={markRoom}>
        <input type="hidden" name="room" value={r.room.id} />
        <button name="cleaning" value={to} className={plain ? "plain" : undefined}>
          {label}
        </button>
      </ResultForm>
      )}
      {r.cleaning === "clean" && checks && (
        <ResultForm action={markRoom}>
          <input type="hidden" name="room" value={r.room.id} />
          <button name="cleaning" value="dirty" className="plain">
            {W.notClean}
          </button>
        </ResultForm>
      )}
      {!plain && who.can.includes("repairs") && (
        <p>
          <Link href={`/staff/simple/repairs?room=${r.room.id}`} prefetch={false}>
            {W.somethingBroken}
          </Link>
        </p>
      )}
    </article>
  );

  return (
    <EasyPage who={who} title={W.cleaning} back="/staff/simple">
      {dirty.length === 0 && <p className="good">{W.allClean}</p>}
      {mine.length > 0 && (
        <>
          <h2>{W.yourRooms}</h2>
          <div className="rooms">{mine.map((r) => room(r, "clean", W.isClean))}</div>
        </>
      )}
      {others.length > 0 && (
        <>
          {mine.length > 0 && <h2>{W.otherRooms}</h2>}
          <div className="rooms">{others.map((r) => room(r, "clean", W.isClean))}</div>
        </>
      )}
      {toCheck.length > 0 && (
        <>
          <h2>{W.toCheck}</h2>
          <div className="rooms">{toCheck.map((r) => room(r, "checked", W.isChecked))}</div>
        </>
      )}
      {done.length > 0 && (
        <details className="easy__more">
          <summary>
            {W.done} ({done.length})
          </summary>
          <div className="rooms">{done.map((r) => room(r, "dirty", W.notClean, true))}</div>
        </details>
      )}
    </EasyPage>
  );
}
