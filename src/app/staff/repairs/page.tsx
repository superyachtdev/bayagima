import type { Metadata } from "next";
import { markFixed, reportRepair } from "../house-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { JobTabs } from "@/components/staff/job-tabs";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readHotel } from "@/lib/hotel";
import { readRepairs } from "@/lib/housekeeping";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Repairs" };

const time = (at: Date) =>
  at.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "medium", timeStyle: "short" });

export default async function RepairsPage() {
  const who = await requireStaff("repairs");
  const db = getDb();
  const [{ types }, { open, fixed }] = await Promise.all([readHotel(db), readRepairs(db)]);

  return (
    <>
      <Bar who={who} here="/staff/repairs" />
      <main>
        <Head title="Repairs" about={open.length > 0 ? `${open.length} open` : undefined} />
        <JobTabs here="repairs" />
        {open.length === 0 && <p className="card">Nothing needs fixing.</p>}
        <div className="rooms">
          {open.map(({ repair: r, room, photo }) => (
            <article key={r.id} className={r.urgent ? "is-dirty-room" : undefined}>
              <div className="article__top">
                <h3>{room ?? "Not in a room"}</h3>
                {r.urgent && <span className="tag tag--dirty">Urgent</span>}
              </div>
              <p>{r.what}</p>
              <p>
                <small>
                  {r.who}, {time(r.at)}
                </small>
              </p>
              {!!photo && (
                <a href={`/staff/repairs/photo/${r.id}`}>
                  {/* Only staff can open it, which next/image does not know about. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/staff/repairs/photo/${r.id}`}
                    alt="Photo of the fault"
                    className="photo"
                    loading="lazy"
                  />
                </a>
              )}
              <ResultForm action={markFixed}>
                <input type="hidden" name="id" value={r.id} />
                <button name="do" value="fixed">
                  It is fixed
                </button>
              </ResultForm>
            </article>
          ))}
        </div>

        <div className="halves">
          <section className="card">
            <h2>Report a fault</h2>
            <ResultForm action={reportRepair}>
              {/* The key empties the form once the fault is on the list. */}
              <div key={open[0] ? Math.max(...open.map((r) => r.repair.id)) : 0}>
                <label>
                  Where
                  <select name="room" defaultValue="">
                    <option value="">Not in a room, such as the pool or the garden</option>
                    {types.flatMap((type) =>
                      type.rooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.name}
                        </option>
                      )),
                    )}
                  </select>
                </label>
                <label>
                  What is wrong
                  <textarea name="what" rows={3} required minLength={3} maxLength={500} />
                </label>
                <PhotoField />
                <label className="tick">
                  <input type="checkbox" name="urgent" />
                  Urgent
                </label>
              </div>
              <button>Report</button>
            </ResultForm>
          </section>

          {fixed.length > 0 && (
            <section className="card">
              <h2>Fixed lately</h2>
              <ul className="list">
                {fixed.map(({ repair: r, room }) => (
                  <li key={r.id}>
                    <span>
                      {room && `${room}: `}
                      {r.what}
                      <br />
                      <small>
                        Fixed by {r.fixedBy}, {time(r.fixedAt!)}
                      </small>
                    </span>
                    <ResultForm action={markFixed}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="plain" name="do" value="open">
                        Not fixed
                      </button>
                    </ResultForm>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
    </>
  );
}
