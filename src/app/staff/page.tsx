import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { requireStaff } from "./session";
import { Bar } from "@/components/staff/bar";
import { Fact } from "@/components/staff/fact";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { State } from "@/components/staff/state";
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
import { owedOf } from "@/lib/bills";
import { longDay } from "@/lib/cancel-days";
import { getServices, whatIsMissing } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { countNights, money } from "@/lib/rates";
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

export default async function BookingsPage() {
  const who = await requireStaff("villa-bookings");
  const db = getDb();
  const services = getServices(db);
  if (services) await releaseOldHolds(services);
  await sendBookingEmails(db);

  const today = todayInSriLanka();
  const [{ room }, active, past, clashes, unsent] = await Promise.all([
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
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.roomTypeId, VILLA),
          or(
            eq(bookings.status, "cancelled"),
            and(eq(bookings.status, "confirmed"), lt(bookings.endsOn, today)),
          ),
        ),
      )
      .orderBy(desc(bookings.startsOn))
      .limit(30),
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
  const comms = who.can.includes("messages");
  const short = (day: Day) => formatDay(day, { day: "numeric", month: "short" });

  return (
    <>
      <Bar who={who} here="/staff" />
      <main>
        <Head title="Villa bookings" about="Bookings from our website. Airbnb keeps its own." />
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

        {past.length > 0 && (
          <>
            <h2>Past and cancelled</h2>
            {past.map((b) => (
              <Card key={b.id} booking={b} clash={false} comms={comms} />
            ))}
          </>
        )}
      </main>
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
