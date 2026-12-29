import { addDays, formatDay, type Day } from "./dates";

type Stay = { startsOn: Day; cancelDays: number | null };

/** The last day, in Sri Lanka, on which the guest can cancel online. */
export const lastDayToCancel = (b: Stay): Day | null =>
  b.cancelDays === null ? null : addDays(b.startsOn, -b.cancelDays);

export const longDay = (day: Day) =>
  formatDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Says it with the date, for someone who books on `today`. */
export function cancelUntil(b: Stay, today: Day): string | null {
  const last = lastDayToCancel(b);
  if (!last) return null;
  return today <= last
    ? `You can cancel on your booking page until ${longDay(last)}.`
    : `Check-in is less than ${b.cancelDays} days away, so you can’t cancel this stay online.`;
}
