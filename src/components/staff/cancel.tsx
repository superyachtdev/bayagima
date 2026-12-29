import { cancel } from "@/app/staff/actions";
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
              It is our fault, so refund all {money(b.paidCents, b.currency)} and pay the fee ourselves
            </label>
          </>
        ) : (
          <label>
            Refund, up to {money(b.paidCents, b.currency)}
            <input name="refund" inputMode="decimal" required placeholder="0" />
          </label>
        )}
        {b.roomTypeId !== VILLA && b.paidCents > 0 && (
          <label>
            What was not paid on the website goes back
            <select name="by">
              <option value="cash">in cash</option>
              <option value="bank transfer">by bank transfer</option>
            </select>
          </label>
        )}
        <button className="stop">Cancel the booking and refund</button>
      </ResultForm>
    </details>
  );
}
