import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { saveInbox } from "../../message-actions";
import { requireStaff } from "../../session";
import { AnswerBox, InEnglish } from "@/components/staff/answer-box";
import { Bar } from "@/components/staff/bar";
import { InboxTabs } from "@/components/staff/inbox-tabs";
import { Head } from "@/components/staff/head";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { readBooking } from "@/lib/bookings";
import { readSettings } from "@/lib/hotel-settings";
import { mailbox, readMailbox, readMailState } from "@/lib/mailbox";
import { CHANNELS, isShut, readConversation, readInbox, whatsApp, type Conversation } from "@/lib/inbox";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Messages" };

const when = (at: Date) =>
  at.toLocaleString("en-GB", {
    timeZone: place().timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const addressOf = (c: Conversation) =>
  ({ page: "", visitor: c.email, whatsapp: `+${c.address}`, email: c.address })[c.channel];

const NoBooking = () => <span className="tag tag--on-hold">No booking</span>;

/** What guests write, from every side, in one list. */
export default async function MessagesPage({ searchParams }: PageProps<"/staff/guests/messages">) {
  const who = await requireStaff("messages");
  const { id, show } = await searchParams;
  const db = getDb();
  const s = await readSettings(db);
  if (typeof id === "string") {
    const found = /^\d{1,15}$/.test(id) ? await readConversation(db, Number(id)) : null;
    if (!found) notFound();
    const { conversation: c, list } = found;
    const isVilla = !!c.bookingId && (await readBooking(db, c.bookingId))?.roomTypeId === VILLA;
    const shut = isShut(c);
    return (
      <>
        <Bar who={who} here="/staff/inbox" />
        <main>
          <KeepFresh seconds={20} />
          <Head
            title={
              <>
                {c.name} {c.channel === "visitor" && <NoBooking />}
              </>
            }
            about={[CHANNELS[c.channel], addressOf(c)].filter(Boolean).join(", ")}
          >
            {c.bookingId && who.can.includes(isVilla ? "villa-bookings" : "bookings") && (
              <Link href={isVilla ? "/staff" : `/staff/bookings/${c.bookingId}`} className="as-button plain">
                Their booking
              </Link>
            )}
            <Link href="/staff/guests/messages" className="as-button plain">
              All messages
            </Link>
          </Head>
          <section className="card">
            <ul className="talk">
              {list.map((m, i) => (
                <li key={m.id} className={m.who ? "talk__us" : undefined}>
                  {m.subject && m.subject !== list[i - 1]?.subject && <b>{m.subject}</b>}
                  <p>{m.text}</p>
                  <small>
                    {m.who || c.name}, {when(m.at)}
                  </small>
                  {m.error && <small className="bad">Not emailed: {m.error}</small>}
                  {!m.who && s.aiHelp && <InEnglish id={c.id} message={m.id} />}
                </li>
              ))}
            </ul>
            {shut ? (
              <p>
                WhatsApp only lets us answer here within a day of their last message. You can still{" "}
                <a href={`https://wa.me/${c.address}`} target="_blank" rel="noreferrer">
                  write to them in WhatsApp
                </a>
                .
              </p>
            ) : (
              <AnswerBox key={c.id} id={c.id} ai={s.aiHelp} waiting={c.waiting} />
            )}
          </section>
        </main>
      </>
    );
  }

  const all = show === "all";
  after(() => readMailbox(db));
  const [list, mail] = await Promise.all([readInbox(db, !all), readMailState(db)]);
  const ways = [
    { name: "Message us on the website", on: true },
    { name: "Booking page", on: s.guestChat },
    { name: "WhatsApp", on: whatsApp() !== null },
    { name: `Email${mailbox() ? ` to ${mailbox()!.user}` : ""}`, on: mailbox() !== null },
  ];
  return (
    <>
      <Bar who={who} here="/staff/inbox" />
      <main>
        <KeepFresh seconds={30} />
        <Head title="Inbox" about="What guests write to us. Everyone who may answer guests sees this." />
        <InboxTabs here="messages" who={who} />
        {mail.error && (
          <p className="bad">
            We can’t read the mailbox right now, so emails may be missing here: {mail.error}
          </p>
        )}
        <section className="card">
          <h2>{all ? "All" : "To answer"}</h2>
          {list.length === 0 && <p>{all ? "None yet." : "Nothing to answer."}</p>}
          <ul className="list">
            {list.map(({ conversation: c, reference, isVilla, last }) => (
              <li key={c.id}>
                <span>
                  <Link href={`/staff/guests/messages?id=${c.id}`}>{c.name}</Link>{" "}
                  {c.channel === "visitor" && <NoBooking />}
                  <br />
                  <small>
                    {CHANNELS[c.channel]}, {when(c.at)}
                    {reference && `, ${isVilla ? "villa " : ""}booking ${reference}`}
                  </small>
                  <br />
                  {last.length > 140 ? `${last.slice(0, 140)}…` : last}
                </span>
                {all && c.waiting && <b className="warn">To answer</b>}
              </li>
            ))}
          </ul>
          <p>
            <Link href={all ? "/staff/guests/messages" : "/staff/guests/messages?show=all"}>
              {all ? "Show the ones to answer" : "Show all"}
            </Link>
          </p>
        </section>
        {who.can.includes("settings") && (
          <details className="card">
            <summary>Setup</summary>
            <ResultForm action={saveInbox}>
              <label className="tick">
                <input type="checkbox" name="guestChat" defaultChecked={s.guestChat} />
                Hotel guests can write to us on their booking page
              </label>
              <label>
                Who gets an email when someone writes on the website, with commas between addresses
                <input name="chatEmails" maxLength={600} defaultValue={s.chatEmails.join(", ")} />
              </label>
              <label className="tick">
                <input type="checkbox" name="aiHelp" defaultChecked={s.aiHelp} />
                The AI can suggest answers and translate. Staff always read and send them
              </label>
              <label>
                What the AI may tell guests: breakfast, wifi, parking, how to get here
                <textarea name="houseFacts" rows={6} maxLength={6000} defaultValue={s.houseFacts} />
              </label>
              <button>Save</button>
            </ResultForm>
            <h3>Where messages come from</h3>
            <ul className="list">
              {ways.map((way) => (
                <li key={way.name}>
                  <span>{way.name}</span>
                  <b>{way.on ? "On" : "Off"}</b>
                </li>
              ))}
            </ul>
            <p>
              Email reads our mailbox at Spacemail every five minutes, and leaves it as it is.
              WhatsApp needs a WhatsApp Business account at Meta. The steps are in the README, under “Messages from guests”.
            </p>
          </details>
        )}
      </main>
    </>
  );
}
