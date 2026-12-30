/** Calendar days as "2027-01-31" text. Time zones never enter into it, and text order is date order. */
export type Day = string;

const DAY_MS = 86_400_000;

export function toDay(year: number, monthIndex: number, dayOfMonth: number): Day {
  return new Date(Date.UTC(year, monthIndex, dayOfMonth)).toISOString().slice(0, 10);
}

export function addDays(day: Day, count: number): Day {
  return new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);
}

export function nightsBetween(from: Day, to: Day): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function formatDay(day: Day, options: Intl.DateTimeFormatOptions): string {
  return new Date(day).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}

/** The day a guest goes. Only staff can add a guest who leaves on the day they arrive. */
export const leavesOn = (b: { startsOn: Day; endsOn: Day; sameDay?: boolean }): Day =>
  b.sameDay ? b.startsOn : b.endsOn;

/** Today at the villa, wherever the server or the guest is. */
export function todayInSriLanka(now = new Date()): Day {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(now);
}

/** A moment in Sri Lanka, such as "30 Dec 2026, 16:34". */
export const formatTime = (at: Date): string =>
  at.toLocaleString("en-GB", { timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short" });

/** The time of day in Sri Lanka, such as "16:34". */
export const timeInSriLanka = (at: Date): string =>
  at.toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" });

/** The other way round: a day and a time in Sri Lanka as a moment. */
export const momentInSriLanka = (day: Day, time: string): Date => new Date(`${day}T${time}:00+05:30`);

/** The Monday of the week that a day is in. */
export const mondayOf = (day: Day): Day => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

/** The month `offset` months after the one `from` falls in. */
export function monthAt(from: Day, offset: number) {
  const year = Number(from.slice(0, 4));
  const month = Number(from.slice(5, 7)) - 1 + offset;
  const first = toDay(year, month, 1);
  const length = nightsBetween(first, toDay(year, month + 1, 1));
  return {
    name: formatDay(first, { month: "long", year: "numeric" }),
    // Weeks start on Monday.
    blanks: (new Date(first).getUTCDay() + 6) % 7,
    days: Array.from({ length }, (_, i) => addDays(first, i)),
  };
}

/** Nights from `start` up to, but not including, `end`. */
export type Block = { start: Day; end: Day };

export function nightTaken(blocks: Block[], night: Day): boolean {
  return blocks.some((b) => b.start <= night && night < b.end);
}

export function stayIsFree(blocks: Block[], arrive: Day, leave: Day): boolean {
  return !blocks.some((b) => b.start < leave && arrive < b.end);
}
