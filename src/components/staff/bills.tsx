import Link from "next/link";
import {
  addExtra,
  cancelInvoice,
  giveDiscount,
  issueInvoice,
  recordPayment,
  removeLine,
  saveBillName,
  splitBill,
} from "@/app/staff/desk-actions";
import { PayBill } from "./pay-bill";
import { PrintButton } from "./print-button";
import { ResultForm } from "./result-form";
import { LineTimes, Moments, type Steps } from "./times";
import type { Bill, Invoice, readExtras } from "@/lib/bills";
import type { Booking } from "@/lib/bookings";
import { formatDay, todayInSriLanka, type Day } from "@/lib/dates";
import type { HotelSettings } from "@/lib/hotel-settings";
import type { Permission } from "@/lib/permissions";
import { money } from "@/lib/rates";
import { both, inRupees, rupees } from "@/lib/rupees";

type Props = {
  booking: Booking;
  bills: Bill[];
  steps: Steps;
  papers: Invoice[];
  extras: Awaited<ReturnType<typeof readExtras>>;
  settings: HotelSettings;
  can: Permission[];
};

export const KINDS = {
  food: "Food",
  drinks: "Drinks",
  tours: "Tours",
  transport: "Transfers",
  laundry: "Laundry",
  other: "Other",
};
export const HOW = {
  stripe: "Website, by card",
  cash: "Cash",
  "card machine": "Card machine",
  "booking site": "Paid to the booking site",
  "bank transfer": "Bank transfer",
};

/** After the books of a day are closed, what comes in counts for the next day. */
const countsFor = ({ day, at }: { day: Day; at: Date }) =>
  day !== todayInSriLanka(at) && (
    <small>In the books of {formatDay(day, { day: "numeric", month: "short" })}</small>
  );

export function Bills({ booking: b, bills, steps, papers, extras, settings, can }: Props) {
  const say = (cents: number) => money(cents, b.currency);
  const may = (p: Permission) => can.includes(p);
  const id = <input type="hidden" name="id" value={b.id} />;
  const next = Math.max(...bills.map((bill) => bill.number)) + 1;
  const open = bills.filter((bill) => !bill.invoice);
  const choose = (name: string, label: string, withNew: boolean, start?: number) => (
    <label>
      {label}
      <select name={name} defaultValue={start} key={`${start}-${next}`}>
        {open.map((bill) => (
          <option key={bill.number} value={bill.number}>
            {bill.number}: {bill.name}
          </option>
        ))}
        {withNew && <option value={next}>{next}: a new bill</option>}
      </select>
    </label>
  );

  return (
    <section className="card">
      <div className="bill-head">
        <h2 id="bills">{bills.length > 1 ? "Bills" : "Bill"}</h2>
        <PrintButton label="Print for the guest" />
      </div>
      {bills.map((bill) => {
        const lkr = inRupees(bill, settings.rupees);
        return (
          <article key={bill.number}>
            <h3>
              {bills.length > 1 && `${bill.number}. `}
              {bill.name}
            </h3>
            <table className="bill">
              <tbody>
                {bill.number === 1 && (
                  <tr>
                    <td>Room</td>
                    <td>
                      <Two usd={say(bill.roomCents)} lkr={lkr && lkr.room} />
                    </td>
                    <td />
                  </tr>
                )}
                {bill.charges.map((line) => {
                  const isGone =
                    line.takesOffId !== null || bill.charges.some((c) => c.takesOffId === line.id);
                  return (
                    <tr key={line.id} className={isGone ? "is-gone" : undefined}>
                      <td>
                        {line.takesOffId ? "Taken off: " : ""}
                        {line.what}
                        {line.takesOffId ? (
                          <Moments all={[{ what: "Taken off", at: line.at, who: line.who }]} />
                        ) : (
                          <LineTimes line={line} steps={steps} />
                        )}
                        {countsFor(line)}
                      </td>
                      <td>
                        <Two usd={say(line.cents)} lkr={lkr && lkr.of(line)} />
                      </td>
                      <td>
                        {may("bills") && !isGone && !bill.invoice && line.kind !== "share" && (
                          <ResultForm action={removeLine}>
                            {id}
                            <input type="hidden" name="line" value={line.id} />
                            <button className="plain" aria-label={`Take off ${line.what}`}>
                              Take off
                            </button>
                          </ResultForm>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr className="is-sum">
                  <td>Total, taxes included</td>
                  <td>
                    <Two usd={say(bill.totalCents)} lkr={lkr && lkr.total} />
                  </td>
                  <td />
                </tr>
                {bill.payments.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.cents < 0 ? "Given back" : "Paid"}: {HOW[p.method].toLowerCase()}
                      <Moments
                        all={[{ what: p.cents < 0 ? "Given back" : "Paid", at: p.at, who: p.who }]}
                      />
                      {countsFor(p)}
                    </td>
                    <td>
                      <Two usd={say(-p.cents)} lkr={lkr && -lkr.of(p)} />
                    </td>
                    <td />
                  </tr>
                ))}
                <tr className="is-sum">
                  <td>{bill.owedCents < 0 ? "We owe the guest" : "Still to pay"}</td>
                  <td>
                    <Two usd={say(Math.abs(bill.owedCents))} lkr={lkr && Math.abs(lkr.owed)} />
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>

            {may("payments") && bill.owedCents !== 0 && (
              <PayBill
                id={b.id}
                bill={bill}
                currency={b.currency}
                lkr={lkr}
                action={recordPayment}
                byStripe={bill.number === 1 && !!b.stripePayment && may("hotel-refunds")}
              />
            )}

            {bill.invoice ? (
              <>
                <p>
                  <Link href={`/staff/bookings/${b.id}/invoice/${bill.invoice.number}`}>
                    Invoice {bill.invoice.serial}
                  </Link>
                  . This bill is locked.
                </p>
                {may("invoices") && (
                  <details className="fold">
                    <summary>Cancel the invoice to change the bill</summary>
                    <ResultForm action={cancelInvoice} className="row">
                      <input type="hidden" name="number" value={bill.invoice.number} />
                      <label>
                        Why
                        <input name="why" required maxLength={120} />
                      </label>
                      <button className="plain">Make a credit note</button>
                    </ResultForm>
                  </details>
                )}
              </>
            ) : (
              <>
                {may("bills") && (
                  <details className="fold">
                    <summary>Who the bill is for</summary>
                    <ResultForm action={saveBillName} className="row">
                      {id}
                      <input type="hidden" name="bill" value={bill.number} />
                      <label>
                        Name or company
                        <input name="name" required maxLength={120} defaultValue={bill.name} />
                      </label>
                      <label>
                        Address
                        <input name="address" maxLength={300} defaultValue={bill.address} />
                      </label>
                      <label>
                        Their tax number, if they have one
                        <input name="taxNumber" maxLength={30} defaultValue={bill.taxNumber} />
                      </label>
                      <button className="plain">Save</button>
                    </ResultForm>
                  </details>
                )}
                {may("invoices") && bill.totalCents > 0 && (
                  <details className="fold">
                    <summary>Make the invoice</summary>
                    <p>
                      Do this at the end, because it locks the bill.
                      {!settings.confirmed &&
                        " It says “Sample” until someone confirms the tax details in Settings."}
                    </p>
                    <ResultForm action={issueInvoice} className="row">
                      {id}
                      <input type="hidden" name="bill" value={bill.number} />
                      <button>Make invoice</button>
                    </ResultForm>
                  </details>
                )}
              </>
            )}
          </article>
        );
      })}

      {open.length > 0 && may("bills") && (
        <>
          <h3>Add an extra</h3>
          <ResultForm action={addExtra} className="row">
            {id}
            <label>
              What
              <select name="extra" required defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {Object.entries(KINDS).map(([kind, label]) => {
                  const own = extras.filter((e) => e.kind === kind);
                  return (
                    own.length > 0 && (
                      <optgroup key={kind} label={label}>
                        {own.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}, {both(e.cents, b.currency, settings.rupees)}
                          </option>
                        ))}
                      </optgroup>
                    )
                  );
                })}
              </select>
            </label>
            <label>
              How many
              <input name="count" type="number" min={1} max={99} required defaultValue={1} />
            </label>
            {choose("bill", "On bill", true, open[0].number)}
            <button>Add</button>
          </ResultForm>
          <details className="fold">
            <summary>Something that is not on the list</summary>
            <ResultForm action={addExtra} className="row">
              {id}
              <label>
                What
                <input name="name" required maxLength={120} />
              </label>
              <label>
                Kind
                <select name="kind" defaultValue="other">
                  {Object.entries(KINDS).map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Price of one
                <input name="cents" inputMode="decimal" required />
              </label>
              <label>
                How many
                <input name="count" type="number" min={1} max={99} required defaultValue={1} />
              </label>
              {choose("bill", "On bill", true, open[0].number)}
              <button>Add</button>
            </ResultForm>
          </details>
          <details className="fold">
            <summary>Split the bill</summary>
            <p>Moves an amount from one bill to another. You can also add extras to a new bill.</p>
            <ResultForm action={splitBill} className="row">
              {id}
              <label>
                Amount
                <input name="cents" inputMode="decimal" required />
              </label>
              {choose("from", "From bill", false, open[0].number)}
              {choose("to", "To bill", true, next)}
              <label>
                What the bills should say
                <input name="what" maxLength={120} placeholder="Part of bill 1" />
              </label>
              <button className="plain">Move</button>
            </ResultForm>
          </details>
        </>
      )}
      {open.length > 0 && may("bill-discounts") && (
        <details className="fold">
          <summary>Give a discount</summary>
          <ResultForm action={giveDiscount} className="row">
            {id}
            <label>
              Amount
              <input name="cents" inputMode="decimal" required />
            </label>
            <label>
              What it is for
              <input name="what" required maxLength={120} />
            </label>
            {choose("bill", "On bill", false, open[0].number)}
            <button className="plain">Take it off the bill</button>
          </ResultForm>
        </details>
      )}

      {papers.length > 0 && (
        <details className="fold">
          <summary>All invoices and credit notes</summary>
          <ul className="list">
            {papers.map((p) => (
              <li key={p.number}>
                <Link href={`/staff/bookings/${b.id}/invoice/${p.number}`}>{p.serial}</Link>
                <span>
                  {p.creditsNumber ? "Credit note" : "Invoice"}, bill {p.bill}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** An amount in dollars, with the rupees under it. */
const Two = ({ usd, lkr }: { usd: string; lkr: number | null }) => (
  <>
    {usd}
    {lkr !== null && (
      <>
        <br />
        <small>{rupees(lkr)}</small>
      </>
    )}
  </>
);
