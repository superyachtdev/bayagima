"use client";

import { useState } from "react";
import { Left } from "@/components/stock/left";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";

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
      {groups.map((group) => (
        <div key={group.name}>
          <h2>{group.name}</h2>
          <ul className="list">
            {group.items.map((item) => {
              const count = counts[item.id] ?? 0;
              return (
                <li key={item.id} className="dish">
                  <span>
                    {item.name}, {rupees(item.lkr)}
                    <Left left={item.left} />
                    {item.about && (
                      <>
                        <br />
                        <small>{item.about}</small>
                      </>
                    )}
                  </span>
                  {item.soldOut ? (
                    <span>Sold out</span>
                  ) : (
                    <span className="count">
                      <button
                        type="button"
                        className="plain"
                        aria-label={`One ${item.name} less`}
                        disabled={count === 0}
                        onClick={() => add(item.id, -1)}
                      >
                        −
                      </button>
                      <output aria-label={`${item.name}, how many`}>{count}</output>
                      <button
                        type="button"
                        className="plain"
                        aria-label={`One ${item.name} more`}
                        onClick={() => add(item.id, 1)}
                      >
                        +
                      </button>
                      <input type="hidden" name={`item-${item.id}`} value={count} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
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
