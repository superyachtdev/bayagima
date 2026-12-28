import type { Metadata } from "next";
import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { cancel } from "./actions";
import { requireStaff } from "./session";
import { Bar } from "@/components/staff/bar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { bookings } from "@/db/schema";
import { VILLA } from "@/lib/availability";
import {
  describePrice,
  describeStay,
  readClashes,
  releaseOldHolds,
  type Booking,
} from "@/lib/bookings";
import { nightsBetween, todayInSriLanka } from "@/lib/dates";
import { getServices, whatIsMissing } from "@/lib/offer";
import { readRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { inTestMode } from "@/lib/stripe";

export const metadata: Metadata = { title: "Bookings" };

export default async function BookingsPage() {
  const who = await requireStaff();
  const db = getDb();
  const services = getServices(db);
  if (services) await releaseOldHolds(services);

  const today = todayInSriLanka();
  const [{ room }, active, past, clashes] = await Promise.all([
    readRoomType(db, VILLA),
    db
      .select()
      .from(bookings)
      .where(and(inArray(bookings.status, ["held", "confirmed"]), gte(bookings.endsOn, today)))
      .orderBy(bookings.startsOn),
    db
      .select()
      .from(bookings)
      .where(
        or(
          eq(bookings.status, "cancelled"),
          and(eq(bookings.status, "confirmed"), lt(bookings.endsOn, today)),
        ),
      )
      .orderBy(desc(bookings.startsOn))
      .limit(30),
    readClashes(db),
  ]);
  const upcoming = active.filter((b) => b.status === "confirmed");
  const paying = active.filter((b) => b.status === "held");
  const clashing = new Set(clashes.map((c) => c.id));
  const missing = whatIsMissing(room);

  return (
    <>
      <Bar who={who} here="/staff" />
      <main>
        <h1>Bookings</h1>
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

        <h2>Coming up</h2>
        {upcoming.length === 0 && <p>No bookings from the website yet.</p>}
        {upcoming.map((b) => (
          <Card key={b.id} booking={b} clash={clashing.has(b.id)}>
            {who.role === "manager" && <Cancel booking={b} today={today} />}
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
              <Card key={b.id} booking={b} clash={false} />
            ))}
          </>
        )}
      </main>
    </>
  );
}

type CardProps = { booking: Booking; clash: boolean; children?: React.ReactNode };

function Card({ booking: b, clash, children }: CardProps) {
  return (
    <article>
      <h3>{describeStay(b)}</h3>
      {clash && (
        <p className="bad">
          Airbnb has a reservation on some of these nights too. Decide which guest to move, and tell
          them soon.
        </p>
      )}
      <p>
        <b>{b.name}</b>, {b.adults + b.children} guests
        {b.children > 0 && ` (${b.children} children)`}. Reference {b.reference}.
      </p>
      <p>
        <a href={`mailto:${b.email}?subject=Your stay at Bayagima, ${b.reference}`}>{b.email}</a>
        {" · "}
        <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`}>{b.phone}</a>
      </p>
      {b.note && <p>“{b.note}”</p>}
      <p>
        {b.status === "held" ? "To pay" : "Paid"}: {describePrice(b)}
        {b.status === "cancelled" &&
          `. Cancelled, with ${money(b.refundedCents, b.currency)} refunded`}
      </p>
      {children}
    </article>
  );
}

function Cancel({ booking: b, today }: { booking: Booking; today: string }) {
  const days = nightsBetween(today, b.startsOn);
  return (
    <details>
      <summary>Cancel this booking</summary>
      <ResultForm action={cancel}>
        <p>
          Check-in is {days > 0 ? `in ${days} days` : "today or has passed"}. The guest agreed to: “
          {b.terms}”
        </p>
        <input type="hidden" name="id" value={b.id} />
        <label>
          Refund, up to {describePrice(b)}
          <input name="refund" inputMode="decimal" required placeholder="0" />
        </label>
        <button className="stop">Cancel the booking and refund</button>
      </ResultForm>
    </details>
  );
}
