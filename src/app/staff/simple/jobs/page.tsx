import type { Metadata } from "next";
import { finishJob, newFound } from "../../repairs/actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readFound, readJobs } from "@/lib/jobs";

export const metadata: Metadata = { title: "Jobs" };

/** What guests ask for and what there is to do, and a form for things that were left behind. */
export default async function SimpleJobsPage() {
  const who = await requireStaff("repairs");
  const db = getDb();
  const today = todayInSriLanka();
  const [{ open }, { kept }] = await Promise.all([readJobs(db, today), readFound(db)]);
  return (
    <EasyPage who={who} title={W.toDo} back="/staff/simple">
      <KeepFresh seconds={60} />
      {open.length === 0 && <p className="good">{W.noJobs}</p>}
      <div className="rooms">
        {open.map(({ job: j, room }) => (
          <article key={j.id} className={j.bookingId ? "is-dirty-room" : undefined}>
            <h3>{room ?? W.notInRoom}</h3>
            <p>{j.what}</p>
            {j.bookingId && (
              <p>
                <b className="warn">{W.guestAsked}</b>
              </p>
            )}
            <ResultForm action={finishJob}>
              <input type="hidden" name="id" value={j.id} />
              <button>{W.jobDone}</button>
            </ResultForm>
          </article>
        ))}
      </div>
      <details className="easy__more">
        <summary>{W.foundSomething}</summary>
        <ResultForm action={newFound}>
          <div key={kept[0]?.item.id ?? 0}>
            <input type="hidden" name="day" value={today} />
            <input type="hidden" name="note" value="" />
            <label>
              {W.whatFound}
              <input name="what" required minLength={2} maxLength={200} />
            </label>
            <label>
              {W.whereFound}
              <input name="place" required maxLength={120} />
            </label>
            <PhotoField />
          </div>
          <button>{W.save}</button>
        </ResultForm>
      </details>
    </EasyPage>
  );
}
