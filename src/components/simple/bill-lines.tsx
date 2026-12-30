import type { Bill, Charge } from "@/lib/bills";
import { money } from "@/lib/rates";
import { inRupees, rupees, toRupees } from "@/lib/rupees";
import { LineTimes, PaidTimes, TakenOff, type Steps } from "../staff/times";
import { W } from "./words";

type Props = {
  bills: Bill[];
  /** What happened to the food and drinks on them. */
  steps: Steps;
  currency: string;
  rate: number;
  /** What the price of the room is called. Left out for a table. */
  room?: string;
  /** A button next to a line. */
  action: (line: Charge, bill: Bill) => React.ReactNode;
};

/** Everything a guest has to pay, in rupees and dollars, with all their bills as one list. */
export function BillLines({ bills, steps, currency, rate, room, action }: Props) {
  const all = bills.map((bill) => ({ bill, lkr: inRupees(bill, rate) }));
  const add = (of: (x: (typeof all)[number]) => number) => all.reduce((sum, x) => sum + of(x), 0);
  const paid = add((x) => x.bill.paidCents);
  const owed = add((x) => x.bill.owedCents);
  const two = (cents: number, lkr: number) =>
    rate > 0 ? (
      <>
          {rupees(lkr)}
          <small>{money(cents, currency)}</small>
      </>
    ) : (
      money(cents, currency)
    );
  return (
    <>
    <ul className="list card easy__order easy__bill">
      {room && (
        <li>
          <span>{room}</span>
          <span>
            {two(bills[0].roomCents, all[0].lkr?.room ?? toRupees(bills[0].roomCents, rate))}
          </span>
        </li>
      )}
      {all.flatMap(({ bill, lkr }) =>
        bill.charges
          // A line that was taken off, and moving money between bills, would only confuse.
          .filter(
            (line) =>
              line.kind !== "share" &&
              line.takesOffId === null &&
              !bill.charges.some((c) => c.takesOffId === line.id),
          )
          .map((line) => (
            <li key={line.id}>
              <span>
                {line.what}
                <LineTimes line={line} steps={steps} />
              </span>
              <span className="easy__line">
                <span>{two(line.cents, lkr?.of(line) ?? 0)}</span>
                {action(line, bill)}
              </span>
            </li>
          )),
      )}
      {paid !== 0 && (
        <li>
          <span>
            {W.paid}
            {all.map(({ bill, lkr }) => (
              <PaidTimes
                key={bill.number}
                payments={bill.payments}
                sum={(p) => (lkr ? rupees(Math.abs(lkr.of(p))) : money(Math.abs(p.cents), currency))}
              />
            ))}
          </span>
          <span>
            {two(
              paid,
              add((x) => x.lkr?.paid ?? 0),
            )}
          </span>
        </li>
      )}
      <li>
        <b>{owed < 0 ? W.weOwe : W.toPay}</b>
        <b>{two(Math.abs(owed), Math.abs(add((x) => x.lkr?.owed ?? 0)))}</b>
      </li>
    </ul>
    <TakenOff charges={bills.flatMap((bill) => bill.charges)} steps={steps} />
    </>
  );
}
