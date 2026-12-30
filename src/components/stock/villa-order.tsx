"use client";

import { useState } from "react";
import { addVillaOrder } from "@/app/staff/stock-actions";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { Left } from "./left";

type Item = { id: number; name: string; about: string; left?: number };
type Props = {
  /** New each time something was added, which sets the counts back to nothing. */
  entry: string;
  groups: { name: string; items: Item[] }[];
};

/** The menu with a count for each, and one button. */
export const VillaOrder = ({ entry, groups }: Props) => (
  <ResultForm action={addVillaOrder} className="stock-form">
    <input type="hidden" name="order" value={entry} />
    <Counts key={entry} groups={groups} />
  </ResultForm>
);

function Counts({ groups }: Pick<Props, "groups">) {
  const [counts, setCounts] = useState<Record<number, number>>({});
  const pieces = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const add = (id: number, by: number) =>
    setCounts((now) => ({ ...now, [id]: Math.min(Math.max((now[id] ?? 0) + by, 0), 50) }));
  return (
    <>
      {groups.map((group) => (
        <section key={group.name}>
          <h2>{group.name}</h2>
          <ul className="list">
            {group.items.map((item) => {
              const count = counts[item.id] ?? 0;
              return (
                <li key={item.id} className="dish">
                  <span>
                    <b>{item.name}</b>
                    {item.about && (
                      <>
                        <br />
                        <small>{item.about}</small>
                      </>
                    )}
                    <Left left={item.left} />
                  </span>
                  <span className="count">
                    <button
                      type="button"
                      className="plain"
                      aria-label={W.oneLess(item.name)}
                      disabled={count === 0}
                      onClick={() => add(item.id, -1)}
                    >
                      −
                    </button>
                    <output aria-label={W.howMany(item.name)}>{count}</output>
                    <button
                      type="button"
                      aria-label={W.oneMore(item.name)}
                      onClick={() => add(item.id, 1)}
                    >
                      +
                    </button>
                  </span>
                  <input type="hidden" name={`item-${item.id}`} value={count} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <label>
        {W.stockNote}
        <input name="note" maxLength={200} />
      </label>
      <div className="easy__turns easy__turns--stay">
        <button disabled={pieces === 0}>
          {pieces === 0 ? W.chooseSomething : W.addOrder(pieces)}
        </button>
      </div>
    </>
  );
}
