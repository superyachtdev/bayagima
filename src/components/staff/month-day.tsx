import { formatDay } from "@/lib/dates";

/** A day without a year, such as a birthday. The form gets `name-day` and `name-month`. */
export function MonthDay({ name, label, value }: { name: string; label: string; value: string }) {
  const [month = "", day = ""] = value.split("-");
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <fieldset className="month-day">
      <legend>{label}</legend>
      <select name={`${name}-day`} aria-label={`${label}, day`} defaultValue={day}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, i) => (
          <option key={i} value={two(i + 1)}>
            {i + 1}
          </option>
        ))}
      </select>
      <select name={`${name}-month`} aria-label={`${label}, month`} defaultValue={month}>
        <option value="">Month</option>
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={two(i + 1)}>
            {formatDay(`2028-${two(i + 1)}-01`, { month: "long" })}
          </option>
        ))}
      </select>
    </fieldset>
  );
}
