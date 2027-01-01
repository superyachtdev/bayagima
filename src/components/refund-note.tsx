import { lastDayToCancel, longDay } from "@/lib/cancel-days";
import type { Day } from "@/lib/dates";

type Props = { startsOn: Day; cancelDays: number | null; today: Day };

/** Tells a guest who is about to pay about the cancel button. Nothing if they would not get one. */
export function RefundNote({ startsOn, cancelDays, today }: Props) {
  const last = lastDayToCancel({ startsOn, cancelDays });
  if (!last || today > last) return null;
  return (
    <div className="refund">
      <p>
        <strong>
          Plans change. Your booking page has an instant refund button, so you can easily cancel and
          refund yourself until {longDay(last)}.
        </strong>
      </p>
      <p>
        You get back what you paid, less the card payment fee. We send it straight away, and banks
        can take a week or two to show it.
      </p>
    </div>
  );
}
