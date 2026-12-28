import { addDays, type Block, type Day } from "./dates";

function readDay(value: string | undefined): Day | null {
  const m = value?.match(/^(\d{4})(\d{2})(\d{2})(T|$)/);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  return Number.isNaN(Date.parse(day)) ? null : day;
}

/** `reserved` is true for a guest's booking, and false for nights that are only closed. */
export type CalendarEntry = Block & { reserved: boolean };

/**
 * Reads the taken nights out of an iCalendar file. Airbnb sends one event per
 * reservation or blocked period, and the end date is the day of departure.
 *
 * Throws when anything looks wrong. A half-read calendar would show taken
 * nights as free, so the caller should keep the last good copy instead.
 */
export function parseCalendar(text: string): CalendarEntry[] {
  // Long lines are folded: a line break followed by a space continues the line.
  const lines = text.replace(/\r?\n[ \t]/g, "").trim().split(/\r?\n/);
  if (lines[0] !== "BEGIN:VCALENDAR" || lines.at(-1) !== "END:VCALENDAR") {
    throw new Error("Not a complete calendar file");
  }

  const blocks: CalendarEntry[] = [];
  let event: Map<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      event = new Map();
    } else if (line === "END:VEVENT" && event) {
      if (event.get("STATUS") !== "CANCELLED") {
        const start = readDay(event.get("DTSTART"));
        if (!start) throw new Error("Calendar event without a readable start date");
        const end = event.has("DTEND") ? readDay(event.get("DTEND")) : addDays(start, 1);
        if (!end) throw new Error("Calendar event without a readable end date");
        blocks.push({
          start,
          end: end > start ? end : addDays(start, 1),
          reserved: /^Reserved/i.test(event.get("SUMMARY") ?? ""),
        });
      }
      event = null;
    } else if (event) {
      const m = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/);
      if (m) event.set(m[1], m[2]);
    }
  }
  return blocks;
}

const compact = (day: Day) => day.replaceAll("-", "");

/**
 * Writes taken nights as an iCalendar file for Airbnb, which only accepts whole days.
 * A calendar must hold at least one event, so it opens with one long past.
 */
export function writeCalendar(blocks: Block[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const event = ({ start, end }: Block, summary: string) => [
    "BEGIN:VEVENT",
    `UID:${start}-${end}@bayagima.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(start)}`,
    `DTEND;VALUE=DATE:${compact(end)}`,
    `SUMMARY:${summary}`,
    "END:VEVENT",
  ];
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Bayagima//Villa//EN",
    "CALSCALE:GREGORIAN",
    ...event({ start: "2026-01-01", end: "2026-01-02" }, "Calendar start"),
    ...blocks.flatMap((block) => event(block, "Not available")),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
