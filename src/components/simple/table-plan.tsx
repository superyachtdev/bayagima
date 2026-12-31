import Link from "next/link";
import { billName, PLAN, type PlanTable } from "@/lib/table-plan";
import { W } from "./words";

type Props = {
  tables: PlanTable[];
  /** What tables with a bill owe, the name as on the bill. */
  open: { id: string; name: string; owed: string }[];
  /** For taking an order. Without it a tap opens the bill, or a new order. */
  onPick?: (name: string) => void;
};

/** The restaurant from above. Tables with an open bill are filled in. */
export function TablePlan({ tables, open, onPick }: Props) {
  // Only the part with tables in it, so that they are as big as they can be.
  const [left, top] = [Math.min(...tables.map((t) => t.x)), Math.min(...tables.map((t) => t.y))];
  const across = Math.min(Math.max(...tables.map((t) => t.x)) - left + 1, PLAN.across);
  return (
    <div className="plan" style={{ gridTemplateColumns: `repeat(${Math.max(across, 3)}, minmax(0, 1fr))` }}>
      {tables
        .toSorted((a, b) => a.y - b.y || a.x - b.x)
        .map((t) => {
          const bill = open.findLast((o) => o.name.toLowerCase() === billName(t.name).toLowerCase());
          const place = { gridColumn: t.x - left + 1, gridRow: t.y - top + 1 };
          const inside = (
            <>
              <b>{t.name}</b>
              <small>{bill ? bill.owed : W.seats(t.seats)}</small>
            </>
          );
          const look = bill ? "plan__table is-open" : "plan__table";
          return onPick ? (
            <button key={t.name} type="button" style={place} className={look} onClick={() => onPick(t.name)}>
              {inside}
            </button>
          ) : (
            <Link
              key={t.name}
              href={
                bill
                  ? `/staff/simple/tables/${bill.id}`
                  : `/staff/simple/order?table=${encodeURIComponent(t.name)}`
              }
              prefetch={false}
              style={place}
              className={look}
            >
              {inside}
            </Link>
          );
        })}
    </div>
  );
}
