import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { getDb } from "@/db";
import { formatDay } from "@/lib/dates";
import { findGuests, linkGuests } from "@/lib/guests";

export const metadata: Metadata = { title: "Guests" };

export default async function GuestsPage({ searchParams }: PageProps<"/staff/guests">) {
  const who = await requireStaff("guests");
  const db = getDb();
  const search = z
    .string()
    .max(120)
    .catch("")
    .parse((await searchParams).q);
  // Picks up any booking whose profile could not be added when it was paid.
  await linkGuests(db);
  const found = await findGuests(db, search);

  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <Head title="Guests" about="Everyone who has booked the hotel." />
        <section className="card card--flush">
          <form className="card__head" action="/staff/guests" role="search">
            <label className="inline">
              Name, email or phone
              <input name="q" type="search" defaultValue={search} key={search} maxLength={120} />
            </label>
            <span className="turns">
              {search && <Link href="/staff/guests">Show everyone</Link>}
              <button>Search</button>
            </span>
          </form>
          {found.length === 0 ? (
            <p className="none">
              {search ? "Nobody found." : "Guests appear here after their first booking."}
            </p>
          ) : (
            <div className="scroll">
              <table className="grid grid--cards">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th className="num">Stays</th>
                    <th className="num">Latest</th>
                  </tr>
                </thead>
                <tbody>
                  {found.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <Link href={`/staff/guests/${g.id}`} prefetch={false}>
                          {g.name}
                        </Link>
                        {g.allergies && <small className="warn">Allergies: {g.allergies}</small>}
                      </td>
                      <td>{g.email}</td>
                      <td>{g.phone}</td>
                      <td className="num" data-name="Stays">
                        {g.stays}
                      </td>
                      <td className="num" data-name="Latest">
                        {g.last
                          ? formatDay(g.last, { day: "numeric", month: "short", year: "numeric" })
                          : "None"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {found.length === 50 && <p>These are the first 50. Search to find someone else.</p>}
      </main>
    </>
  );
}
