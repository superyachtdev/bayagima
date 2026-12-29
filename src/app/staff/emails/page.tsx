import type { Metadata } from "next";
import { changeOffer, haltMailing, saveStayEmails, sendMailing } from "../email-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readUnsent } from "@/lib/booking-emails";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { emailSettings } from "@/lib/email";
import { readSettings } from "@/lib/hotel-settings";
import { countAudiences, readMailings, type Audience } from "@/lib/news";
import { readOffers } from "@/lib/offers";

export const metadata: Metadata = { title: "Emails" };

const AUDIENCES: Record<Audience, string> = {
  agreed: "Everyone who agreed to news",
  returning: "Those who agreed and have stayed before",
  opening: "People who asked to hear when the hotel opens",
};

/** Emails around a stay, offer codes, and news to people who want it. */
export default async function EmailsPage() {
  const who = await requireStaff("manager");
  const db = getDb();
  const [s, offers, mailings, counts, unsent] = await Promise.all([
    readSettings(db),
    readOffers(db),
    readMailings(db),
    countAudiences(db),
    readUnsent(db),
  ]);
  const today = todayInSriLanka();
  const live = offers.filter((o) => o.active && (!o.until || o.until >= today));

  return (
    <>
      <Bar who={who} here="/staff/emails" />
      <main>
        <Head
          title="Emails and offers"
          about="Emails around a stay, offer codes, and news to people who want it."
        />
        {!emailSettings() && (
          <p className="bad">
            No emails go out yet, because Resend’s key is missing in Cloudflare. The README says how
            to add it.
          </p>
        )}
        {unsent.length > 0 && (
          <div className="bad">
            <p>These booking emails have not gone out. We try again for three days.</p>
            <ul>
              {unsent.map((mail) => (
                <li key={`${mail.reference}${mail.kind}`}>
                  {mail.reference}, to {mail.kind === "us" ? "us" : mail.email}: {mail.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        <section className="card">
          <h2>Around a stay</h2>
          <p>
            These go to hotel guests by themselves, once you turn them on. The dates, the room and
            the address are added for you.
          </p>
          <ResultForm action={saveStayEmails}>
            <h3>Before they arrive</h3>
            <label className="tick">
              <input type="checkbox" name="mailBefore" defaultChecked={s.mailBefore} />
              Send it
            </label>
            <label>
              Days before
              <input
                name="beforeDays"
                type="number"
                min={1}
                max={14}
                required
                defaultValue={s.beforeDays}
              />
            </label>
            <label>
              Text
              <textarea name="beforeText" rows={6} maxLength={3000} defaultValue={s.beforeText} />
            </label>
            <h3>After they leave</h3>
            <label className="tick">
              <input type="checkbox" name="mailAfter" defaultChecked={s.mailAfter} />
              Send it, a few hours after check-out
            </label>
            <label>
              Text
              <textarea name="afterText" rows={6} maxLength={3000} defaultValue={s.afterText} />
            </label>
            <label>
              Offer for their next stay. Only guests who agreed to offers see it
              <select name="afterOffer" defaultValue={s.afterOffer}>
                <option value="">No offer</option>
                {live.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.code}, {o.percent}% off
                  </option>
                ))}
              </select>
            </label>
            <h3>Limit</h3>
            <label>
              News emails a day, at most. Resend’s free plan sends 100 emails a day in all
              <input
                name="newsPerDay"
                type="number"
                min={1}
                max={5000}
                required
                defaultValue={s.newsPerDay}
              />
            </label>
            <div className="turns">
              <button>Save</button>
            </div>
            <label>
              Try both emails first. Send them to
              <input name="testTo" type="email" maxLength={254} />
            </label>
            <button className="plain" name="do" value="test">
              Send me a test
            </button>
          </ResultForm>
        </section>

        <section className="card">
          <h2>Offers</h2>
          <p>
            A code takes a percentage off the room on the website. Whoever has the code can use it.
            With a discount for a longer stay, the guest gets the larger one, not both.
          </p>
          {live.map((o) => (
            <ResultForm
              key={`${o.code}${o.percent}${o.until}`}
              action={changeOffer}
              className="row"
            >
              <label>
                Code, used {o.used} {o.used === 1 ? "time" : "times"}
                <input name="code" readOnly defaultValue={o.code} />
              </label>
              <OfferFields percent={o.percent} until={o.until} />
              <div className="turns">
                <button className="plain">Save</button>
                <button className="plain" name="do" value="stop">
                  Stop
                </button>
              </div>
            </ResultForm>
          ))}
          <h3>New offer</h3>
          <ResultForm key={live.length} action={changeOffer} className="row">
            <label>
              Code, such as WELCOMEBACK
              <input
                name="code"
                required
                minLength={3}
                maxLength={20}
                autoCapitalize="characters"
              />
            </label>
            <OfferFields />
            <button>Add</button>
          </ResultForm>
        </section>

        <section className="card">
          <h2>Write to guests</h2>
          <ResultForm action={sendMailing}>
            <label>
              To
              <select name="audience">
                {Object.entries(AUDIENCES).map(([audience, name]) => (
                  <option key={audience} value={audience}>
                    {name} ({counts[audience as Audience]})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Subject
              <input name="subject" required minLength={3} maxLength={150} />
            </label>
            <label>
              Text. An empty line starts a new paragraph
              <textarea name="body" required minLength={10} maxLength={5000} rows={8} />
            </label>
            <label>
              Offer
              <select name="offerCode">
                <option value="">No offer</option>
                {live.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.code}, {o.percent}% off
                  </option>
                ))}
              </select>
            </label>
            <p>
              Every email has a link to stop them, and people who used it never get another one.
            </p>
            <label>
              Try it first. Send it to
              <input name="testTo" type="email" maxLength={254} />
            </label>
            <button className="plain" name="do" value="test">
              Send me a test
            </button>
            <label className="tick">
              <input type="checkbox" name="sure" />I have read it, and it can go to everyone on the
              list
            </label>
            <button>Send</button>
          </ResultForm>
        </section>

        {mailings.length > 0 && (
          <section className="card">
            <h2>Sent before</h2>
            <ul className="list">
              {mailings.map(({ mailing: m, people, sent, failed, waiting }) => (
                <li key={m.id}>
                  <span>
                    {m.subject}
                    <br />
                    {AUDIENCES[m.audience]},{" "}
                    {formatDay(todayInSriLanka(m.at), {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                  <span>
                    {sent} of {people} sent
                    {failed > 0 && `, ${failed} not possible`}
                    {m.stoppedAt && waiting > 0 && ", stopped"}
                  </span>
                  {!m.stoppedAt && waiting > 0 && (
                    <ResultForm action={haltMailing}>
                      <input type="hidden" name="id" value={m.id} />
                      <button className="plain">Stop the rest</button>
                    </ResultForm>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}

function OfferFields({ percent, until }: { percent?: number; until?: string | null }) {
  return (
    <>
      <label>
        Percent off
        <input name="percent" type="number" min={1} max={60} required defaultValue={percent} />
      </label>
      <label>
        Last day to book, if there is one
        <input name="until" type="date" defaultValue={until ?? ""} />
      </label>
    </>
  );
}
