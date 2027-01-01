import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { editGuest, forget, mergeInto, setNews } from "../../guest-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { State } from "@/components/staff/state";
import { MaybeLink } from "@/components/staff/maybe-link";
import { MonthDay } from "@/components/staff/month-day";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describePrice, describeStay } from "@/lib/bookings";
import { findTwins, readGuest, readOtherEmails } from "@/lib/guests";
import { readNews } from "@/lib/news";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Guest" };

export default async function GuestPage({ params }: PageProps<"/staff/guests/[id]">) {
  const who = await requireStaff("guests");
  const db = getDb();
  const found = await readGuest(db, (await params).id);
  if (!found) notFound();
  const { guest: g, stays } = found;
  const [twins, otherEmails, news] = await Promise.all([
    findTwins(db, g),
    readOtherEmails(db, g.id),
    readNews(db, g.email),
  ]);
  const mayEdit = who.can.includes("guest-edit");
  const wantsNews = !!news?.agreedAt && !news.stoppedAt;
  const date = (at: Date) =>
    at.toLocaleDateString("en-GB", { timeZone: place().timeZone, dateStyle: "long" });

  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <Head
          title={g.name}
          about={[g.email, g.phone, g.country].filter(Boolean).join(", ") || undefined}
        >
          {who.can.includes("book") && (
            <Link href={`/staff/bookings/new?guest=${g.id}`} className="as-button">
              New booking for this guest
            </Link>
          )}
        </Head>
        {g.allergies && <p className="bad">Allergies: {g.allergies}</p>}
        {mayEdit && twins.length > 0 && (
          <section className="bad">
            <p>
              This may be the same person. Merging moves the stays and the notes to this profile.
            </p>
            {twins.map((twin) => (
              <ResultForm key={twin.id} action={mergeInto}>
                <input type="hidden" name="id" value={g.id} />
                <input type="hidden" name="other" value={twin.id} />
                <div className="turns">
                  <Link href={`/staff/guests/${twin.id}`}>{twin.name}</Link>
                  <span>{[twin.email, twin.phone, twin.country].filter(Boolean).join(", ")}</span>
                  <button className="plain">Merge into this profile</button>
                </div>
              </ResultForm>
            ))}
          </section>
        )}

        <div className="cols">
          <section className="card">
            <h2>Profile</h2>
            {/* A merge changes the profile, and the key then starts the fields afresh. */}
            <ResultForm
              action={editGuest}
              key={[twins.length, stays.length, otherEmails.length].join()}
            >
              <fieldset disabled={!mayEdit}>
                <input type="hidden" name="id" value={g.id} />
                <div className="row">
                  <label>
                    Full name
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={120}
                      defaultValue={g.name}
                    />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" maxLength={254} defaultValue={g.email ?? ""} />
                  </label>
                  <label>
                    Phone
                    <input name="phone" type="tel" maxLength={40} defaultValue={g.phone} />
                  </label>
                  <label>
                    Country
                    <input name="country" maxLength={80} defaultValue={g.country} />
                  </label>
                  <MonthDay name="birthday" label="Birthday" value={g.birthday} />
                  <MonthDay name="anniversary" label="Anniversary" value={g.anniversary} />
                </div>
                <label>
                  Allergies. Staff see these on the Today page
                  <input name="allergies" maxLength={500} defaultValue={g.allergies} />
                </label>
                <label>
                  Likes, such as a quiet room or an early breakfast
                  <textarea
                    name="preferences"
                    rows={2}
                    maxLength={1000}
                    defaultValue={g.preferences}
                  />
                </label>
                <label>
                  Tags, with commas between them, such as Surfer, Honeymoon
                  <input
                    name="tags"
                    maxLength={200}
                    defaultValue={g.tags.join(", ")}
                    autoComplete="off"
                  />
                </label>
                <label>
                  Notes
                  <textarea name="notes" rows={3} maxLength={2000} defaultValue={g.notes} />
                </label>
                {mayEdit && <button>Save</button>}
              </fieldset>
            </ResultForm>
            {otherEmails.length > 0 && (
              <p>Also books with {otherEmails.map((other) => other.email).join(", ")}.</p>
            )}
          </section>
          <div>
            <section className="card">
              <h2>Stays ({stays.length})</h2>
              <ul className="list">
                {stays.map(({ booking: b, room }) => (
                  <li key={b.id}>
                    <span>
                      <MaybeLink href={who.can.includes("bookings") && `/staff/bookings/${b.id}`}>
                        {describeStay(b)}
                      </MaybeLink>
                      <br />
                      <small>
                        {room}, {describePrice(b)}
                      </small>
                    </span>
                    <State of={b} />
                  </li>
                ))}
              </ul>
            </section>
            <section className="card">
              <h2>News and offers</h2>
              {!g.email && <p>Add an email first.</p>}
              {!mayEdit && g.email && (
                <p>{wantsNews ? "Gets our emails." : "Gets no news or offers."}</p>
              )}
              {mayEdit && g.email && wantsNews && (
                <ResultForm action={setNews}>
                  <p>
                    Gets our emails with news and offers since {date(news.agreedAt!)}. How they
                    agreed: {news.how}.
                  </p>
                  <input type="hidden" name="id" value={g.id} />
                  <button className="plain" name="do" value="stop">
                    They don’t want these any more
                  </button>
                </ResultForm>
              )}
              {mayEdit && g.email && !wantsNews && (
                <ResultForm action={setNews}>
                  <p>
                    {news?.stoppedAt
                      ? `Stopped our emails on ${date(news.stoppedAt)}. Only add them again if they ask.`
                      : "Gets no news or offers. Only add guests who said yes."}
                  </p>
                  <input type="hidden" name="id" value={g.id} />
                  <label>
                    How they agreed, such as “asked for it at check-out”
                    <input name="how" required minLength={3} maxLength={200} />
                  </label>
                  <button className="plain">They agreed</button>
                </ResultForm>
              )}
            </section>
            {who.can.includes("guest-delete") && (
              <section className="card">
                <h2>If a guest asks about their data</h2>
                <p>
                  <a href={`/staff/guests/${g.id}/download`}>
                    Download everything we have on this guest
                  </a>
                </p>
                <ResultForm action={forget}>
                  <p>
                    Deleting removes the profile, the names on past stays, passport details and
                    emails. Invoices stay, because they have to be kept. This can’t be undone.
                  </p>
                  <input type="hidden" name="id" value={g.id} />
                  <label className="tick">
                    <input type="checkbox" name="sure" />
                    Yes, delete {g.name}
                  </label>
                  <button className="stop">Delete this guest</button>
                </ResultForm>
              </section>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
