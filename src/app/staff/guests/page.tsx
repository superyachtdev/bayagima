import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { GuestTabs } from "@/components/staff/guest-tabs";
import { Head } from "@/components/staff/head";
import { getDb } from "@/db";
import { formatDay } from "@/lib/dates";
import { asQuery, GuestFilter, inWords, MONTHS, readChoicesOf } from "@/lib/guest-filter";
import { findGuests, linkGuests } from "@/lib/guests";
import { countChosen } from "@/lib/news";

export const metadata: Metadata = { title: "Guests" };

export default async function GuestsPage({ searchParams }: PageProps<"/staff/guests">) {
  const who = await requireStaff("guests");
  const db = getDb();
  const query = await searchParams;
  const search = z.string().max(120).catch("").parse(query.q);
  const filter = GuestFilter.parse(query);
  const chosen = inWords(filter);
  // Picks up any booking whose profile could not be added when it was paid.
  await linkGuests(db);
  const [found, choices, wants] = await Promise.all([
    findGuests(db, search, filter),
    readChoicesOf(db),
    chosen && who.can.includes("emails") ? countChosen(db, filter) : 0,
  ]);

  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <Head title="Guests" about="Everyone who has booked the hotel." />
        <GuestTabs here="guests" can={who.can} />
        <section className="card card--flush">
          <form className="card__head" action="/staff/guests" role="search">
            <label className="inline">
              Name, email or phone
              <input name="q" type="search" defaultValue={search} key={search} maxLength={120} />
            </label>
            <span className="turns">
              {(search || chosen) && <Link href="/staff/guests">Show everyone</Link>}
              <button>Search</button>
            </span>
          </form>
          <details className="choose" open={!!chosen}>
            <summary>{chosen ? `Only: ${chosen}` : "Choose some of them"}</summary>
            <form action="/staff/guests" className="row" key={chosen}>
              {choices.tags.length > 0 && (
                <label>
                  Tag
                  <select name="tag" defaultValue={filter.tag ?? ""}>
                    <option value="">Any</option>
                    {choices.tags.map((tag) => (
                      <option key={tag}>{tag}</option>
                    ))}
                  </select>
                </label>
              )}
              {choices.countries.length > 0 && (
                <label>
                  Country
                  <select name="country" defaultValue={filter.country ?? ""}>
                    <option value="">Any</option>
                    {choices.countries.map((country) => (
                      <option key={country}>{country}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Stays, at least
                <input name="stays" type="number" min={1} max={99} defaultValue={filter.stays} />
              </label>
              <label>
                Months since the last stay
                <input name="away" type="number" min={1} max={120} defaultValue={filter.away} />
              </label>
              <label>
                Birthday in
                <select name="born" defaultValue={filter.born ?? ""}>
                  <option value="">Any month</option>
                  {MONTHS.map((month, n) => (
                    <option key={month} value={n + 1}>
                      {month}
                    </option>
                  ))}
                </select>
              </label>
              <span className="turns">
                <button>Show them</button>
                {chosen && who.can.includes("emails") && wants > 0 && (
                  <Link href={`/staff/emails?${asQuery(filter)}#write`} className="as-button plain">
                    Write to the {wants} who agreed to news
                  </Link>
                )}
              </span>
              {chosen && who.can.includes("emails") && wants === 0 && (
                <p>None of them agreed to news, so you can’t write to them all at once.</p>
              )}
            </form>
          </details>
          {found.length === 0 ? (
            <p className="none">
              {search || chosen ? "Nobody found." : "Guests appear here after their first booking."}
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
