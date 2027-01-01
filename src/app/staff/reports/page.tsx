import type { Metadata } from "next";
import Link from "next/link";
import { Month } from "../forms";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { ReportTabs } from "@/components/staff/report-tabs";
import { ReportTables } from "@/components/staff/report";
import { SalaryCard } from "@/components/staff/salary-card";
import { getDb } from "@/db";
import { formatDay, monthAt, todayInSriLanka } from "@/lib/dates";
import { incomeOf, readMonth, type Report } from "@/lib/day-close";
import { readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readSources } from "@/lib/partners";
import { countNights, money } from "@/lib/rates";
import { salaryCost } from "@/lib/salaries";
import { readTeam } from "@/lib/team";
import { isFirst } from "@/lib/place";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: PageProps<"/staff/reports">) {
  const who = await requireStaff("reports");
  const db = getDb();
  const today = todayInSriLanka();
  const month = Month.catch(today.slice(0, 7)).parse((await searchParams).month);
  const [settings, { types }] = await Promise.all([readSettings(db), readHotel(db)]);
  const { closes, live, total } = await readMonth(db, month, settings, today);
  const { days } = monthAt(`${month}-01`, 0);
  const isNow = days.includes(today);
  const pay =
    who.can.includes("salaries") && days[0] <= today
      ? await Promise.all([
          readTeam(db),
          salaryCost(db, days[0], days.at(-1)!),
          salaryCost(db, days[0], isNow ? today : days.at(-1)!),
        ])
      : null;
  const currency = types[0]?.currency ?? "usd";
  const sources = await readSources(db, { start: days[0], end: days.at(-1)! });
  const short = (day: string) => formatDay(day, { day: "numeric", month: "short" });
  const beside = (offset: number) => monthAt(`${month}-01`, offset).days[0].slice(0, 7);

  return (
    <>
      <Bar who={who} here="/staff/reports" />
      <main>
        <Head title="Reports" about={monthAt(`${month}-01`, 0).name}>
          <span className="seg">
            <Link href={`/staff/reports?month=${beside(-1)}`} aria-label="Month before">
              <Icon name="back" />
            </Link>
            <Link href="/staff/reports">This month</Link>
            {month < today.slice(0, 7) && (
              <Link href={`/staff/reports?month=${beside(1)}`} aria-label="Month after">
                <Icon name="next" />
              </Link>
            )}
          </span>
          {closes.length > 0 && (
            <a href={`/staff/reports/download?month=${month}`} download className="as-button plain">
              Download for the accountant
            </a>
          )}
        </Head>
        <ReportTabs here="month" />
        <form className="card row" action="/staff/reports/income">
          <h2>Income by category</h2>
          <p>
            For a spreadsheet: rooms, food and beverages, tours, transfers, laundry and other extras
            {isFirst() && ", and the villa"}. A stay counts on each night, not on the day it was paid.
          </p>
          <div className="row" key={month}>
            <label>
              First day
              <input
                name="from"
                type="date"
                required
                max={today}
                defaultValue={monthAt(`${month}-01`, 0).days[0]}
              />
            </label>
            <label>
              Last day
              <input
                name="to"
                type="date"
                required
                max={today}
                defaultValue={[monthAt(`${month}-01`, 0).days.at(-1)!, today].sort()[0]}
              />
            </label>
            <button>Download CSV</button>
          </div>
        </form>
        {!total && <p className="card none">Nothing yet in this month.</p>}
        {total && (
          <>
            {live && (
              <p className="good">
                With {short(live.start)}
                {live.end !== live.start && ` to ${short(live.end)}`}, which{" "}
                {live.end === live.start ? "is" : "are"} not closed yet.{" "}
                <Link href="/staff/close">Close the day</Link>
              </p>
            )}
            <ReportTables report={total} currency={currency} settings={settings} />
          </>
        )}

        {sources.length > 0 && (
          <section className="card">
            <h2>Where guests came from</h2>
            <div className="scroll">
              <table className="grid grid--cards">
                <thead>
                  <tr>
                    <th>Stays that began in this month</th>
                    <th className="num">Stays</th>
                    <th className="num">Nights</th>
                    <th className="num">With extras</th>
                    <th className="num">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name}</td>
                      <td className="num" data-name="Stays">
                        {s.stays}
                      </td>
                      <td className="num" data-name="Nights">
                        {s.nights}
                      </td>
                      <td className="num" data-name="With extras">
                        {money(s.cents, currency)}
                      </td>
                      <td className="num" data-name="Commission">
                        {s.commissionCents > 0 ? money(s.commissionCents, currency) : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {pay && pay[1].size > 0 && (
          <SalaryCard
            team={pay[0]}
            month={pay[1]}
            soFar={pay[2]}
            today={isNow ? today : null}
            income={total ? incomeOf(total) : 0}
            currency={currency}
            rate={settings.rupees}
          />
        )}

        {closes.length > 0 && (
          <section className="card">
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
          </section>
        )}
      </main>
    </>
  );
}
