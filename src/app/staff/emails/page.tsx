import type { Metadata } from "next";
import Link from "next/link";
import { haltMailing, saveOwnMailings, saveStayEmails, sendMailing } from "../email-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readUnsent } from "@/lib/booking-emails";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { emailSettings } from "@/lib/email";
import { readSettings } from "@/lib/hotel-settings";
import { asQuery, GuestFilter, inWords } from "@/lib/guest-filter";
import { countAudiences, countChosen, readMailings, type Audience } from "@/lib/news";
import { readOffers } from "@/lib/offers";

export const metadata: Metadata = { title: "Emails" };

const NAMES: Record<Audience, string> = {
  agreed: "Everyone who agreed to news",
  returning: "Those who agreed and have stayed before",
  opening: "People who asked to hear when the hotel opens",
  chosen: "Chosen guests",
  birthday: "Birthdays",
  missed: "Not here for a long time",
};
const LISTS = ["agreed", "returning", "opening"] as const;

/** Emails around a stay, and news to people who want it. */
export default async function EmailsPage({ searchParams }: PageProps<"/staff/emails">) {
  const who = await requireStaff("emails");
  const db = getDb();
  const filter = GuestFilter.parse(await searchParams);
  const chosen = inWords(filter);
  const [s, offers, mailings, counts, unsent, chosenCount] = await Promise.all([
    readSettings(db),
    readOffers(db),
    readMailings(db),
    countAudiences(db),
    readUnsent(db),
    countChosen(db, filter),
  ]);
  const today = todayInSriLanka();
  const live = offers.filter((o) => o.active && (!o.until || o.until >= today));

  return (
    <>
      <Bar who={who} here="/staff/emails" />
      <main>
        <Head title="Emails" about="Emails around a stay, and news to people who want it." />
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
                  {mail.reference}, to {mail.kind.endsWith("us") ? "us" : mail.email}: {mail.error}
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
              Discount code for their next stay. Only guests who agreed to offers see it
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
          <h2>By themselves</h2>
          <p>To guests who agreed to news. Nobody gets the same one twice within ten months.</p>
          <ResultForm action={saveOwnMailings}>
            <details open={s.mailBirthday}>
              <summary>On their birthday{s.mailBirthday && ", on"}</summary>
              <label className="tick">
                <input type="checkbox" name="mailBirthday" defaultChecked={s.mailBirthday} />
                Send it
              </label>
              <label>
                Text
                <textarea name="birthdayText" rows={4} maxLength={3000} defaultValue={s.birthdayText} />
              </label>
              <Offers name="birthdayOffer" value={s.birthdayOffer} offers={live} />
            </details>
            <details open={s.mailMissed}>
              <summary>When they have not been here for long{s.mailMissed && ", on"}</summary>
              <label className="tick">
                <input type="checkbox" name="mailMissed" defaultChecked={s.mailMissed} />
                Send it
              </label>
              <label>
                Months after their last stay
                <input
                  name="missedMonths"
                  type="number"
                  min={3}
                  max={36}
                  required
                  defaultValue={s.missedMonths}
                />
              </label>
              <label>
                Text
                <textarea name="missedText" rows={4} maxLength={3000} defaultValue={s.missedText} />
              </label>
              <Offers name="missedOffer" value={s.missedOffer} offers={live} />
            </details>
            <button>Save</button>
          </ResultForm>
        </section>

        <section className="card" id="write">
          <h2>Write to guests</h2>
          <ResultForm action={sendMailing}>
            <label>
              To
              <select name="audience" key={chosen} defaultValue={chosen ? "chosen" : "agreed"}>
                {chosen && (
                  <option value="chosen">
                    {chosen} ({chosenCount})
                  </option>
                )}
                {LISTS.map((audience) => (
                  <option key={audience} value={audience}>
                    {NAMES[audience]} ({counts[audience]})
                  </option>
                ))}
              </select>
            </label>
            <input type="hidden" name="filter" value={asQuery(filter)} />
            {!chosen && who.can.includes("guests") && (
              <p>
                For some of them only, such as everyone from one country, choose them under{" "}
                <Link href="/staff/guests">Guests</Link> first.
              </p>
            )}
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
              {mailings.map(({ mailing: m, people, sent, failed, waiting, opened, booked }) => (
                <li key={m.id}>
                  <span>
                    {m.subject}
                    <br />
                    {m.audience === "chosen" ? m.about : NAMES[m.audience]},{" "}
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
                    {sent > 0 && (
                      <>
                        <br />
                        {opened} used the link, {booked} {booked === 1 ? "stay" : "stays"} booked since
                      </>
                    )}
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

type OfferProps = { name: string; value: string; offers: { code: string; percent: number }[] };
const Offers = ({ name, value, offers }: OfferProps) => (
  <label>
    Discount code
    <select name={name} defaultValue={value}>
      <option value="">No offer</option>
      {offers.map((o) => (
        <option key={o.code} value={o.code}>
          {o.code}, {o.percent}% off
        </option>
      ))}
    </select>
  </label>
);
