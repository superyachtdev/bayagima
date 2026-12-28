import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { getDb } from "@/db";
import { formatDay } from "@/lib/dates";
import { findGuests, linkGuests } from "@/lib/guests";

export const metadata: Metadata = { title: "Guests" };

export default async function GuestsPage({ searchParams }: PageProps<"/staff/guests">) {
  const who = await requireStaff();
  const db = getDb();
  const search = z.string().max(120).catch("").parse((await searchParams).q);
  // Picks up any booking whose profile could not be added when it was paid.
  await linkGuests(db);
  const found = await findGuests(db, search);

  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <h1>Hotel guests</h1>
        <form className="turns" action="/staff/guests" role="search">
          <label className="inline">
            Name, email or phone
            <input name="q" type="search" defaultValue={search} key={search} maxLength={120} />
          </label>
          <button>Search</button>
          {search && <Link href="/staff/guests">Show everyone</Link>}
        </form>
        {found.length === 0 && (
          <p>{search ? "Nobody found." : "Guests appear here after their first booking."}</p>
        )}
        <ul className="list">
          {found.map((g) => (
            <li key={g.id}>
              <span>
                <Link href={`/staff/guests/${g.id}`}>{g.name}</Link>
                <br />
                {[g.email, g.phone].filter(Boolean).join(", ")}
              </span>
              <span>
                {g.stays} {g.stays === 1 ? "stay" : "stays"}
                {g.last &&
                  `, latest ${formatDay(g.last, { day: "numeric", month: "short", year: "numeric" })}`}
              </span>
            </li>
          ))}
        </ul>
        {found.length === 50 && <p>These are the first 50. Search to find someone else.</p>}
      </main>
    </>
  );
}
