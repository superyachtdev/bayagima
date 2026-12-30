import { W } from "@/components/simple/words";
import type { Bill, Charge } from "@/lib/bills";
import { formatTime } from "@/lib/dates";
import type { Step } from "@/lib/orders";

export type Steps = Map<string, Step[]>;
type Moment = { what: string; at: Date | null; who: string };

/** What each step is called. Going back a step has its own words. */
const moments = (steps: Step[]): Moment[] =>
  steps.map(({ status, at, who }, n) => {
    const wasServed = steps[n - 1]?.status === "served";
    const what = status === "ready" && wasServed ? W.stepNotServed : W.steps[status];
    return { what, at, who };
  });

/** One line for each thing that happened, with the date, the time and who did it. */
export const Moments = ({ all }: { all: Moment[] }) =>
  all.length > 0 && (
    <span className="times">
      {all.map(({ what, at, who }, n) => (
        <small key={n}>
          {what}
          {at && ` ${formatTime(at)}`}
          {who && `, ${who}`}
        </small>
      ))}
    </span>
  );

/** What happened to a line of an order after it was sent. */
export const StepTimes = ({ steps }: { steps: Step[] }) => <Moments all={moments(steps)} />;

/** When something was put on a bill and, for food and drinks, what happened after that. */
export function LineTimes({ line, steps }: { line: Pick<Charge, "at" | "who" | "orderLine">; steps: Steps }) {
  const own = line.orderLine ? (steps.get(line.orderLine) ?? []) : [];
  return (
    <Moments
      all={[
        { what: line.orderLine ? W.ordered : W.addedAt, at: line.at, who: line.who },
        // The bill says itself what was taken off.
        ...moments(own.filter((s) => s.status !== "cancelled")),
      ]}
    />
  );
}

/** What is no longer on the bill, so that nobody has to guess what happened to it. */
export function TakenOff({ charges, steps }: { charges: Charge[]; steps: Steps }) {
  const gone = charges.flatMap((line) => {
    const off = charges.find((c) => c.takesOffId === line.id);
    return off && line.kind !== "share" ? [{ line, off }] : [];
  });
  if (gone.length === 0) return null;
  return (
    <details className="easy__more">
      <summary>{W.takenOff(gone.length)}</summary>
      <ul className="list">
        {gone.map(({ line, off }) => (
          <li key={line.id}>
            <span>
              {line.what}
              <LineTimes line={line} steps={steps} />
              <Moments all={[{ what: W.wasTakenOff, at: off.at, who: off.who }]} />
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** When each payment came in, or was given back. */
export const PaidTimes = ({ payments, sum }: { payments: Bill["payments"]; sum: (p: Bill["payments"][number]) => string }) => (
  <Moments
    all={payments.map((p) => ({ what: `${p.cents < 0 ? W.gaveBack : W.gotPaid} ${sum(p)},`, at: p.at, who: p.who }))}
  />
);
