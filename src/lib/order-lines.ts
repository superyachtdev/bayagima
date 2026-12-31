import "server-only";
import { z } from "zod";
import { pickOptions, priceWith, withOptions, type Wanted } from "./dish";
import type { MenuItem, NewLine } from "./orders";
import { fromRupees } from "./rupees";

const names = z.array(z.string().max(40)).max(30);
/** The lines of an order, as a phone or a screen of the staff sends them. */
export const WantedLines = z
  .array(
    z.object({
      item: z.number().int().positive(),
      count: z.number().int().min(1).max(50),
      note: z.string().trim().max(120).default(""),
      one: names.default([]),
      extra: names.default([]),
    }),
  )
  .min(1)
  .max(60);

export function readWanted(sent: FormDataEntryValue | null): Wanted[] | null {
  try {
    return WantedLines.parse(JSON.parse(String(sent)));
  } catch {
    return null;
  }
}

/**
 * Names and prices from the menu of this moment, never from the screen, which may be old. A
 * string says why it can't be ordered, because nothing may be left out in silence.
 */
export function fillLines(menu: MenuItem[], wanted: Wanted[], rate: number): NewLine[] | string {
  const lines = [];
  for (const want of wanted) {
    const item = menu.find((m) => m.id === want.item);
    if (!item) return "The menu has just changed. Please choose again.";
    if (item.soldOut) return `${item.name} has just sold out.`;
    const picked = pickOptions(item.choices, want);
    if (!picked) return `The choices for ${item.name} have just changed. Please choose again.`;
    const lkr = priceWith(item.lkr, picked);
    lines.push({
      item: item.id,
      name: withOptions(item.name, picked),
      kind: item.kind,
      lkr,
      cents: fromRupees(lkr, rate),
      count: want.count,
      note: want.note,
      options: picked.map((o) => o.name),
    });
  }
  return lines;
}
