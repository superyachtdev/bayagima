import type { Metadata } from "next";
import Link from "next/link";
import { changeReview, saveReviewing, typeReview } from "../../guest-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { GuestTabs } from "@/components/staff/guest-tabs";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { OURS, readReviews, readScores, SITES } from "@/lib/reviews";

export const metadata: Metadata = { title: "Reviews" };

/** What guests think, from our own site and from others. */
export default async function ReviewsPage({ searchParams }: PageProps<"/staff/guests/reviews">) {
  const who = await requireStaff("guests");
  const showAnswered = (await searchParams).show === "answered";
  const db = getDb();
  const today = todayInSriLanka();
  const [list, scores, s] = await Promise.all([
    readReviews(db, !showAnswered),
    readScores(db, today),
    readSettings(db),
  ]);
  const mayEdit = who.can.includes("guest-edit");
  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <Head
          title="Reviews"
          about={
            scores.count > 0
              ? `${scores.average.toFixed(1)} of 5 over the last year, from ${scores.count} ${scores.count === 1 ? "review" : "reviews"}.`
              : "What guests say about the hotel, in one place."
          }
        />
        <GuestTabs here="reviews" can={who.can} />
        {scores.sites.length > 1 && (
          <p>
            {scores.sites.map((x) => `${x.site} ${x.average.toFixed(1)} (${x.count})`).join(", ")}
          </p>
        )}
        <section className="card">
          <h2>{showAnswered ? "Answered" : "To answer"}</h2>
          {list.length === 0 && <p>{showAnswered ? "None yet." : "Nothing to answer."}</p>}
          <ul className="list">
            {list.map(({ review: r, booking }) => (
              <li key={r.id}>
                <span>
                  <b className={r.stars <= 2 ? "warn" : undefined} aria-label={`${r.stars} of 5`}>
                    {"★".repeat(r.stars)}
                    {"☆".repeat(5 - r.stars)}
                  </b>{" "}
                  {r.name || "A guest"}
                  <br />
                  <small>
                    {r.site}, {formatDay(r.day, { day: "numeric", month: "short", year: "numeric" })}
                    {r.answeredBy && `. Answered by ${r.answeredBy}`}
                  </small>
                  {r.text && (
                    <>
                      <br />“{r.text}”
                    </>
                  )}
                  {booking && who.can.includes("bookings") && (
                    <>
                      <br />
                      <Link href={`/staff/bookings/${booking}`}>Their stay</Link>
                    </>
                  )}
                </span>
                {mayEdit && (
                  <ResultForm action={changeReview}>
                    <input type="hidden" name="id" value={r.id} />
                    <div className="turns">
                      <button name="do" value={showAnswered ? "open" : "answered"} className="plain">
                        {showAnswered ? "Not answered yet" : "It is answered"}
                      </button>
                      {r.site !== OURS && (
                        <button name="do" value="remove" className="plain">
                          Remove
                        </button>
                      )}
                    </div>
                  </ResultForm>
                )}
              </li>
            ))}
          </ul>
          <p>
            <Link href={showAnswered ? "/staff/guests/reviews" : "/staff/guests/reviews?show=answered"}>
              {showAnswered ? "Show the ones to answer" : "Show answered ones"}
            </Link>
          </p>
        </section>
        {mayEdit && (
          <details className="card">
            <summary>Add one from another site</summary>
            <ResultForm action={typeReview} className="row">
              <label>
                Where it is
                <input name="site" list="sites" required minLength={2} maxLength={40} autoComplete="off" />
              </label>
              <datalist id="sites">
                {SITES.map((site) => (
                  <option key={site} value={site} />
                ))}
              </datalist>
              <label>
                Day
                <input name="day" type="date" required max={today} defaultValue={today} />
              </label>
              <label>
                Guest
                <input name="name" maxLength={120} autoComplete="off" />
              </label>
              <label>
                Stars, from 1 to 5
                <input name="stars" type="number" min={1} max={5} required />
              </label>
              <label className="wide">
                What they wrote
                <textarea name="text" rows={3} maxLength={3000} />
              </label>
              <button>Add</button>
            </ResultForm>
          </details>
        )}
        {who.can.includes("emails") && (
          <details className="card">
            <summary>Ask guests how it was{s.askReview && ", on"}</summary>
            <ResultForm action={saveReviewing}>
              <label className="tick">
                <input type="checkbox" name="askReview" defaultChecked={s.askReview} />
                Guests can tell us on their booking page after they leave
              </label>
              <label>
                Your page on Google or Tripadvisor. Every guest sees the link, whatever they thought
                <input name="reviewLink" type="url" maxLength={300} defaultValue={s.reviewLink} placeholder="https://" />
              </label>
              <p>
                The email after a stay then has a button to it. Turn that email on under{" "}
                <Link href="/staff/emails">Emails</Link>.
              </p>
              <button>Save</button>
            </ResultForm>
          </details>
        )}
      </main>
    </>
  );
}
