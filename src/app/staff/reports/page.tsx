import type { Metadata } from "next";
import Link from "next/link";
import { Month } from "../forms";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { ReportTables } from "@/components/staff/report";
import { getDb } from "@/db";
import { formatDay, monthAt, todayInSriLanka } from "@/lib/dates";
import { incomeOf, readMonth, type Report } from "@/lib/day-close";
import { readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { countNights, money } from "@/lib/rates";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: PageProps<"/staff/reports">) {
  const who = await requireStaff("manager");
  const db = getDb();
  const today = todayInSriLanka();
  const month = Month.catch(today.slice(0, 7)).parse((await searchParams).month);
  const [settings, { types }] = await Promise.all([readSettings(db), readHotel(db)]);
  const { closes, live, total } = await readMonth(db, month, settings, today);
  const currency = types[0]?.currency ?? "usd";
  const short = (day: string) => formatDay(day, { day: "numeric", month: "short" });
  const beside = (offset: number) => monthAt(`${month}-01`, offset).days[0].slice(0, 7);

  return (
    <>
      <Bar who={who} here="/staff/reports" />
      <main>
        <h1>{monthAt(`${month}-01`, 0).name}</h1>
        <nav className="turns" aria-label="Month">
          <Link href={`/staff/reports?month=${beside(-1)}`}>Month before</Link>
          {month < today.slice(0, 7) && (
            <Link href={`/staff/reports?month=${beside(1)}`}>Month after</Link>
          )}
          {closes.length > 0 && (
            <a href={`/staff/reports/download?month=${month}`} download>
              Download for the accountant
            </a>
          )}
        </nav>
        {!total && <p>Nothing yet in this month.</p>}
        {total && (
          <>
            {live && (
              <p>
                With {short(live.start)}
                {live.end !== live.start && ` to ${short(live.end)}`}, which{" "}
                {live.end === live.start ? "is" : "are"} not closed yet.{" "}
                <Link href="/staff/close">Close the day</Link>
              </p>
            )}
            <ReportTables report={total} currency={currency} settings={settings} />
          </>
        )}

        {closes.length > 0 && (
          <>
            <h2>Closed days</h2>
            <ul className="list">
              {closes.toReversed().map((c) => {
                const report = c.report as Report;
                return (
                  <li key={c.day}>
                    <span>
                      <b>
                        {c.startsOn !== c.day && `${short(c.startsOn)} to `}
                        {short(c.day)}
                      </b>
                      <br />
                      <small>Closed by {c.who}</small>
                      {report.problems.map((problem) => (
                        <span key={problem} className="warn">
                          <br />
                          {problem}
                        </span>
                      ))}
                      {c.note && (
                        <>
                          <br />“{c.note}”
                        </>
                      )}
                    </span>
                    <span>
                      {countNights(report.nights.sold)}, {money(incomeOf(report), currency)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </main>
    </>
  );
}
