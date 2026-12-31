import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ReportTabs } from "@/components/staff/report-tabs";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readForecast } from "@/lib/forecast";
import { readHotel } from "@/lib/hotel";
import { money } from "@/lib/rates";

export const metadata: Metadata = { title: "Months ahead" };

/** How the coming year looks, next to last year at this time. */
export default async function AheadPage() {
  const who = await requireStaff("reports");
  const db = getDb();
  const [months, { types }] = await Promise.all([readForecast(db, todayInSriLanka()), readHotel(db)]);
  const currency = types[0]?.currency ?? "usd";
  const knows = months.some((m) => m.lastYear);
  return (
    <>
      <Bar who={who} here="/staff/reports" />
      <main>
        <Head title="Months ahead" about="What is booked now for the coming year." />
        <ReportTabs here="ahead" />
        <section className="card card--flush">
          <div className="scroll">
            <table className="grid grid--cards">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Nights booked</th>
                  <th className="num">Rooms sold</th>
                  <th className="num">Room income</th>
                  {knows && <th className="num">Last year at this time</th>}
                  {knows && <th className="num">Last year in the end</th>}
                  {knows && <th className="num">Expected</th>}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.start}>
                    <td>
                      {who.can.includes("bookings") ? (
                        <Link href={`/staff/calendar?from=${m.start}`} prefetch={false}>
                          {m.name}
                        </Link>
                      ) : (
                        m.name
                      )}
                    </td>
                    <td className="num" data-name="Nights booked">
                      {m.now.nights}
                    </td>
                    <td className="num" data-name="Rooms sold">
                      {m.now.full}%
                    </td>
                    <td className="num" data-name="Room income">
                      {money(m.now.cents, currency)}
                    </td>
                    {knows && (
                      <td className="num" data-name="Last year at this time">
                        {m.lastYear ? `${m.lastYear.then} nights` : ""}
                      </td>
                    )}
                    {knows && (
                      <td className="num" data-name="Last year in the end">
                        {m.lastYear ? `${m.lastYear.nights} nights` : ""}
                      </td>
                    )}
                    {knows && (
                      <td className="num" data-name="Expected">
                        {m.expected
                          ? `${m.expected.nights} nights, ${m.expected.full}%, ${money(m.expected.cents, currency)}`
                          : ""}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <p>
          {knows
            ? "Expected means: if bookings go on coming in as they did last year. It is a guess, and stays empty for a month with too few stays last year."
            : "Once the hotel has been open for a year, this also shows last year at the same time, and what to expect."}
        </p>
      </main>
    </>
  );
}
