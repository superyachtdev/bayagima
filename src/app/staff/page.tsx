import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { z } from "zod";
import { requireStaff } from "./session";
import { Bar } from "@/components/staff/bar";
import { Fact } from "@/components/staff/fact";
import { Head, Tabs } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { LookTag, State } from "@/components/staff/state";
import { Disputes } from "@/components/staff/news-alerts";
import { StuckRefunds } from "@/components/staff/stuck-refunds";
import { Tile } from "@/components/staff/tile";
import { Cancel } from "@/components/staff/cancel";
import { getDb } from "@/db";
import { bookings } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import { readUnsent, sendBookingEmails } from "@/lib/booking-emails";
import {
  describePrice,
  describeStay,
  readClashes,
  releaseOldHolds,
  type Booking,
} from "@/lib/bookings";
import { formatDay, nightsBetween, todayInSriLanka, type Day } from "@/lib/dates";
import { emailSettings } from "@/lib/email";
import { PER_PAGE } from "@/lib/front-desk";
import { owedOf } from "@/lib/bills";
import { longDay } from "@/lib/cancel-days";
import { getServices, whatIsMissing } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { countNights, money, stayLength } from "@/lib/rates";
import type { StaffMember } from "@/lib/staff";
import { inTestMode } from "@/lib/stripe";

export const metadata: Metadata = { title: "Villa bookings" };

const EMAILS = {
  guest: "Confirmation to",
  us: "New booking notice to",
  before: "Email before the stay to",
  after: "Email after the stay to",
  cancelled: "Cancellation to",
  "cancelled-us": "Cancellation notice to",
  balance: "The reminder about the rest, to",
  unpaid: "The link to pay the second half, to",
  ended: "News that an unpaid booking was cancelled, to",
  "ended-us": "Notice of a cancelled unpaid booking to",
  "unpaid-us": "Notice of an unpaid second half to",
};

/** The villa's bookings from our website. The ones that are over have their own tab. */
export default async function BookingsPage({ searchParams }: PageProps<"/staff">) {
  const who = await requireStaff("villa-bookings");
  const query = await searchParams;
  const showPast = query.show === "past";
  const page = z.coerce.number().int().min(1).max(1000).catch(1).parse(query.page);
  const comms = who.can.includes("messages");

  return (
    <>
      <Bar who={who} here="/staff" />
      <main>
        <Head title="Villa bookings" about="Bookings from our website. Airbnb keeps its own." />
        <Tabs
          label="Bookings to show"
          tabs={[
            { href: "/staff", name: "Coming up", here: !showPast },
            { href: "/staff?show=past", name: "Past bookings", here: showPast },
          ]}
        />
        {showPast ? <Past page={page} comms={comms} /> : <Coming who={who} comms={comms} />}
      </main>
    </>
  );
}

async function Coming({ who, comms }: { who: StaffMember; comms: boolean }) {
  const db = getDb();
  const services = getServices(db);
  if (services) await releaseOldHolds(services);
  await sendBookingEmails(db);

  const today = todayInSriLanka();
  const [{ room }, active, clashes, unsent] = await Promise.all([
    readRoomType(db, VILLA),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.roomTypeId, VILLA),
          inArray(bookings.status, ["held", "confirmed"]),
          gte(bookings.endsOn, today),
        ),
      )
      .orderBy(bookings.startsOn),
    readClashes(db),
    readUnsent(db),
  ]);
  const upcoming = active.filter((b) => b.status === "confirmed");
  const paying = active.filter((b) => b.status === "held");
  const clashing = new Set(clashes.map((c) => c.id));
  const missing = whatIsMissing(room);
  const next = upcoming.find((b) => b.startsOn >= today);
  const nights = upcoming.reduce((sum, b) => sum + nightsBetween(b.startsOn, b.endsOn), 0);
  const paid = upcoming.reduce((sum, b) => sum + b.paidCents - b.refundedCents, 0);
  const short = (day: Day) => formatDay(day, { day: "numeric", month: "short" });

  return (
    <>
      <dl className="tiles">
        <Tile name="Next guest" value={next ? short(next.startsOn) : "None"}>
          {next?.name ?? "No bookings yet"}
        </Tile>
        <Tile name="Coming up" value={String(upcoming.length)}>
          {countNights(nights)}
        </Tile>
        <Tile name="Paid for these" value={money(paid, room.currency)}>
          after refunds
        </Tile>
      </dl>
      {missing.length > 0 ? (
        <div className="bad">
          <p>Guests can’t book on the website yet. They are sent to Airbnb. Still to do:</p>
          <ul>
            {missing.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="good">
          Guests can book the villa on the website.
          {inTestMode() && " Stripe is in test mode, so no real money moves."}
        </p>
      )}

      <StuckRefunds can={who.can} />
      <Disputes can={who.can} of="villa" />
      {!emailSettings() && (
        <p className="bad">
          Booking emails are off. Add Resend’s key in Cloudflare, as RESEND_API_KEY.
        </p>
      )}
      {unsent.length > 0 && (
        <div className="bad">
          <p>These emails have not gone out:</p>
          <ul>
            {unsent.map((e) => (
              <li key={e.reference + e.kind}>
                {EMAILS[e.kind]} {e.kind.endsWith("us") ? "us" : e.email},
                for {e.reference}. {e.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2>Coming up</h2>
      {upcoming.length === 0 && <p className="card none">No bookings from the website yet.</p>}
      {upcoming.map((b) => (
        <Card key={b.id} booking={b} clash={clashing.has(b.id)} comms={comms}>
          {who.can.includes("villa-refunds") && <Cancel booking={b} today={today} />}
        </Card>
      ))}

      {paying.length > 0 && (
        <>
          <h2>Paying now</h2>
          <p>These nights are kept for about half an hour while the guest pays.</p>
          {paying.map((b) => (
            <Card key={b.id} booking={b} clash={clashing.has(b.id)} />
          ))}
        </>
      )}
    </>
  );
}

/** Stays that are over, and bookings that were cancelled. One line each. */
async function Past({ page, comms }: { page: number; comms: boolean }) {
  const found = await getDb()
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.roomTypeId, VILLA),
        or(
          eq(bookings.status, "cancelled"),
          and(eq(bookings.status, "confirmed"), lt(bookings.endsOn, todayInSriLanka())),
        ),
      ),
    )
    .orderBy(desc(bookings.startsOn), desc(bookings.createdAt))
    .limit(PER_PAGE + 1)
    .offset((page - 1) * PER_PAGE);
  const date = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <section className="card card--flush">
        {found.length === 0 ? (
          <p className="none">No past bookings{page > 1 ? " on this page" : " yet"}.</p>
        ) : (
          <div className="scroll">
            <table className="grid grid--cards">
              <thead>
                <tr>
                  <th>Guest</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Status</th>
                  <th>Contact</th>
                  <th className="num">Paid</th>
                  {comms && <th>Messages</th>}
                </tr>
              </thead>
              <tbody>
                {found.slice(0, PER_PAGE).map((b) => (
                  <tr key={b.id}>
                    <td>
                      {b.name}
                      <small>{b.reference}</small>
                      {b.note && <small>Note: {b.note}</small>}
                    </td>
                    <td className="nowrap" data-name="From">
                      {date(b.startsOn)}
                    </td>
                    <td data-name="To">
                      <span className="nowrap">{date(b.endsOn)}</span>
                      <small> {stayLength(b)}</small>
                    </td>
                    <td>
                      {b.status === "cancelled" ? <State of={b} /> : <LookTag look="out" />}
                    </td>
                    <td data-name="Contact">
                      <a href={`mailto:${b.email}?subject=Your stay at Bayagima, ${b.reference}`}>
                        {b.email}
                      </a>
                      <small>
                        {" "}
                        <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`}>{b.phone}</a>
                      </small>
                    </td>
                    <td className="num" data-name="Paid">
                      {money(b.paidCents, b.currency)}
                      {b.status === "confirmed" && owedOf(b) > 0 && (
                        <small> of {describePrice(b)}</small>
                      )}
                      {b.refundedCents > 0 && (
                        <small> {money(b.refundedCents, b.currency)} refunded</small>
                      )}
                    </td>
                    {comms && (
                      <td>
                        <Link href={`/staff/bookings/${b.id}/comms`} prefetch={false}>
                          Guest comms
                        </Link>
                      </td>
                    )}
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
            <Link href={`/staff?show=past&page=${page - 1}`} className="as-button plain">
              Before
            </Link>
          )}
          <span>Page {page}</span>
          {found.length > PER_PAGE && (
            <Link href={`/staff?show=past&page=${page + 1}`} className="as-button plain">
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

type CardProps = { booking: Booking; clash: boolean; comms?: boolean; children?: React.ReactNode };

function Card({ booking: b, clash, comms, children }: CardProps) {
  const owed = b.status === "confirmed" ? owedOf(b) : 0;
  // On the day itself the timer may still have to run.
  const isUnpaid = owed > 0 && !!b.balanceOn && b.balanceOn < todayInSriLanka();
  return (
    <article>
      <div className="article__top">
        <h3>{describeStay(b)}</h3>
        <State of={b} />
      </div>
      {clash && (
        <p className="bad">
          Airbnb has a reservation on some of these nights too. Decide which guest to move, and tell
          them soon.
        </p>
      )}
      {isUnpaid && (
        <p className="bad">
          The second half, {money(owed, b.currency)}, was due on {longDay(b.balanceOn!)} and is not
          paid. The guest has a link to pay it. Two days after we told them, the booking is cancelled by
          itself.
        </p>
      )}
      <dl className="facts facts--wide">
        <Fact name="Guest">{b.name}</Fact>
        <Fact name={b.status === "held" ? "To pay" : "Paid"}>
          {owed > 0 ? `${money(b.paidCents, b.currency)} of ${describePrice(b)}` : describePrice(b)}
          {b.status === "cancelled" && `, ${money(b.refundedCents, b.currency)} refunded`}
        </Fact>
        {owed > 0 && b.balanceOn && !isUnpaid && (
          <Fact name="Second half">Charged by itself on {longDay(b.balanceOn)}</Fact>
        )}
        <Fact name="Email">
          <a href={`mailto:${b.email}?subject=Your stay at Bayagima, ${b.reference}`}>{b.email}</a>
        </Fact>
        <Fact name="Phone">
          <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`}>{b.phone}</a>
        </Fact>
        <Fact name="Reference">{b.reference}</Fact>
        {b.note && <Fact name="Note">{b.note}</Fact>}
      </dl>
      {comms && (
        <p>
          <Link href={`/staff/bookings/${b.id}/comms`} className="as-button plain">
            <Icon name="emails" /> Guest comms
          </Link>
        </p>
      )}
      {children}
    </article>
  );
}
