import { cancel } from "@/app/staff/actions";
import { markNoShow } from "@/app/staff/bookings/actions";
import { ResultForm } from "./result-form";
import { VILLA } from "@/lib/availability";
import type { Booking } from "@/lib/bookings";
import { nightsBetween, type Day } from "@/lib/dates";
import { money } from "@/lib/rates";

export function Cancel({ booking: b, today }: { booking: Booking; today: Day }) {
  const days = nightsBetween(today, b.startsOn);
  const keepsFee = b.cancelDays !== null && !!b.stripePayment;
  return (
    <details className="fold">
      <summary>Cancel this booking</summary>
      <ResultForm action={cancel}>
        <p>
          Check-in is{" "}
          {days > 0 ? `in ${days} ${days === 1 ? "day" : "days"}` : "today or has passed"}.
          {b.terms && ` The guest agreed to: “${b.terms}”`}
        </p>
        <input type="hidden" name="id" value={b.id} />
        {keepsFee ? (
          <>
            <label>
              Refund. Leave it empty to give back everything but Stripe’s fee
              <input name="refund" inputMode="decimal" />
            </label>
            <label className="tick">
              <input type="checkbox" name="everything" />
              It is our fault, so refund all {money(b.paidCents, b.currency)} and pay the fee
              ourselves
            </label>
          </>
        ) : (
          <label>
            Refund, up to {money(b.paidCents, b.currency)}
            <input name="refund" inputMode="decimal" required placeholder="0" />
          </label>
        )}
        {b.roomTypeId !== VILLA && b.paidCents > 0 && (
          <p>What was not paid on the website goes back on the card machine.</p>
        )}
        <button className="stop">Cancel the booking and refund</button>
      </ResultForm>
    </details>
  );
}

/** For a guest who never came. We keep what they paid, or a part of it, and the room is free again. */
export function NoShow({ booking: b }: { booking: Booking }) {
  return (
    <details className="fold">
      <summary>They didn’t come</summary>
      <ResultForm action={markNoShow}>
        <p>
          This ends the booking and frees the room. {b.terms && `The guest agreed to: “${b.terms}”`}
        </p>
        <input type="hidden" name="id" value={b.id} />
        {b.paidCents > 0 ? (
          <label>
            Keep, of the {money(b.paidCents, b.currency)} they paid
            <input
              name="keep"
              inputMode="decimal"
              required
              defaultValue={String(b.paidCents / 100)}
            />
          </label>
        ) : (
          <>
            <input type="hidden" name="keep" value="0" />
            <p>They have not paid anything, so there is nothing to keep.</p>
          </>
        )}
        <button className="stop">Mark as did not come</button>
      </ResultForm>
    </details>
  );
}
