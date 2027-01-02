import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { readBooking } from "@/lib/bookings";
import { readComms } from "@/lib/comms";
import { todayInSriLanka } from "@/lib/dates";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Guest comms" };

const when = (at: Date) =>
  at.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "medium", timeStyle: "short" });

/** All we wrote to a guest and they wrote to us. Someone's own mailbox is never shown here. */
export default async function CommsPage({ params }: PageProps<"/staff/bookings/[id]/comms">) {
  const who = await requireStaff("messages");
  const db = getDb();
  const { id } = await params;
  const b = await readBooking(db, id);
  if (!b || ["closed", "walk-in", "on-hold", "released"].includes(b.status)) notFound();
  const isVilla = b.roomTypeId === VILLA;
  if (!who.can.includes(isVilla ? "villa-bookings" : "bookings")) notFound();
  const isOver = b.status === "cancelled" || b.endsOn < todayInSriLanka();
  const back = isVilla ? (isOver ? "/staff?show=past" : "/staff") : `/staff/bookings/${b.id}`;
  const { list, conversation } = await readComms(db, b);
  return (
    <>
      <Bar who={who} here={isVilla ? "/staff" : "/staff/bookings"} />
      <main>
        <KeepFresh seconds={30} />
        <Head title="Guest comms" about={[b.name, b.reference, b.email].filter(Boolean).join(", ")}>
          {conversation && (
            <Link href={`/staff/guests/messages?id=${conversation}`} className="as-button">
              Answer
            </Link>
          )}
          <Link href={back} className="as-button plain">
            <Icon name="bookings" /> {isVilla ? "Villa bookings" : "The booking"}
          </Link>
        </Head>
        <section className="card">
          {list.length === 0 && <p>Nothing sent or received yet.</p>}
          <ul className="talk">
            {list.map((c) => (
              <li key={c.key} className={c.isOurs ? "talk__us" : undefined}>
                {c.isLetter && c.text ? (
                  <details>
                    <summary>{c.subject}</summary>
                    <p>{c.text}</p>
                  </details>
                ) : (
                  <>
                    {c.subject && <b>{c.subject}</b>}
                    {c.text && <p>{c.text}</p>}
                  </>
                )}
                <small>
                  {c.how}, {c.who || "automatic"}, {when(c.at)}
                </small>
                {c.problem && <small className="bad">{c.problem}</small>}
                {c.isLetter && !c.text && !c.problem && <small>We didn’t keep the text of this one.</small>}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
