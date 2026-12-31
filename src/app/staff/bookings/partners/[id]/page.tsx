import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { markCommissionPaid } from "../../actions";
import { PartnerForm } from "../partner-form";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { State } from "@/components/staff/state";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { describeStay, type Booking } from "@/lib/bookings";
import { formatDay } from "@/lib/dates";
import { commissionOf, isDue, readPartner, readPartnerBookings } from "@/lib/partners";
import { money, sumOf } from "@/lib/rates";

export const metadata: Metadata = { title: "Agent or company" };

export default async function PartnerPage({ params }: PageProps<"/staff/bookings/partners/[id]">) {
  const who = await requireStaff("partners");
  const db = getDb();
  const id = Number((await params).id);
  const partner = Number.isInteger(id) ? await readPartner(db, id) : null;
  if (!partner) notFound();
  const stays = await readPartnerBookings(db, id);
  const due = stays.filter((s) => isDue(s.booking));
  const owing = stays.filter((s) => s.booking.status === "confirmed" && owedOf(s.booking) > 0);
  const say = (cents: number, b: Booking) => money(cents, b.currency);
  const link = (b: Booking) => <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link>;

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title={partner.name}
          about={[
            partner.kind === "agent" ? "Travel agent" : "Company",
            partner.contact,
            partner.email,
            partner.phone,
          ]
            .filter(Boolean)
            .join(", ")}
        >
          <Link href="/staff/bookings/partners" className="as-button plain">
            All agents and companies
          </Link>
        </Head>
        {due.length > 0 && (
          <section className="card">
            <h2>
              Commission to pay:{" "}
              {money(sumOf(due.map((s) => ({ cents: commissionOf(s.booking) }))), "usd")}
            </h2>
            <ResultForm action={markCommissionPaid} key={due.length}>
              <input type="hidden" name="id" value={partner.id} />
              <ul className="list">
                {due.map(({ booking: b }) => (
                  <li key={b.id}>
                    <label className="tick">
                      <input type="checkbox" name="stay" value={b.id} defaultChecked />
                      {b.name}, {describeStay(b)}
                    </label>
                    <span>{say(commissionOf(b), b)}</span>
                  </li>
                ))}
              </ul>
              <button>I have paid these</button>
            </ResultForm>
          </section>
        )}
        {owing.length > 0 && (
          <section className="card">
            <h2>Open bills</h2>
            <ul className="list">
              {owing.map(({ booking: b }) => (
                <li key={b.id}>
                  <span>
                    {link(b)}
                    <br />
                    <small>{describeStay(b)}</small>
                  </span>
                  <span>{say(owedOf(b), b)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="cols">
          <section className="card">
            <h2>Details</h2>
            <PartnerForm partner={partner} />
          </section>
          <section className="card">
            <h2>Stays ({stays.length})</h2>
            {stays.length === 0 && <p>None yet.</p>}
            <ul className="list">
              {stays.map(({ booking: b, room }) => (
                <li key={b.id}>
                  <span>
                    {link(b)}
                    <br />
                    <small>
                      {describeStay(b)}, {room}
                      {b.commissionPaidOn &&
                        `, commission paid on ${formatDay(b.commissionPaidOn, { day: "numeric", month: "short", year: "numeric" })}`}
                    </small>
                  </span>
                  <State of={b} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </>
  );
}
