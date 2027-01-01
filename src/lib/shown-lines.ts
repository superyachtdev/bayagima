import type { Charge } from "./bills";

/**
 * The lines that a guest sees on a bill: nothing that was taken off, and one line for all equal
 * shares that went to other bills.
 */
export function shownLines(charges: Charge[]): Charge[] {
  const gone = new Set(charges.flatMap((c) => (c.takesOffId ? [c.id, c.takesOffId] : [])));
  const shown: Charge[] = [];
  for (const line of charges) {
    if (gone.has(line.id)) continue;
    const at =
      line.kind === "share" ? shown.findIndex((s) => s.kind === "share" && s.what === line.what) : -1;
    if (at < 0) {
      shown.push(line);
      continue;
    }
    const same = shown[at];
    const lkr = same.lkr === null || line.lkr === null ? null : same.lkr + line.lkr;
    shown[at] = { ...same, cents: same.cents + line.cents, lkr };
  }
  return shown.filter((line) => line.kind !== "share" || line.cents !== 0);
}
