import type { Metadata } from "next";
import { markFixed, reportRepair } from "../../house-actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readHotel } from "@/lib/hotel";
import { readRepairs } from "@/lib/housekeeping";

export const metadata: Metadata = { title: "Something is broken" };

export default async function SimpleRepairsPage({
  searchParams,
}: PageProps<"/staff/simple/repairs">) {
  const who = await requireStaff("repairs");
  const db = getDb();
  const [{ types }, { open, fixed }] = await Promise.all([readHotel(db), readRepairs(db)]);
  const rooms = types.flatMap((type) => type.rooms);
  const { room: wanted } = await searchParams;
  const start = rooms.find((r) => String(r.id) === wanted)?.id ?? "";

  return (
    <EasyPage who={who} title={W.repairs} back="/staff/simple">
      <section className="card">
        <h2>{W.tellUs}</h2>
        <ResultForm action={reportRepair}>
          {/* The key empties the form once the problem is on the list. */}
          <div key={open[0] ? Math.max(...open.map((r) => r.repair.id)) : 0}>
            <label>
              {W.where}
              <select name="room" defaultValue={start}>
                <option value="">{W.notInRoom}</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {W.whatWrong}
              <textarea
                name="what"
                rows={3}
                required
                minLength={3}
                maxLength={500}
                placeholder={W.wrongExample}
              />
            </label>
            <PhotoField />
            <label className="tick">
              <input type="checkbox" name="urgent" />
              {W.urgent}
            </label>
          </div>
          <button>{W.report}</button>
        </ResultForm>
      </section>
      {open.length > 0 && <h2>{W.toFix}</h2>}
      <div className="rooms">
        {open.map(({ repair: r, room, photo }) => (
          <article key={r.id} className={r.urgent ? "is-dirty-room" : undefined}>
            <h3>{room ?? W.notInRoom}</h3>
            {r.urgent && (
              <p>
                <b className="warn">{W.urgent}</b>
              </p>
            )}
            <p>{r.what}</p>
            {!!photo && (
              // Only staff can open it, which next/image does not know about.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/staff/repairs/photo/${r.id}`}
                alt={W.photoOf}
                className="photo"
                loading="lazy"
              />
            )}
            <ResultForm action={markFixed}>
              <input type="hidden" name="id" value={r.id} />
              <button name="do" value="fixed">
                {W.isFixed}
              </button>
            </ResultForm>
          </article>
        ))}
      </div>
      {fixed.length > 0 && (
        <details className="easy__more">
          <summary>{W.justDone}</summary>
          <ul className="list">
            {fixed.slice(0, 5).map(({ repair: r, room }) => (
              <li key={r.id}>
                <span>
                  {room && `${room}: `}
                  {r.what}
                </span>
                <ResultForm action={markFixed}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="plain" name="do" value="open">
                    {W.notFixed}
                  </button>
                </ResultForm>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
