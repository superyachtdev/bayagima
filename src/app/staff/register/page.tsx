import type { Metadata } from "next";
import Link from "next/link";
import { Period } from "../forms";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PrintButton } from "@/components/staff/print-button";
import { getDb } from "@/db";
import { addDays, formatDay, todayInSriLanka, type Day, leavesOn } from "@/lib/dates";
import { readRegister } from "@/lib/front-desk";

export const metadata: Metadata = { title: "Guest register" };

/** Who stayed when, with passports, for the lists that the authorities ask for. */
export default async function RegisterPage({ searchParams }: PageProps<"/staff/register">) {
  const who = await requireStaff("register");
  const today = todayInSriLanka();
  const query = await searchParams;
  const asked = Period.safeParse(query);
  const period = asked.success ? asked.data : { start: addDays(today, -6), end: addDays(today, 1) };
  const last = addDays(period.end, -1);
  const rows = await readRegister(getDb(), period);
  const date = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <Bar who={who} here="/staff/register" />
      <main>
        <Head
          title="Guest register"
          about="Everyone who was written down at check-in. Only managers can open this. Downloads are noted in the log."
        />
        <form className="card row no-print" action="/staff/register">
          <div className="row">
            <label>
              From
              <input name="first" type="date" required defaultValue={period.start} />
            </label>
            <label>
              Until
              <input name="last" type="date" required defaultValue={last} />
            </label>
            <button>Show</button>
          </div>
        </form>
        <section className="card">
          <h2>
            {date(period.start)} to {date(last)} ({rows.length})
          </h2>
          {rows.length === 0 ? (
            <p>Nobody stayed in this time.</p>
          ) : (
            <>
              <div className="turns no-print">
                <Link
                  href={`/staff/register/download?first=${period.start}&last=${last}`}
                  prefetch={false}
                >
                  Download for a spreadsheet
                </Link>
                <PrintButton />
              </div>
              <div className="scroll">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Nationality</th>
                      <th>Passport</th>
                      <th>Born on</th>
                      <th>Arrived</th>
                      <th>Left</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ person: p, booking: b }) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.nationality}</td>
                        <td>{p.passport}</td>
                        <td>{p.bornOn && date(p.bornOn)}</td>
                        <td>{date(b.startsOn)}</td>
                        <td>{b.leftAt ? date(leavesOn(b)) : "Still here"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </main>
    </>
  );
}
