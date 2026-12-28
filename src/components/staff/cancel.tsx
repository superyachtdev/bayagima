import { cancel } from "@/app/staff/actions";
import { ResultForm } from "./result-form";
import type { Booking } from "@/lib/bookings";
import { nightsBetween, type Day } from "@/lib/dates";
import { money } from "@/lib/rates";

export function Cancel({ booking: b, today }: { booking: Booking; today: Day }) {
  const days = nightsBetween(today, b.startsOn);
  return (
    <details>
      <summary>Cancel this booking</summary>
      <ResultForm action={cancel}>
        <p>
          Check-in is {days > 0 ? `in ${days} ${days === 1 ? "day" : "days"}` : "today or has passed"}.
          {b.terms && ` The guest agreed to: “${b.terms}”`}
        </p>
        <input type="hidden" name="id" value={b.id} />
        <label>
          Refund, up to {money(b.paidCents, b.currency)}
          <input name="refund" inputMode="decimal" required placeholder="0" />
        </label>
        <button className="stop">Cancel the booking and refund</button>
      </ResultForm>
    </details>
  );
}
