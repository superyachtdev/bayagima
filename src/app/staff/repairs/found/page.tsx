import type { Metadata } from "next";
import { closeFound, newFound } from "../actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { JobTabs, StaffPhoto } from "@/components/staff/job-tabs";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readFound } from "@/lib/jobs";

export const metadata: Metadata = { title: "Lost property" };

export default async function FoundPage() {
  const who = await requireStaff("repairs");
  const { kept, over } = await readFound(getDb());
  const day = (d: string) => formatDay(d, { day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <Bar who={who} here="/staff/repairs" />
      <main>
        <Head title="Lost property" about="What guests left behind, until they have it back." />
        <JobTabs here="found" />
        {kept.length === 0 && <p className="card">We are not keeping anything.</p>}
        <div className="rooms">
          {kept.map(({ item: f, photo }) => (
            <article key={f.id}>
              <h3>{f.what}</h3>
              <p>
                {f.place}, {day(f.day)}
                {f.note && <br />}
                {f.note}
              </p>
              <p>
                <small>Found by {f.who}</small>
              </p>
              {photo && <StaffPhoto id={photo} alt={f.what} />}
              <ResultForm action={closeFound}>
                <input type="hidden" name="id" value={f.id} />
                <div className="turns">
                  <button name="do" value="returned">
                    Given back
                  </button>
                  <button name="do" value="gone" className="plain">
                    Thrown out
                  </button>
                </div>
              </ResultForm>
            </article>
          ))}
        </div>
        <div className="halves">
          <section className="card">
            <h2>Something was found</h2>
            <ResultForm action={newFound}>
              <div key={kept[0]?.item.id ?? 0}>
                <div className="row">
                  <label>
                    What it is
                    <input name="what" required minLength={2} maxLength={200} />
                  </label>
                  <label>
                    Where it was
                    <input name="place" required maxLength={120} placeholder="Room 4" />
                  </label>
                  <label>
                    When
                    <input name="day" type="date" required defaultValue={todayInSriLanka()} />
                  </label>
                </div>
                <label>
                  Whose it may be, or where we keep it
                  <input name="note" maxLength={500} />
                </label>
                <PhotoField />
              </div>
              <button>Save</button>
            </ResultForm>
          </section>
          {over.length > 0 && (
            <section className="card">
              <h2>No longer here</h2>
              <ul className="list">
                {over.map(({ item: f }) => (
                  <li key={f.id}>
                    <span>
                      {f.what}, {f.place}
                      <br />
                      <small>
                        {f.status === "returned" ? "Given back" : "Given away or thrown out"} on{" "}
                        {day(f.doneDay!)} by {f.doneBy}
                      </small>
                    </span>
                    <ResultForm action={closeFound}>
                      <input type="hidden" name="id" value={f.id} />
                      <button className="plain" name="do" value="kept">
                        We still have it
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
