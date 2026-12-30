import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { closeBooks } from "../house-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ReportTables } from "@/components/staff/report";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { addDays, formatDay, todayInSriLanka, type Day, leavesOn } from "@/lib/dates";
import { cashIn, readClosing, readOpenDays } from "@/lib/day-close";
import { readSettings } from "@/lib/hotel-settings";
import { getServices } from "@/lib/offer";
import { money } from "@/lib/rates";

export const metadata: Metadata = { title: "Close the day" };

const say = (day: Day) => formatDay(day, { weekday: "short", day: "numeric", month: "long" });

export default async function ClosePage({ searchParams }: PageProps<"/staff/close">) {
  const who = await requireStaff("close-day");
  const db = getDb();
  const today = todayInSriLanka();
  const [open, settings, query] = await Promise.all([
    readOpenDays(db, today),
    readSettings(db),
    searchParams,
  ]);
  if (!open) {
    return (
      <>
        <Bar who={who} here="/staff/close" />
        <main>
          <Head title="Close the day" />
          <p className="good">Today is closed. What is added now counts for tomorrow.</p>
          <p>
            <Link href="/staff/reports">See the reports</Link>
          </p>
        </main>
      </>
    );
  }

  // Yesterday, or today if that is all there is. Today is rarely over.
  const usual = open.end < today || open.start === today ? open.end : addDays(today, -1);
  const asked = z.iso.date().catch(usual).parse(query.end);
  const end = asked < open.start || asked > open.end ? usual : asked;
  const days = { start: open.start, end };
  const stripe = getServices(db)?.stripe ?? null;
  const { report, looseEnds, tables, mismatches, problems, currency } = await readClosing(
    db,
    stripe,
    days,
    settings,
  );

  return (
    <>
      <Bar who={who} here="/staff/close" />
      <main>
        <Head
          title={`Close ${days.start === end ? say(end) : `${say(days.start)} to ${say(end)}`}`}
          about="Check the numbers, then close. After that nobody can change these days, and corrections count for the next day."
        >
          {open.start !== open.end && (
            <form className="turns" action="/staff/close">
              <label className="inline">
                Close up to and with
                <input
                  name="end"
                  type="date"
                  min={open.start}
                  max={open.end}
                  defaultValue={end}
                  key={end}
                  required
                />
              </label>
              <button className="plain">Show</button>
            </form>
          )}
        </Head>

        <ReportTables report={report} currency={currency} settings={settings} />

        <div className="halves">
          <section className="card">
            <h2>Does it add up?</h2>
            {problems.length === 0 && (
              <p className="good">
                {stripe
                  ? "Yes. Our records match Stripe, and every guest is checked in and out."
                  : "Yes, every guest is checked in and out. Stripe is not set up yet."}
              </p>
            )}
            {looseEnds.length > 0 && (
              <div className="bad">
                <p>Not checked in or out:</p>
                <ul>
                  {looseEnds.map((b) => (
                    <li key={b.id}>
                      <Link href={`/staff/bookings/${b.id}`}>{b.name}</Link>{" "}
                      {b.arrivedAt
                        ? `should have left on ${say(leavesOn(b))}`
                        : `should have arrived on ${say(b.startsOn)}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {tables.length > 0 && (
              <div className="bad">
                <p>Tables and villa tabs with an open bill:</p>
                <ul>
                  {tables.map((t) => (
                    <li key={t.id}>
                      <Link href={`/staff/simple/tables/${t.id}`}>{t.name}</Link> on{" "}
                      {say(t.startsOn)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {mismatches === null && (
              <p className="bad">
                Stripe could not be read. Please load this page again in a minute.
              </p>
            )}
            {!stripe && report.payments.stripe && (
              <p className="bad">
                Stripe is not set up here, so the website’s payments are not compared.
              </p>
            )}
            {mismatches && mismatches.length > 0 && (
              <div className="bad">
                <p>Our records and Stripe are different:</p>
                <ul>
                  {mismatches.map((m) => (
                    <li key={m.bookingId}>
                      <Link href={`/staff/bookings/${m.bookingId}`}>{m.reference}</Link>: we have{" "}
                      {money(m.oursCents, currency)}, and Stripe has{" "}
                      {money(m.stripeCents, currency)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card">
            <h2>Close</h2>
            <ResultForm action={closeBooks} key={end}>
              <input type="hidden" name="start" value={days.start} />
              <input type="hidden" name="end" value={end} />
              {report.payments.cash && (
                <label>
                  Cash counted from these days. It should be {money(cashIn(report), currency)}
                  <input name="counted" inputMode="decimal" required />
                </label>
              )}
              <label>
                Note. Needed if something does not add up
                <textarea name="note" rows={2} maxLength={1000} />
              </label>
              <button>Close {days.start === end ? "the day" : "these days"}</button>
            </ResultForm>
          </section>
        </div>
      </main>
    </>
  );
}
