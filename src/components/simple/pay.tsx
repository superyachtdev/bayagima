import Link from "next/link";
import { recordPayment } from "@/app/staff/desk-actions";
import { PayBill } from "@/components/staff/pay-bill";
import type { Bill } from "@/lib/bills";
import type { Booking } from "@/lib/bookings";
import type { Permission } from "@/lib/permissions";
import { money } from "@/lib/rates";
import { inRupees, rupees } from "@/lib/rupees";
import { W } from "./words";

type Props = {
  booking: Booking;
  bills: Bill[];
  can: Permission[];
  rate: number;
  next: string;
  /** What the way on is called while something is still open. Left out, they have to pay first. */
  later?: string;
};

/** One bill after another, until nothing is open. */
export function Pay({ booking: b, bills, can, rate, next, later }: Props) {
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
  return (
    <>
      <Sum bill={bill} currency={b.currency} rate={rate} />
      {bills.length > 1 && <p>{W.payFor(bill.name)}</p>}
      {can.includes("payments") ? (
        <PayBill
          id={b.id}
          bill={bill}
          currency={b.currency}
          lkr={inRupees(bill, rate)}
          action={recordPayment}
          byStripe={bill.number === 1 && !!b.stripePayment && can.includes("hotel-refunds")}
        />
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

/** What is open on a bill, large, in rupees and dollars. */
export function Sum({ bill, currency, rate }: { bill: Bill; currency: string; rate: number }) {
  const usd = money(Math.abs(bill.owedCents), currency);
  const lkr = inRupees(bill, rate);
  const sum = lkr ? rupees(Math.abs(lkr.owed)) : usd;
  return (
    <p className="easy__sum">
      {bill.owedCents < 0 ? W.backTitle(sum) : W.payTitle(sum)}
      {lkr && <small>{usd}</small>}
    </p>
  );
}
