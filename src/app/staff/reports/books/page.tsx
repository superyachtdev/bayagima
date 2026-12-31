import type { Metadata } from "next";
import { saveAccounts } from "../actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ReportTabs } from "@/components/staff/report-tabs";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { monthAt, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { ACCOUNT_NAMES, ACCOUNTS, FORMATS } from "@/lib/journal";

export const metadata: Metadata = { title: "Bookkeeping" };

/** The hotel's numbers in the shape that bookkeeping programs take. */
export default async function BooksPage() {
  const who = await requireStaff("reports");
  const { accounts, confirmed } = await readSettings(getDb());
  const { days } = monthAt(todayInSriLanka(), -1);
  return (
    <>
      <Bar who={who} here="/staff/reports" />
      <main>
        <Head
          title="Bookkeeping"
          about="The hotel’s income, taxes and payments of each day, for the accountant’s program."
        />
        <ReportTabs here="books" />
        <section className="card">
          <h2>Download</h2>
          {!confirmed && (
            <p className="bad">The tax percentages in Settings are still placeholders, so the taxes in here are too.</p>
          )}
          <form action="/staff/reports/books/download" className="row">
            <label>
              First day
              <input name="from" type="date" required defaultValue={days[0]} />
            </label>
            <label>
              Last day
              <input name="to" type="date" required defaultValue={days.at(-1)} />
            </label>
            <label>
              Program
              <select name="for">
                {Object.entries(FORMATS).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button>Download</button>
          </form>
          <p>Amounts are in US dollars. Download a month once it is over and its days are closed.</p>
        </section>
        {who.can.includes("settings") && (
          <details className="card">
            <summary>Account numbers</summary>
            <p>
              Ask the accountant for the number or name of each account in their program. What you
              leave empty keeps our name.
            </p>
            <ResultForm action={saveAccounts}>
              <div className="row">
                {ACCOUNT_NAMES.map((key) => (
                  <label key={key}>
                    {ACCOUNTS[key]}
                    <input name={key} maxLength={40} defaultValue={accounts[key]} autoComplete="off" />
                  </label>
                ))}
              </div>
              <button>Save</button>
            </ResultForm>
          </details>
        )}
      </main>
    </>
  );
}
