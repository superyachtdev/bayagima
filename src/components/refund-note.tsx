import { lastDayToCancel, longDay } from "@/lib/cancel-days";
import type { Day } from "@/lib/dates";

type Props = { startsOn: Day; cancelDays: number | null; terms: string; today: Day };

/**
 * The cancellation terms for a guest who is about to pay, in short, with the full terms to fold out.
 * Only a guest who can still cancel reads about the refund button. Without any days set, the full
 * terms stand alone.
 */
export function RefundNote({ startsOn, cancelDays, terms, today }: Props) {
  const last = lastDayToCancel({ startsOn, cancelDays });
  if (!last) {
    return terms ? (
      <div className="refund">
        <p className="refund__terms">{terms}</p>
      </div>
    ) : null;
  }
  return (
    <div className="refund">
      <p>
        <strong>
          {today > last
            ? `Cancel up to ${cancelDays} ${cancelDays === 1 ? "day" : "days"} before arrival.`
            : `Easy to cancel. Use the instant refund button on your booking page, or the link in your email, until ${longDay(last)}.`}
        </strong>
      </p>
      {today <= last && (
        <p>
          You get back what you paid, less Stripe’s processing fee. Banks can take a week or two to
          show it.
        </p>
      )}
      {terms && (
        <details>
          <summary>Full cancellation terms</summary>
          <p className="refund__terms">{terms}</p>
        </details>
      )}
    </div>
  );
}
