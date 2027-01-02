import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PrintButton } from "@/components/staff/print-button";
import { getDb } from "@/db";
import { bookingEmails, payments } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import { describeStay, readBooking } from "@/lib/bookings";
import { readDisputesOf, reasonOf } from "@/lib/disputes";
import { readPeople } from "@/lib/front-desk";
import { readMessagesOf } from "@/lib/inbox";
import { readRoomType } from "@/lib/rate-store";
import { money, sumOf } from "@/lib/rates";
import { place, zoneName } from "@/lib/place";

export const metadata: Metadata = { title: "Proof for the bank" };

const at = (moment: Date) =>
  `${moment.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "long", timeStyle: "short" })}, ${zoneName()}`;
const EMAILS: Record<string, string> = {
  guest: "Confirmation with the dates, the price and the cancellation terms",
  before: "Email before arrival",
  after: "Email after the stay",
  cancelled: "Confirmation that the guest cancelled",
  balance: "Reminder about the rest of the price",
  ended: "News that the booking was cancelled, because the second half was not paid",
  unpaid: "Link to pay the second half",
};

/** Everything we know that shows a payment was right, on one page to save as a PDF for Stripe. */
export default async function EvidencePage({ params }: PageProps<"/staff/bookings/[id]/evidence">) {
  const who = await requireStaff("hotel-refunds", "villa-refunds");
  const db = getDb();
  const { id } = await params;
  const b = await readBooking(db, id);
  if (!b || !who.can.includes(b.roomTypeId === VILLA ? "villa-refunds" : "hotel-refunds")) notFound();
  const [all, { room }, paid, sent, people, talk] = await Promise.all([
    readDisputesOf(db, id),
    readRoomType(db, b.roomTypeId),
    db.select().from(payments).where(eq(payments.bookingId, id)).orderBy(payments.at),
    db.select().from(bookingEmails).where(eq(bookingEmails.bookingId, id)),
    readPeople(db, id),
    readMessagesOf(db, [id]),
  ]);
  const say = (cents: number) => money(cents, b.currency);
  const emails = sent.filter((e) => e.sentAt && EMAILS[e.kind]);
  const facts: [string, string | false][] = [
    ["Booking", b.reference],
    ["Guest", [b.name, b.email, b.phone].filter(Boolean).join(", ")],
    ["Stay", `${describeStay(b)}, ${room.name}`],
    ["Booked", `${at(b.createdAt)}, ${b.source === "website" ? "by the guest on our website" : "by our staff for the guest"}`],
    ["Price", `${say(b.totalCents + sumOf(b.chosenExtras))}${b.priceLines.length > 0 ? `: ${b.priceLines.map((l) => `${l.what} ${say(l.cents)}`).join(", ")}` : ""}`],
    ["Paid", `${say(b.paidCents)}${b.refundedCents > 0 ? `, of which ${say(b.refundedCents)} was refunded` : ""}`],
    ["Stripe payment", b.stripePayment ?? false],
    ["Cancellation terms the guest agreed to", b.terms || false],
    ["Checked in", b.arrivedAt ? at(b.arrivedAt) : false],
    ["Checked out", b.leftAt ? at(b.leftAt) : false],
    ["Guests registered at check-in", people.length > 0 && people.map((p) => p.name).join(", ")],
    ["Extras during the stay", b.extrasCents !== 0 && say(b.extrasCents)],
    ["Did not come", b.noShowAt ? at(b.noShowAt) : false],
  ];
  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head title="Proof for the bank" about={`Booking ${b.reference}, ${b.name}`}>
          <PrintButton />
          {b.roomTypeId !== VILLA && (
            <Link href={`/staff/bookings/${b.id}`} className="as-button plain">
              The booking
            </Link>
          )}
        </Head>
        {all.map((d) => (
          <p key={d.id} className="bad no-print">
            The guest’s bank wants {money(d.cents, d.currency)} back: {reasonOf(d)}.{" "}
            {d.dueBy && `Answer by ${at(d.dueBy)}. `}
            Save this page as a PDF and add it to the answer in{" "}
            <a href={`https://dashboard.stripe.com/disputes/${d.id}`} target="_blank" rel="noreferrer">
              Stripe
            </a>
            . If the guest is right, accept it there instead.
          </p>
        ))}
        <section className="card">
          <h2>The booking</h2>
          <dl className="facts">
            {facts.map(
              ([name, value]) =>
                value && (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </section>
        {paid.length > 0 && (
          <section className="card">
            <h2>Payments</h2>
            <ul className="list">
              {paid.map((p) => (
                <li key={p.id}>
                  <span>
                    {at(p.at)}, {p.method}
                    {p.stripePayment && ` (${p.stripePayment})`}
                  </span>
                  <span>{say(p.cents)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {emails.length > 0 && (
          <section className="card">
            <h2>Emails to {b.email}</h2>
            <ul className="list">
              {emails.map((e) => (
                <li key={e.kind}>
                  <span>{EMAILS[e.kind]}</span>
                  <span>{at(e.sentAt!)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {talk.length > 0 && (
          <section className="card">
            <h2>What we wrote to each other</h2>
            <ul className="talk">
              {talk.map((m, i) => (
                <li key={i} className={m.who ? "talk__us" : undefined}>
                  <p>{m.text}</p>
                  <small>
                    {m.who ? place().name : b.name}, {at(m.at)}
                  </small>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
