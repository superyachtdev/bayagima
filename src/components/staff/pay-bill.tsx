import type { recordPayment } from "@/app/staff/desk-actions";
import { W } from "@/components/simple/words";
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
            {isBack ? W.gaveByCard(sum) : W.paidByCard(sum)}
          </button>
          {isBack && byStripe && (
            <button className="plain" name="method" value="stripe">
              {W.sendToCard(sum)}
            </button>
          )}
        </div>
      </ResultForm>
      <details className="fold">
        <summary>{isBack ? W.givePart : W.payPart}</summary>
        <ResultForm action={action} className="row">
          {hidden}
          <label>
            {W.amount}
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            {W.inMoney}
            <select name="in">
              {lkr && <option value="lkr">{place().currency === "LKR" ? W.rupees : place().currency}</option>}
              <option value="usd">{W.dollars}</option>
            </select>
          </label>
          {isBack && byStripe && (
            <label>
              {W.how}
              <select name="method">
                <option value="card machine">{W.cardMachine}</option>
                <option value="stripe">{W.backByStripe}</option>
              </select>
            </label>
          )}
          <button className="plain">{W.save}</button>
        </ResultForm>
      </details>
    </div>
  );
}
