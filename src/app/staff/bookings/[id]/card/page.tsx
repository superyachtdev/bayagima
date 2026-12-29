import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Fact } from "@/components/staff/fact";
import { PrintButton } from "@/components/staff/print-button";
import { getDb } from "@/db";
import { describeStay } from "@/lib/bookings";
import { formatDay } from "@/lib/dates";
import { readPeople, readStay } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";

export const metadata: Metadata = { title: "Registration card" };

/** For the guest to sign at check-in. */
export default async function CardPage({ params }: PageProps<"/staff/bookings/[id]/card">) {
  const who = await requireStaff("check-in");
  const { id } = await params;
  const db = getDb();
  const [stay, people, settings] = await Promise.all([
    readStay(db, id),
    readPeople(db, id),
    readSettings(db),
  ]);
  if (!stay || people.length === 0) notFound();
  const { booking: b, room } = stay;

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <div className="turns no-print">
          <Link href={`/staff/bookings/${id}`} className="as-button plain">
            Back to the booking
          </Link>
          <PrintButton />
        </div>
        <section className="paper">
          <h1>Registration card</h1>
          <p>
            {settings.company}
            {settings.address && `, ${settings.address}`}
          </p>
          <dl className="facts">
            <Fact name="Booking">{b.reference}</Fact>
            <Fact name="Room">{room?.name}</Fact>
            <Fact name="Stay">{describeStay(b)}</Fact>
          </dl>
          {people.map((p) => (
            <article key={p.id}>
              <dl className="facts">
                <Fact name="Name">{p.name}</Fact>
                <Fact name="Nationality">{p.nationality}</Fact>
                <Fact name="Passport">{p.passport}</Fact>
                <Fact name="Born on">
                  {p.bornOn &&
                    formatDay(p.bornOn, { day: "numeric", month: "long", year: "numeric" })}
                </Fact>
                <Fact name="Address">{p.address}</Fact>
              </dl>
            </article>
          ))}
          <div className="sign">
            <span>Date</span>
            <span>Signature</span>
          </div>
        </section>
      </main>
    </>
  );
}
