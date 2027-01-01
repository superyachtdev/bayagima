import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { sendInvoice } from "../../../../desk-actions";
import { requireStaff } from "../../../../session";
import { Bar } from "@/components/staff/bar";
import { HOW } from "@/components/staff/bills";
import { Fact } from "@/components/staff/fact";
import { PrintButton } from "@/components/staff/print-button";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readInvoice } from "@/lib/bills";
import { readBooking } from "@/lib/bookings";
import { formatDay, type Day } from "@/lib/dates";
import { taxesInside } from "@/lib/taxes";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Invoice" };

const amount = (cents: number) =>
  (cents / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Sri Lanka's tax office asks for the month first. */
const date = (day: Day) =>
  formatDay(day, { day: "2-digit", month: "2-digit", year: "numeric" }).replace(
    /(\d+)\/(\d+)\//,
    "$2/$1/",
  );

export default async function InvoicePage({
  params,
}: PageProps<"/staff/bookings/[id]/invoice/[number]">) {
  const who = await requireStaff("bookings");
  const { id, number } = await params;
  const found = await readInvoice(getDb(), Number(number) || 0);
  if (!found || found.invoice.bookingId !== id) notFound();
  const { invoice, content: c, credit } = found;
  const booking = await readBooking(getDb(), id);
  const isCredit = !!c.credits;
  // A credit note takes everything back.
  const sign = isCredit ? -1 : 1;
  const kind = isCredit ? "credit note" : "invoice";
  const beforeVat = c.totalCents - c.taxes.vat;
  // Each line without VAT. The last one takes what rounding leaves over.
  const lines = c.lines.map((line) => ({
    ...line,
    net: line.cents - taxesInside(line.cents, c.rates).vat,
  }));
  const last = lines.at(-1);
  if (last) last.net += beforeVat - lines.reduce((sum, line) => sum + line.net, 0);

  const rupees = (cents: number) => Math.round(cents * c.rupees);
  const totalRupees = c.totalLkr ?? rupees(c.totalCents);
  const vatRupees = taxesInside(totalRupees, c.rates).vat;
  const sums = [
    { name: "Total without VAT", cents: beforeVat, lkr: totalRupees - vatRupees },
    { name: `VAT ${c.rates.vat}%`, cents: c.taxes.vat, lkr: vatRupees },
    { name: "Total with VAT", cents: c.totalCents, lkr: totalRupees },
  ];
  const currency = c.currency.toUpperCase();

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <div className="turns no-print">
          <Link href={`/staff/bookings/${id}#bills`} className="as-button plain">
            Back to the booking
          </Link>
          <PrintButton />
        </div>
        {who.can.includes("invoices") && (
          <ResultForm action={sendInvoice} className="row no-print">
            <input type="hidden" name="number" value={invoice.number} />
            <label>
              Email it to
              <input
                name="to"
                type="email"
                required
                maxLength={254}
                defaultValue={booking?.email}
              />
            </label>
            <button className="plain">Send</button>
          </ResultForm>
        )}
        {credit && (
          <p className="bad no-print">
            This invoice was cancelled with{" "}
            <Link href={`/staff/bookings/${id}/invoice/${credit.number}`}>{credit.serial}</Link>.
          </p>
        )}
        <section className="paper">
          <h1>{(c.confirmed ? `Tax ${kind}` : `Sample ${kind}`).toUpperCase()}</h1>
          {!c.confirmed && (
            <p className="bad">
              This is a sample. The tax details are not confirmed yet, so it is not a tax invoice.
            </p>
          )}
          <div className="paper__two">
            <dl className="facts">
              <Fact name="From">
                {c.company.company}
                {c.company.address && (
                  <>
                    <br />
                    {c.company.address}
                  </>
                )}
                {c.company.phone && (
                  <>
                    <br />
                    {c.company.phone}
                  </>
                )}
              </Fact>
              <Fact name="Our TIN">{c.company.taxNumber || "Not entered yet"}</Fact>
            </dl>
            <dl className="facts">
              <Fact name="To">
                {c.name}
                {c.address && (
                  <>
                    <br />
                    {c.address}
                  </>
                )}
              </Fact>
              {c.taxNumber && <Fact name="Their TIN">{c.taxNumber}</Fact>}
            </dl>
          </div>
          <dl className="facts">
            <Fact name="Number">{invoice.serial}</Fact>
            <Fact name="Date">{date(invoice.day)} (month/day/year)</Fact>
            <Fact name="Date of supply">{date(c.suppliedOn)}</Fact>
            <Fact name="Booking">{c.reference}</Fact>
            {c.credits && (
              <Fact name="Cancels">
                {c.credits}
                {c.why && `, because: ${c.why}`}
              </Fact>
            )}
          </dl>
          <table className="bill">
            <thead>
              <tr>
                <th>Description</th>
                <th>Without VAT, {currency}</th>
                <th>With VAT, {currency}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={i}>
                  <td>{line.what}</td>
                  <td>{amount(sign * line.net)}</td>
                  <td>{amount(sign * line.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="bill">
            <thead>
              <tr>
                <th />
                <th>{currency}</th>
                <th>{c.rupees > 0 && place().currency}</th>
              </tr>
            </thead>
            <tbody>
              {sums.map((sum, i) => (
                <tr key={sum.name} className={i === 2 ? "is-sum" : undefined}>
                  <td>{sum.name}</td>
                  <td>{amount(sign * sum.cents)}</td>
                  <td>{c.rupees > 0 && amount(sign * sum.lkr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {c.taxes.service !== 0 &&
              `The total without VAT includes a service charge of ${c.rates.service}%, ${currency} ${amount(sign * c.taxes.service)}. `}
            {c.taxes.otherTax !== 0 &&
              `It includes other taxes of ${c.rates.otherTax}%, ${currency} ${amount(sign * c.taxes.otherTax)}. `}
            {c.rupees > 0 && `Exchange rate: 1 ${currency} is ${c.rupees} ${place().currency}. `}
          </p>
          {!isCredit && (
            <p>
              Paid: {currency} {amount(c.paidCents)}
              {c.methods.length > 0 &&
                `, by ${c.methods.map((m) => HOW[m].toLowerCase()).join(" and ")}`}
              .
              {c.totalCents > c.paidCents &&
                ` Still to pay: ${currency} ${amount(c.totalCents - c.paidCents)}.`}
            </p>
          )}
        </section>
      </main>
    </>
  );
}
