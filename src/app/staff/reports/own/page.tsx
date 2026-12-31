import type { Metadata } from "next";
import Link from "next/link";
import { keepReport } from "../actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ReportTabs } from "@/components/staff/report-tabs";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import {
  COLUMNS,
  defaults,
  MONEY,
  OwnReport,
  reportQuery,
  ROWS,
  runReport,
  type Column,
} from "@/lib/own-reports";
import { money } from "@/lib/rates";

export const metadata: Metadata = { title: "Your own report" };

/** A report that people put together themselves, and can keep under a name. */
export default async function OwnReportPage({ searchParams }: PageProps<"/staff/reports/own">) {
  const who = await requireStaff("reports");
  const query = await searchParams;
  const input = OwnReport.safeParse(query);
  const isBad = !input.success && Object.keys(query).length > 0;
  const report = input.success ? input.data : defaults(todayInSriLanka());
  const db = getDb();
  const [{ rows, total }, { ownReports }, { types }] = await Promise.all([
    runReport(db, report),
    readSettings(db),
    readHotel(db),
  ]);
  const currency = types[0]?.currency ?? "usd";
  const here = reportQuery(report);
  const say = (column: Column, value: number) =>
    MONEY.has(column) ? money(value, currency) : column === "full" ? `${value}%` : String(value);
  const kept = ownReports.find((r) => r.query === here);

  return (
    <>
      <Bar who={who} here="/staff/reports" />
      <main>
        <Head title={kept?.name ?? "Your own report"} about="Hotel stays, the way you want to see them.">
          <a href={`/staff/reports/own/download?${here}`} download className="as-button plain">
            Download for a spreadsheet
          </a>
        </Head>
        <ReportTabs here="own" />
        {ownReports.length > 0 && (
          <p className="turns">
            {ownReports.map((r) => (
              <Link
                key={r.name}
                href={`/staff/reports/own?${r.query}`}
                className="as-button plain"
                aria-current={r.query === here ? "page" : undefined}
              >
                {r.name}
              </Link>
            ))}
          </p>
        )}
        {isBad && (
          <p className="bad">Please choose at least one column, and at most two years at once.</p>
        )}
        <form className="card" action="/staff/reports/own" key={here}>
          <div className="row">
            <label>
              First day
              <input name="from" type="date" required defaultValue={report.from} />
            </label>
            <label>
              Last day
              <input name="to" type="date" required defaultValue={report.to} />
            </label>
            <label>
              A row for each
              <select name="by" defaultValue={report.by}>
                {Object.entries(ROWS).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="ticks">
            <legend>Columns</legend>
            {Object.entries(COLUMNS).map(([key, name]) => (
              <label key={key} className="tick">
                <input
                  type="checkbox"
                  name="show"
                  value={key}
                  defaultChecked={report.show.includes(key as Column)}
                />{" "}
                {name}
              </label>
            ))}
          </fieldset>
          <button>Show</button>
        </form>
        <section className="card card--flush">
          <div className="scroll">
            <table className="grid grid--cards">
              <thead>
                <tr>
                  <th>{ROWS[report.by]}</th>
                  {report.show.map((c) => (
                    <th key={c} className="num">
                      {COLUMNS[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...rows, total].map((r) => (
                  <tr key={r.key}>
                    <td>{r === total ? <b>{r.name}</b> : r.name}</td>
                    {report.show.map((c) => (
                      <td key={c} className="num" data-name={COLUMNS[c]}>
                        {say(c, r.values[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <p>
          A stay is spread over its nights, so one that crosses into another month counts in both.
          The total counts it once.
        </p>
        <details className="card">
          <summary>{kept ? "Remove it from the list" : "Keep this report"}</summary>
          <ResultForm action={keepReport} className="row">
            <input type="hidden" name="query" value={here} />
            {kept ? (
              <>
                <input type="hidden" name="name" value={kept.name} />
                <button name="do" value="remove" className="plain">
                  Remove “{kept.name}”
                </button>
              </>
            ) : (
              <>
                <label>
                  Name
                  <input name="name" required minLength={2} maxLength={60} autoComplete="off" />
                </label>
                <button>Keep</button>
              </>
            )}
          </ResultForm>
        </details>
      </main>
    </>
  );
}
