import { W } from "@/components/simple/words";
import { Left } from "@/components/stock/left";
import { rupees } from "@/lib/rupees";

type Item = { id: number; name: string; about: string; lkr: number; soldOut: boolean; left?: number };
type Props = {
  groups: { name: string; items: Item[] }[];
  /** How many of each, by its number on the menu. */
  counts: Record<number, number>;
  onAdd: (id: number, by: number) => void;
};

/** The menu as blocks. A tap on a block adds one, and the minus on it takes one away. */
export const MenuBlocks = ({ groups, counts, onAdd }: Props) =>
  groups.map((group) => (
    <section key={group.name}>
      <h2>{group.name}</h2>
      <ul className="blocks">
        {group.items.map((item) => {
          const count = item.soldOut ? 0 : (counts[item.id] ?? 0);
          return (
            <li key={item.id} className={count > 0 ? "block is-chosen" : "block"}>
              <button
                type="button"
                className="block__add"
                aria-label={W.oneMore(item.name)}
                disabled={item.soldOut}
                onClick={() => onAdd(item.id, 1)}
              >
                <b>{item.name}</b>
                {item.about && <small>{item.about}</small>}
                {!item.soldOut && <Left left={item.left} />}
                <span>{item.soldOut ? W.soldOut : rupees(item.lkr)}</span>
              </button>
              {count > 0 && (
                <>
                  <button
                    type="button"
                    className="block__less"
                    aria-label={W.oneLess(item.name)}
                    onClick={() => onAdd(item.id, -1)}
                  >
                    −
                  </button>
                  <output aria-label={W.howMany(item.name)}>{count}</output>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  ));
