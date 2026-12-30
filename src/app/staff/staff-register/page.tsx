import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { rupees } from "@/lib/rupees";
import { readSalaries } from "@/lib/salaries";
import { readTeam } from "@/lib/team";

export const metadata: Metadata = { title: "Staff register" };

/** Everyone who works here. Only people who may see salaries get that column. */
export default async function StaffRegisterPage() {
  const who = await requireStaff("team");
  const db = getDb();
  const seesPay = who.can.includes("salaries");
  const [team, pay] = await Promise.all([
    readTeam(db),
    seesPay ? readSalaries(db, todayInSriLanka()) : null,
  ]);
  const people = team.filter((p) => p.active);
  const sum = people.reduce((all, p) => all + (pay?.get(p.id)?.lkr ?? 0), 0);

  return (
    <>
      <Bar who={who} here="/staff/staff-register" />
      <main>
        <Head title="Staff register" about="Everyone who works here now.">
          <Link href="/staff/team" className="as-button plain">
            Manage staff
          </Link>
        </Head>
        <section className="card card--flush">
          <div className="scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Full name</th>
                  <th>Position</th>
                  {pay && <th className="num">Salary a month</th>}
                </tr>
              </thead>
              <tbody>
                {people.map((p) => {
                  const salary = pay?.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td>
                        <b>{p.name}</b>
                      </td>
                      <td>{p.position}</td>
                      {pay && <td className="num">{salary ? rupees(salary.lkr) : "Not set"}</td>}
                    </tr>
                  );
                })}
                {pay && people.length > 0 && (
                  <tr>
                    <td colSpan={2}>
                      <b>Total</b>
                    </td>
                    <td className="num">
                      <b>{rupees(sum)}</b>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {people.length === 0 && <p className="none">Nobody is on the staff list yet.</p>}
        </section>
      </main>
    </>
  );
}
