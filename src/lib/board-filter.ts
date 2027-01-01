import { z } from "zod";

/** What the calendar shows. It sits in the address, so it stays when someone goes to other dates. */
const Filter = z.object({
  /** The id of a room type. */
  type: z.string().max(60).catch(""),
  is: z.enum(["confirmed", "in", "out", "held", "on-hold", "closed", "owes"]).or(z.literal("")).catch(""),
  /** How clean the room is today. */
  clean: z.enum(["dirty", "clean", "checked"]).or(z.literal("")).catch(""),
});
export type BoardFilter = z.infer<typeof Filter>;
export const NO_FILTER: BoardFilter = { type: "", is: "", clean: "" };

export const readFilter = (query: Record<string, unknown>): BoardFilter => Filter.parse(query);

/** The address of the calendar from that day on. `open` shows the card of one booking. */
export function boardAddress(from: string, days: number, filter = NO_FILTER, open = ""): string {
  const parts = new URLSearchParams({ from, days: String(days) });
  for (const [name, value] of Object.entries({ ...filter, open })) if (value) parts.set(name, value);
  return `/staff/calendar?${parts}`;
}

/** Whether a booking is one that the filter asks for. */
export const fits = (stay: { look: string; owedCents: number }, { is }: BoardFilter): boolean =>
  !is ||
  (is === "owes"
    ? (stay.look === "confirmed" || stay.look === "in" || stay.look === "out") && stay.owedCents > 0
    : stay.look === is);
