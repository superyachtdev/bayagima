import { KINDS, HOW } from "./bills";
import { Tile } from "./tile";
import { incomeOf, type Report } from "@/lib/day-close";
import type { HotelSettings } from "@/lib/hotel-settings";
import { money } from "@/lib/rates";

const LABELS = { ...KINDS, discount: "Discounts", share: "" };

/** Rooms, income and payments of some days, as tables. */
export function ReportTables({
  report: r,
  currency,
  settings,
}: {
  report: Report;
  currency: string;
  settings: HotelSettings;
}) {
  const say = (cents: number) => money(Math.round(cents), currency);
  const { sold, available } = r.nights;
  const income = incomeOf(r);
  const payments = Object.entries(r.payments) as [keyof typeof HOW, { in: number; back: number }][];

  return (
    <>
      <dl className="tiles">
        <Tile
          name="Rooms sold"
          value={available ? `${Math.round((sold / available) * 100)}%` : "0%"}
        >
          {sold} of {available} nights
        </Tile>
        <Tile name="Average room price" value={sold ? say(r.roomCents / sold) : "None sold"}>
          for each night sold
        </Tile>
        <Tile name="Income" value={say(income)}>
          with taxes and service
        </Tile>
      </dl>
      <div className="halves">
        <section className="card">
          <table className="bill">
            <thead>
              <tr>
                <th>Income</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <Row name="Rooms" value={say(r.roomCents)} />
              {Object.entries(r.extras).map(([kind, cents]) => (
                <Row key={kind} name={LABELS[kind as keyof typeof LABELS]} value={say(cents)} />
              ))}
              <Row name="Total" value={say(income)} sum />
              <Row name="Of which VAT" value={say(r.taxes.vat)} />
              {r.taxes.otherTax !== 0 && (
                <Row name="Of which other taxes" value={say(r.taxes.otherTax)} />
              )}
              <Row name="Of which service charge" value={say(r.taxes.service)} />
            </tbody>
          </table>
        </section>
        <section className="card">
          <table className="bill">
            <thead>
              <tr>
                <th>Payments</th>
                <th>In</th>
                <th>Back</th>
              </tr>
            </thead>
            <tbody>
              {payments.map(([method, sums]) => (
                <tr key={method}>
                  <td>{HOW[method]}</td>
                  <td>{say(sums.in)}</td>
                  <td>{say(sums.back)}</td>
                </tr>
              ))}
              <tr className="is-sum">
                <td>Total</td>
                <td>{say(payments.reduce((sum, [, p]) => sum + p.in, 0))}</td>
                <td>{say(payments.reduce((sum, [, p]) => sum + p.back, 0))}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
      {!settings.confirmed && (
        <p>
          <small>The tax percentages are placeholders until the accountant confirms them.</small>
        </p>
      )}
    </>
  );
}

function Row({ name, value, sum }: { name: string; value: string; sum?: boolean }) {
  return (
    <tr className={sum ? "is-sum" : undefined}>
      <td>{name}</td>
      <td>{value}</td>
    </tr>
  );
}
