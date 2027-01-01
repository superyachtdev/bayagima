import { timeInSriLanka, todayInSriLanka, type Day } from "@/lib/dates";

type Names = {
  /** From January. */
  months: string[];
  /** From Sunday. */
  weekdays: string[];
};

/** Dates with our own names of months and days, because not every browser knows them in every language. */
export function localDates({ months, weekdays }: Names) {
  const nameOf = (day: Day) => months[Number(day.slice(5, 7)) - 1];
  const dayAndMonth = (day: Day) => `${nameOf(day)} ${Number(day.slice(8))}`;
  const shortDay = (day: Day) => `${day.slice(0, 4)} ${dayAndMonth(day)}`;
  return {
    longDay: (day: Day) => `${dayAndMonth(day)}, ${weekdays[new Date(day).getUTCDay()]}`,
    dayAndMonth,
    shortDay,
    month: (day: Day) => `${day.slice(0, 4)} ${nameOf(day)}`,
    moment: (at: Date) => `${shortDay(todayInSriLanka(at))}, ${timeInSriLanka(at)}`,
  };
}

/** What is kept in English with an order: "Table 5", "Pool, Bed 4", "The Villa" or "Outside guest". */
export const localSpots =
  (words: { table: string; pool: string; villa: string; outside: string }) => (kept: string) =>
    kept
      .replace(/^The Villa\b/, words.villa)
      .replace(/^Villa(?=: )/, words.villa)
      .replace(/^Outside guest$/, words.outside)
      .replace(/^Table (?=\S)/, `${words.table} `)
      .replace(/(^|: )Pool(?=$|, )/, `$1${words.pool}`);
