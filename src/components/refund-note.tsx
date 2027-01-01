import { cancelUntil, lastDayToCancel, longDay } from "@/lib/cancel-days";
import type { Day } from "@/lib/dates";

type Props = { startsOn: Day; cancelDays: number | null; terms: string; today: Day };

/**
 * The cancellation terms for a guest who is about to pay. It says in short whether they will get a
 * cancel button, and the full terms fold out. Without such a button, the full terms stand alone.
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
            ? cancelUntil({ startsOn, cancelDays }, today)
            : `Easy to cancel. Use the instant refund button on your booking page, or the link in your email, until ${longDay(last)}.`}
        </strong>
      </p>
      <p>
        {today > last
          ? "If your plans change, please contact us."
          : "You get back what you paid, less Stripe’s processing fee. Banks can take a week or two to show it."}
      </p>
      {terms && (
        <details>
          <summary>Full cancellation terms</summary>
          <p className="refund__terms">{terms}</p>
        </details>
      )}
    </div>
  );
}
