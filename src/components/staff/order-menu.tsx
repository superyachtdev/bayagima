"use client";

import { useState } from "react";
import { DishChooser } from "@/components/dish-chooser";
import { W } from "@/components/simple/words";
import { Left } from "@/components/stock/left";
import { hasChoices, type Choices } from "@/lib/dish";
import { rupees } from "@/lib/rupees";
import { Icon } from "./icon";
import { MenuPhoto } from "./menu-photo";

type Item = {
  id: number;
  name: string;
  about: string;
  kind: "food" | "drinks";
  category: string;
  photo: string;
  lkr: number;
  /** The price outside happy hour, while it is on. */
  was?: number;
  soldOut: boolean;
  left?: number;
  choices: Choices;
};
type Props = {
  groups: { name: string; items: Item[] }[];
  /** How many of each, by its number on the menu. */
  counts: Record<number, number>;
  onAdd: (id: number, one?: string[], extra?: string[]) => void;
};

/** The menu as tiles with photos. A tap adds one. */
export function OrderMenu({ groups, counts, onAdd }: Props) {
  const [choosing, setChoosing] = useState<Item | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const all = groups.flatMap((group) =>
    // What has no category goes under Food or Drinks.
    group.items.map((item) => ({ ...item, category: item.category || group.name })),
  );
  const categories = [...new Set(all.map((item) => item.category))];
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  // A search looks in the whole menu.
  const found = all.filter((item) => {
    if (words.length === 0) return !category || item.category === category;
    const text = `${item.name} ${item.about} ${item.category}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <section className="pos__menu" aria-label={W.menu}>
      <div className="pos__find">
        <label>
          <Icon name="search" />
          <input
            type="search"
            aria-label={W.searchMenu}
            placeholder={W.searchMenu}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={60}
            autoComplete="off"
          />
        </label>
        <div className="pos__cats">
          {["", ...categories].map((name) => (
            <button
              key={name}
              type="button"
              className="plain"
              aria-pressed={words.length === 0 && category === name}
              onClick={() => {
                setCategory(name);
                setSearch("");
              }}
            >
              {name || W.allMenu}
            </button>
          ))}
        </div>
      </div>
      <p role="status">{found.length === 0 && W.notOnMenu}</p>
      <ul className="pos__tiles">
        {found.map((item) => {
          const count = item.soldOut ? 0 : (counts[item.id] ?? 0);
          return (
            <li key={item.id}>
              <button
                type="button"
                className={count > 0 ? "dish-tile is-chosen" : "dish-tile"}
                aria-label={W.oneMore(item.name)}
                disabled={item.soldOut}
                onClick={() => (hasChoices(item.choices) ? setChoosing(item) : onAdd(item.id))}
              >
                <MenuPhoto item={item} />
                <b>{item.name}</b>
                {item.about && <small>{item.about}</small>}
                {!item.soldOut && <Left left={item.left} />}
                <span className="dish-tile__price">
                  {item.soldOut ? W.soldOut : rupees(item.lkr)}
                  {!item.soldOut && item.was && <s>{rupees(item.was)}</s>}
                </span>
                {count > 0 && <span className="dish-tile__count">{count}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {choosing && (
        <DishChooser
          key={choosing.id}
          name={choosing.name}
          choices={choosing.choices}
          words={{ add: W.addThis, cancel: W.cancel, extra: W.extras }}
          onAdd={(one, extra) => {
            onAdd(choosing.id, one, extra);
            setChoosing(null);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </section>
  );
}
