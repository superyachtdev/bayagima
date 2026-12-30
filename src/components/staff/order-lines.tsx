"use client";

import { useState } from "react";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";
import { MenuBlocks } from "./menu-blocks";

type Item = { id: number; name: string; about: string; lkr: number; soldOut: boolean; left?: number };
type Props = { groups: { name: string; items: Item[] }[]; rate: number };

/** The menu with a count for each item, and the button that sends the order. */
export function OrderLines({ groups, rate }: Props) {
  const [counts, setCounts] = useState<Record<number, number>>({});
  const items = groups.flatMap((group) => group.items);
  const total = items.reduce((sum, item) => sum + item.lkr * (counts[item.id] ?? 0), 0);
  const pieces = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const add = (id: number, step: number) =>
    setCounts((now) => ({ ...now, [id]: Math.min(Math.max((now[id] ?? 0) + step, 0), 50) }));

  return (
    <>
      <MenuBlocks groups={groups} counts={counts} onAdd={add} />
      {items.map((item) => (
        <input key={item.id} type="hidden" name={`item-${item.id}`} value={counts[item.id] ?? 0} />
      ))}
      <label>
        Anything the kitchen or the bar should know
        <textarea name="note" rows={2} maxLength={300} placeholder="No ice" />
      </label>
      <div className="send">
        <button disabled={pieces === 0}>
          {pieces === 0
            ? "Choose something"
            : `Send ${pieces}, ${rupees(total)} (${money(fromRupees(total, rate), "usd")})`}
        </button>
      </div>
    </>
  );
}
