"use client";

import { useState } from "react";
import { pickOptions, priceWith, withOptions, type Choices, type Wanted } from "@/lib/dish";

type Item = { id: number; name: string; lkr: number; choices: Choices };
/** `note` is undefined until someone taps on “Add a note”. */
type Row = Omit<Wanted, "note"> & { key: string; note?: string };

/** What is in the order so far. The same dish with other choices is a line of its own. */
export function useCart(items: Item[]) {
  const [rows, setRows] = useState<Row[]>([]);
  const lines = rows.flatMap((row) => {
    const item = items.find((i) => i.id === row.item);
    const picked = item && pickOptions(item.choices, row);
    if (!picked) return [];
    return [{ ...row, name: withOptions(item.name, picked), lkr: priceWith(item.lkr, picked) }];
  });
  const counts: Record<number, number> = {};
  for (const { item, count } of lines) counts[item] = (counts[item] ?? 0) + count;
  return {
    lines,
    counts,
    pieces: lines.reduce((sum, l) => sum + l.count, 0),
    total: lines.reduce((sum, l) => sum + l.count * l.lkr, 0),
    /** For the form, see `WantedLines`. */
    sent: JSON.stringify(
      lines.map(({ item, count, note, one, extra }) => ({ item, count, note: note ?? "", one, extra })),
    ),
    add: (item: number, one: string[] = [], extra: string[] = []) => {
      const key = JSON.stringify([item, one, extra.toSorted()]);
      setRows((now) =>
        now.some((r) => r.key === key)
          ? now.map((r) => (r.key === key ? { ...r, count: Math.min(r.count + 1, 50) } : r))
          : [...now, { key, item, count: 1, one, extra }],
      );
    },
    change: (key: string, by: number) =>
      setRows((now) =>
        now.flatMap((r) => {
          if (r.key !== key) return [r];
          const count = Math.min(r.count + by, 50);
          return count > 0 ? [{ ...r, count }] : [];
        }),
      ),
    setNote: (key: string, note: string) =>
      setRows((now) => now.map((r) => (r.key === key ? { ...r, note } : r))),
    clear: () => setRows([]),
  };
}
