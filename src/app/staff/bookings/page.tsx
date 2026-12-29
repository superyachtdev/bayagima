import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { State } from "@/components/staff/state";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { formatDay, nightsBetween, todayInSriLanka, type Day } from "@/lib/dates";
import { findBookings, PER_PAGE, SHOWS, type Show } from "@/lib/front-desk";
import { countNights, money } from "@/lib/rates";

export const metadata: Metadata = { title: "Bookings" };

const NAMES: Record<Show, string> = {
  all: "All",
  coming: "Coming",
  in: "In the house",
  out: "Checked out",
  held: "Waiting for payment",
  cancelled: "Cancelled",
};

/** Every hotel booking. The search at the top of each page ends here too. */
export default async function BookingsListPage({ searchParams }: PageProps<"/staff/bookings">) {
  const who = await requireStaff("bookings");
  const query = await searchParams;
  const search = z.string().trim().max(120).catch("").parse(query.q);
  const show = z.enum(SHOWS).catch("all").parse(query.show);
  const page = z.coerce.number().int().min(1).max(1000).catch(1).parse(query.page);
  const found = await findBookings(getDb(), { search, show, page });
  const rows = found.slice(0, PER_PAGE);
  const at = (to: { show?: Show; page?: number }) => {
    const parts = new URLSearchParams({
      ...(search && { q: search }),
      ...((to.show ?? show) !== "all" && { show: to.show ?? show }),
      ...(to.page && to.page > 1 && { page: String(to.page) }),
    });
    return `/staff/bookings${parts.size > 0 ? `?${parts}` : ""}`;
  };
  const date = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title={search ? `Bookings with “${search}”` : "Bookings"}
          about="The hotel’s bookings. The villa has its own page."
        >
          {search && (
            <>
              {who.can.includes("guests") && (
                <Link
                  href={`/staff/guests?q=${encodeURIComponent(search)}`}
                  className="as-button plain"
                >
                  Look in guests
                </Link>
              )}
              <Link href="/staff/bookings" className="as-button plain">
                Show all
              </Link>
            </>
          )}
        </Head>
        <section className="card card--flush">
          <Tabs
            label="Bookings to show"
            tabs={SHOWS.map((s) => ({ href: at({ show: s }), name: NAMES[s], here: s === show }))}
          />
          {rows.length === 0 ? (
            <p className="none">No bookings here.</p>
          ) : (
            <div className="scroll">
              <table className="grid grid--cards">
                <thead>
                  <tr>
                    <th>Guest</th>
                    <th>Arrives</th>
                    <th>Leaves</th>
                    <th>Room</th>
                    <th>Status</th>
                    <th>Booked on</th>
                    <th className="num">Total</th>
                    <th className="num">To pay</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ booking: b, type, room }) => (
                    <tr key={b.id}>
                      <td>
                        <Link href={`/staff/bookings/${b.id}`} prefetch={false}>
                          {b.name || "No name yet"}
                        </Link>
                        <small>
                          {b.reference}
                          {b.source === "website" && ", from the website"}
                        </small>
                      </td>
                      <td className="nowrap" data-name="Arrives">
                        {date(b.startsOn)}
                      </td>
                      <td data-name="Leaves">
                        <span className="nowrap">{date(b.endsOn)}</span>
                        <small> {countNights(nightsBetween(b.startsOn, b.endsOn))}</small>
                      </td>
                      <td data-name="Room">
                        {room || "No room"}
                        <small> {type}</small>
                      </td>
                      <td>
                        <State of={b} />
                      </td>
                      <td className="nowrap" data-name="Booked on">
                        {date(todayInSriLanka(b.createdAt))}
                      </td>
                      <td className="num" data-name="Total">
                        {money(b.totalCents + b.extrasCents, b.currency)}
                      </td>
                      <td className="num" data-name="To pay">
                        {b.status !== "confirmed"
                          ? ""
                          : owedOf(b) === 0
                            ? "Paid"
                            : owedOf(b) < 0
                              ? `We owe ${money(-owedOf(b), b.currency)}`
                              : money(owedOf(b), b.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {(page > 1 || found.length > PER_PAGE) && (
          <nav className="turns" aria-label="Pages">
            {page > 1 && (
              <Link href={at({ page: page - 1 })} className="as-button plain">
                Before
              </Link>
            )}
            <span>Page {page}</span>
            {found.length > PER_PAGE && (
              <Link href={at({ page: page + 1 })} className="as-button plain">
                Next
              </Link>
            )}
          </nav>
        )}
      </main>
    </>
  );
}
