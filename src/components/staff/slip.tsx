import type { Bill } from "@/lib/bills";
import type { Booking } from "@/lib/bookings";
import { formatTime } from "@/lib/dates";
import type { HotelSettings } from "@/lib/hotel-settings";
import { money } from "@/lib/rates";
import { inRupees, rupees } from "@/lib/rupees";
import { isVilla, titleOf } from "@/lib/tables";
import { taxesInside } from "@/lib/taxes";
import { HOW } from "./bills";
import { place } from "@/lib/place";

type Props = {
  booking: Booking;
  bills: Bill[];
  /** What the bill says for the price of the room. */
  room?: string;
  settings: HotelSettings;
};

/**
 * The bill on paper, for the guest to read. It is not on the screen: put it right inside `main`,
 * and `PrintButton` prints it in place of the page. It fits a narrow receipt and a normal sheet.
 */
export const Slip = ({ booking: b, bills, room, settings: s }: Props) => (
  <div className="guest-bill">
    {bills
      .filter((bill) => bill.totalCents !== 0 || bill.payments.length > 0)
      .map((bill) => {
        const lkr = inRupees(bill, s.rupees);
        const gone = new Set(
          bill.charges.flatMap((c) => (c.takesOffId ? [c.id, c.takesOffId] : [])),
        );
        const taxes = taxesInside(lkr?.total ?? bill.totalCents, s);
        const main = (cents: number) => (lkr ? rupees(cents) : money(cents, b.currency));
        const row = (key: string | number, what: string, cents: number, own?: number, at?: Date) => (
          <tr key={key}>
            <td>
              {what}
              {at && <small>{formatTime(at)}</small>}
            </td>
            <td>{lkr && own !== undefined ? rupees(own) : money(cents, b.currency)}</td>
          </tr>
        );
        return (
          <section key={bill.number}>
            <h1>{s.company}</h1>
            {s.address && <p>{s.address}</p>}
            {s.phone && <p>{s.phone}</p>}
            <p>
              <b>{bill.name}</b>
              {isVilla(b) && titleOf(b) !== b.name && (
                <>
                  <br />
                  The Villa
                </>
              )}
              <br />
              {formatTime(new Date())}
              , {b.reference}
              {bills.length > 1 && `, bill ${bill.number}`}
            </p>
            <table>
              <tbody>
                {bill.roomCents !== 0 && row("room", room ?? "Room", bill.roomCents, lkr?.room)}
                {bill.charges
                  .filter((c) => !gone.has(c.id))
                  .map((c) => row(c.id, c.what, c.cents, lkr?.of(c), c.at))}
              </tbody>
              <tfoot>
                {row("total", "Total", bill.totalCents, lkr?.total)}
                {lkr && row("usd", "In US dollars", bill.totalCents)}
                {bill.paidCents !== 0 && row("paid", "Paid", bill.paidCents, lkr?.paid)}
                {bill.owedCents !== 0 &&
                  row(
                    "owed",
                    bill.owedCents > 0 ? "Still to pay" : "We owe you",
                    Math.abs(bill.owedCents),
                    lkr ? Math.abs(lkr.owed) : undefined,
                  )}
              </tfoot>
            </table>
            {bill.owedCents === 0 && bill.payments.length > 0 && (
              <p>
                <b>Paid in full</b>, by{" "}
                {[...new Set(bill.payments.map((p) => HOW[p.method].toLowerCase()))].join(" and ")},{" "}
                {formatTime(bill.payments.at(-1)!.at)}
              </p>
            )}
            {s.confirmed && (
              <p>
                Prices include {main(taxes.service)} service charge and {main(taxes.vat)} VAT.
              </p>
            )}
            {lkr && (
              <p>
                1 {b.currency.toUpperCase()} is {lkr.rate} {place().currency}.
              </p>
            )}
            <p>Thank you. This is not a tax invoice.</p>
          </section>
        );
      })}
  </div>
);
