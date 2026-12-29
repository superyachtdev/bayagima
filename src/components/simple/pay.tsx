import Link from "next/link";
import { recordPayment } from "@/app/staff/desk-actions";
import { ResultForm } from "@/components/staff/result-form";
import type { Bill } from "@/lib/bills";
import type { Booking } from "@/lib/bookings";
import type { Permission } from "@/lib/permissions";
import { money } from "@/lib/rates";
import { W } from "./words";

type Props = {
  booking: Booking;
  bills: Bill[];
  can: Permission[];
  next: string;
  /** What the way on is called while something is still open. Left out, they have to pay first. */
  later?: string;
};

/** One bill after another, until nothing is open. */
export function Pay({ booking: b, bills, can, next, later }: Props) {
  const bill = bills.find((x) => x.owedCents !== 0);
  if (!bill) {
    return (
      <>
        <p className="good">{W.allPaid}</p>
        <Link href={next} className="as-button">
          {W.next}
        </Link>
      </>
    );
  }
  const isBack = bill.owedCents < 0;
  const sum = money(Math.abs(bill.owedCents), b.currency);
  const byStripe =
    isBack && bill.number === 1 && !!b.stripePayment && can.includes("hotel-refunds");
  const ways = [
    ...(byStripe ? [["stripe", W.toCard]] : []),
    ["cash", W.cash],
    ["card machine", W.cardMachine],
    ["bank transfer", W.bank],
  ];
  return (
    <>
      <p className="easy__sum">{isBack ? W.backTitle(sum) : W.payTitle(sum)}</p>
      {bills.length > 1 && <p>{W.payFor(bill.name)}</p>}
      {can.includes("payments") ? (
        <ResultForm action={recordPayment} key={`${bill.number}-${bill.owedCents}`}>
          <input type="hidden" name="id" value={b.id} />
          <input type="hidden" name="bill" value={bill.number} />
          <input type="hidden" name="way" value={isBack ? "back" : "in"} />
          <fieldset>
            <legend>{isBack ? W.giveHow : W.payHow}</legend>
            <div className="picks">
              {ways.map(([value, name]) => (
                <label key={value} className="pick">
                  <input type="radio" name="method" value={value} required />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            {W.amount}
            <input
              name="amount"
              inputMode="decimal"
              required
              defaultValue={(Math.abs(bill.owedCents) / 100).toFixed(2)}
            />
          </label>
          <button>{isBack ? W.gaveMoney : W.gotMoney}</button>
        </ResultForm>
      ) : (
        <p className="bad">{W.askManager}</p>
      )}
      {later && (
        <Link href={next} className="as-button plain">
          {later}
        </Link>
      )}
    </>
  );
}
