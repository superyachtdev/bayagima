import type { recordPayment } from "@/app/staff/desk-actions";
import type { Bill } from "@/lib/bills";
import { money } from "@/lib/rates";
import { rupees, type inRupees } from "@/lib/rupees";
import { ResultForm } from "./result-form";
import { place } from "@/lib/place";

type Props = {
  /** The booking or the table. */
  id: string;
  bill: Bill;
  currency: string;
  lkr: ReturnType<typeof inRupees>;
  action: typeof recordPayment;
  /** The guest paid on the website and we owe them money, so it can go back to that card. */
  byStripe?: boolean;
};

/** Money for one bill, in or back. We only take the card machine, so most of the time it is one tap. */
export function PayBill({ id, bill, currency, lkr, action, byStripe }: Props) {
  const isBack = bill.owedCents < 0;
  const owed = Math.abs(bill.owedCents);
  const sum = lkr ? rupees(Math.abs(lkr.owed)) : money(owed, currency);
  const hidden = (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="bill" value={bill.number} />
      <input type="hidden" name="way" value={isBack ? "back" : "in"} />
    </>
  );
  return (
    <div className="pay-bill" key={bill.owedCents}>
      <ResultForm action={action}>
        {hidden}
        <input type="hidden" name="amount" value={owed / 100} />
        <div className="turns">
          <button name="method" value="card machine">
            {isBack ? `Gave back ${sum} on the card machine` : `Paid ${sum} by card machine`}
          </button>
          {isBack && byStripe && (
            <button className="plain" name="method" value="stripe">
              Send {sum} back to the card they used on the website
            </button>
          )}
        </div>
      </ResultForm>
      <details className="fold">
        <summary>{isBack ? "Give back only a part" : "They pay only a part"}</summary>
        <ResultForm action={action} className="row">
          {hidden}
          <label>
            Amount
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            In
            <select name="in">
              {lkr && <option value="lkr">{place().currency === "LKR" ? "Rupees" : place().currency}</option>}
              <option value="usd">US dollars</option>
            </select>
          </label>
          {isBack && byStripe && (
            <label>
              How
              <select name="method">
                <option value="card machine">Card machine</option>
                <option value="stripe">Back to their card, through Stripe</option>
              </select>
            </label>
          )}
          <button className="plain">Save</button>
        </ResultForm>
      </details>
    </div>
  );
}
