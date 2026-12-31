import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { PartnerForm } from "./partner-form";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { getDb } from "@/db";
import { readOpen, readPartners } from "@/lib/partners";
import { money } from "@/lib/rates";

export const metadata: Metadata = { title: "Agents and companies" };

export default async function PartnersPage() {
  const who = await requireStaff("partners");
  const db = getDb();
  const [partners, open] = await Promise.all([readPartners(db), readOpen(db)]);
  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title="Agents and companies"
          about="Travel agents who send guests, and companies whose people stay here. Choose them when you add a booking."
        />
        {partners.length > 0 && (
          <section className="card card--flush">
            <div className="scroll">
              <table className="grid grid--cards">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Agreed</th>
                    <th className="num">Stays</th>
                    <th className="num">Commission to pay</th>
                    <th className="num">They owe us</th>
                  </tr>
                </thead>
                <tbody>
                  {partners.map((p) => {
                    const o = open.get(p.id);
                    return (
                      <tr key={p.id}>
                        <td>
                          <Link href={`/staff/bookings/partners/${p.id}`}>{p.name}</Link>
                          <small>{p.kind === "agent" ? "Travel agent" : "Company"}</small>
                        </td>
                        <td data-name="Agreed">
                          {[
                            p.commissionPercent > 0 && `${p.commissionPercent}% commission`,
                            p.percentOff > 0 && `${p.percentOff}% off rooms`,
                          ]
                            .filter(Boolean)
                            .join(", ") || "Usual price"}
                        </td>
                        <td className="num" data-name="Stays">
                          {o?.stays ?? 0}
                        </td>
                        <td className="num" data-name="Commission to pay">
                          {money(o?.commissionCents ?? 0, "usd")}
                        </td>
                        <td className="num" data-name="They owe us">
                          {money(o?.owedCents ?? 0, "usd")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <section className="card">
          <details className="fold" open={partners.length === 0}>
            <summary>Add an agent or a company</summary>
            <PartnerForm />
          </details>
        </section>
      </main>
    </>
  );
}
