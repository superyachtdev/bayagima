import { formatDay, type Day } from "@/lib/dates";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";
import type { Person } from "@/lib/team";
import { isFirst, place } from "@/lib/place";

type Props = {
  team: Person[];
  /** What each person costs in the whole month, and until today, in rupee cents. */
  month: Map<number, number>;
  soFar: Map<number, number>;
  /** Only while the month is still going on. */
  today: Day | null;
  /** Income of the hotel in this month so far, in the currency of the books. */
  income: number;
  currency: string;
  rate: number;
};

const sum = (cost: Map<number, number>) => [...cost.values()].reduce((all, lkr) => all + lkr, 0);

/** The salaries of a month, next to what the hotel took in. */
export function SalaryCard({ team, month, soFar, today, income, currency, rate }: Props) {
  const paid = sum(soFar);
  return (
    <section className="card">
      <table className="bill">
        <thead>
          <tr>
            <th>Salaries</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {team
            .filter((p) => month.has(p.id))
            .map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name} ({p.position})
                </td>
                <td>{rupees(month.get(p.id)!)}</td>
              </tr>
            ))}
          <tr className="is-sum">
            <td>Total for the month</td>
            <td>{rupees(sum(month))}</td>
          </tr>
          {today && (
            <tr>
              <td>Of which until {formatDay(today, { day: "numeric", month: "short" })}</td>
              <td>{rupees(paid)}</td>
            </tr>
          )}
          {rate > 0 && (
            <tr className="is-sum">
              <td>Hotel income less salaries{today && " so far"}</td>
              <td>{money(income - (paid > 0 ? fromRupees(paid, rate) : 0), currency)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {rate > 0 && (
        <p>
          <small>In dollars at today’s rate, {place().currency} {rate} for one dollar.{isFirst() && " The villa’s income is not in here."}</small>
        </p>
      )}
    </section>
  );
}
