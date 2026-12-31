import type { Metadata } from "next";
import { finishJob, newJob, stopRepeating } from "../actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { JobTabs } from "@/components/staff/job-tabs";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readHotel } from "@/lib/hotel";
import { readJobs, readRepeating } from "@/lib/jobs";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Jobs and requests" };

const EVERY = { 1: "Every day", 7: "Every week", 14: "Every two weeks", 30: "Every 30 days", 90: "Every 90 days", 365: "Every year" };
const time = (at: Date) =>
  at.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "medium", timeStyle: "short" });

export default async function JobsPage() {
  const who = await requireStaff("repairs");
  const db = getDb();
  const today = todayInSriLanka();
  const [{ open, done }, repeating, { types }] = await Promise.all([
    readJobs(db, today),
    readRepeating(db),
    readHotel(db),
  ]);
  const day = (d: string) => formatDay(d, { day: "numeric", month: "long" });
  return (
    <>
      <Bar who={who} here="/staff/repairs" />
      <KeepFresh seconds={60} />
      <main>
        <Head title="Jobs and requests" about={open.length > 0 ? `${open.length} open` : undefined} />
        <JobTabs here="jobs" />
        {open.length === 0 && <p className="card">Nothing to do.</p>}
        <div className="rooms">
          {open.map(({ job: j, room, guest }) => (
            <article key={j.id} className={j.bookingId ? "is-dirty-room" : undefined}>
              <h3>{room ?? "Not in a room"}</h3>
              <p>{j.what}</p>
              <p>
                <small>
                  {j.bookingId ? `${guest ?? "A guest"} asked` : j.who}, {time(j.at)}
                </small>
              </p>
              <ResultForm action={finishJob}>
                <input type="hidden" name="id" value={j.id} />
                <button>Done</button>
              </ResultForm>
            </article>
          ))}
        </div>
        <div className="halves">
          <section className="card">
            <h2>Add a job</h2>
            <ResultForm action={newJob}>
              <div key={`${open.length}-${repeating.length}`}>
                <label>
                  What to do
                  <input name="what" required minLength={3} maxLength={300} />
                </label>
                <div className="row">
                  <label>
                    Where
                    <select name="room" defaultValue="">
                      <option value="">Not in a room</option>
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
                    From
                    <input name="day" type="date" required defaultValue={today} />
                  </label>
                  <label>
                    Comes back
                    <select name="every" defaultValue="0">
                      <option value="0">No</option>
                      {Object.entries(EVERY).map(([days, name]) => (
                        <option key={days} value={days}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <button>Add</button>
            </ResultForm>
            {repeating.length > 0 && (
              <>
                <h3>Jobs that come back</h3>
                <ul className="list">
                  {repeating.map(({ job, room }) => (
                    <li key={job.id}>
                      <span>
                        {room && `${room}: `}
                        {job.what}
                        <br />
                        <small>
                          {EVERY[job.every as keyof typeof EVERY] ?? `Every ${job.every} days`}, next
                          on {day(job.next)}
                        </small>
                      </span>
                      <ResultForm action={stopRepeating}>
                        <input type="hidden" name="id" value={job.id} />
                        <button className="plain">Stop</button>
                      </ResultForm>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          {done.length > 0 && (
            <section className="card">
              <h2>Done lately</h2>
              <ul className="list">
                {done.map(({ job: j, room }) => (
                  <li key={j.id}>
                    <span>
                      {room && `${room}: `}
                      {j.what}
                      <br />
                      <small>
                        {j.doneBy}, {time(j.doneAt!)}
                      </small>
                    </span>
                    <ResultForm action={finishJob}>
                      <input type="hidden" name="id" value={j.id} />
                      <button className="plain" name="do" value="open">
                        Not done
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
