import Link from "next/link";
import { Icon } from "./icon";
import { monthAt, type Day } from "@/lib/dates";

/** The buttons at the top of a page about one month, such as 2027-01. */
export function MonthSteps({ page, month, today }: { page: string; month: string; today: Day }) {
  const beside = (offset: number) => monthAt(`${month}-01`, offset).days[0].slice(0, 7);
  return (
    <span className="seg">
      <Link href={`${page}?month=${beside(-1)}`} aria-label="Month before">
        <Icon name="back" />
      </Link>
      <Link href={page}>This month</Link>
      {month < today.slice(0, 7) && (
        <Link href={`${page}?month=${beside(1)}`} aria-label="Month after">
          <Icon name="next" />
        </Link>
      )}
    </span>
  );
}
