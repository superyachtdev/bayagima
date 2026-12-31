"use client";

import { useActionState, useState } from "react";
import { DishChooser } from "./dish-chooser";
import { useCart } from "./use-cart";
import { orderFromTable } from "@/app/menu/actions";
import { hasChoices, listText, type Choices } from "@/lib/dish";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";

type Item = {
  id: number;
  name: string;
  about: string;
  photo: string;
  lkr: number;
  was?: number;
  soldOut: boolean;
  choices: Choices;
};
type Props = {
  groups: { name: string; items: Item[] }[];
  /** Rupees for one dollar, or 0. */
  rate: number;
  /** The table they can order for. Without it the menu is only to read. */
  table?: string;
};

export function GuestMenu({ groups, rate, table }: Props) {
  const cart = useCart(groups.flatMap((group) => group.items));
  const [choosing, setChoosing] = useState<Item | null>(null);
  // The order has its number before it is sent, so sending it twice makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [answer, send, isSending] = useActionState(
    async (before: Awaited<ReturnType<typeof orderFromTable>>, form: FormData) => {
      try {
        const said = await orderFromTable(before, form);
        if (said?.ok) {
          cart.clear();
          setId(crypto.randomUUID());
        }
        return said;
      } catch {
        return { ok: false, message: "You seem to be offline. Please try again, or ask one of us." };
      }
    },
    null,
  );
  const price = (lkr: number) => (
    <>
      {rupees(lkr)}
      {rate > 0 && <small>{money(fromRupees(lkr, rate), "usd")}</small>}
    </>
  );

  return (
    <>
      {groups.length > 1 && (
        <nav aria-label="Menu">
          {groups.map((group, n) => (
            <a key={group.name} href={`#part-${n}`}>
              {group.name}
            </a>
          ))}
        </nav>
      )}
      {answer?.ok && cart.pieces === 0 && (
        <p className="dine__thanks" role="status">
          {answer.message}
        </p>
      )}
      {groups.map((group, n) => (
        <section key={group.name} id={`part-${n}`}>
          <h2>{group.name}</h2>
          <ul>
            {group.items.map((item) => (
              <li key={item.id} className={item.soldOut ? "is-out" : undefined}>
                {item.photo && (
                  // Small already, and next/image is set up for the photos of the website.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.photo} alt="" loading="lazy" decoding="async" />
                )}
                <div>
                  <h3>{item.name}</h3>
                  {item.about && <p>{item.about}</p>}
                  {[...item.choices.one, item.choices.extra]
                    .filter((list) => list.length > 0)
                    .map((list) => (
                      <p key={list[0].name} className="dine__choices">
                        {listText(list)}
                      </p>
                    ))}
                  <p className="dine__price">
                    {item.soldOut ? "Not today" : price(item.lkr)}
                    {!item.soldOut && item.was && <s>{rupees(item.was)}</s>}
                  </p>
                </div>
                {table && !item.soldOut && (
                  <button
                    type="button"
                    className="dine__add"
                    aria-label={`Add ${item.name}`}
                    onClick={() => (hasChoices(item.choices) ? setChoosing(item) : cart.add(item.id))}
                  >
                    {cart.counts[item.id] ?? "+"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {table && cart.pieces > 0 && (
        <form action={send} id="order" className="dine__order">
          <h2>Your order</h2>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="table" value={table} />
          <input type="hidden" name="lines" value={cart.sent} />
          <ul>
            {cart.lines.map((line) => (
              <li key={line.key}>
                <span>
                  {line.name}
                  <small>{rupees(line.lkr * line.count)}</small>
                </span>
                <button type="button" aria-label={`One ${line.name} less`} onClick={() => cart.change(line.key, -1)}>
                  −
                </button>
                <output>{line.count}</output>
                <button type="button" aria-label={`Another ${line.name}`} onClick={() => cart.change(line.key, 1)}>
                  +
                </button>
              </li>
            ))}
          </ul>
          <label>
            Anything we should know
            <input name="note" maxLength={300} autoComplete="off" />
          </label>
          <p className="dine__total">
            Total <b>{price(cart.total)}</b>
          </p>
          {answer && !answer.ok && <p role="alert">{answer.message}</p>}
          <button className="go" disabled={isSending}>
            {isSending ? "Sending" : "Order"}
          </button>
          <p>Nothing to pay now. It goes on the bill of your table.</p>
        </form>
      )}
      {table && cart.pieces > 0 && (
        <a href="#order" className="dine__bar">
          Your order ({cart.pieces}) <b>{rupees(cart.total)}</b>
        </a>
      )}
      {choosing && (
        <DishChooser
          key={choosing.id}
          name={choosing.name}
          choices={choosing.choices}
          words={{ add: "Add", cancel: "Cancel", extra: "Would you like" }}
          onAdd={(one, extra) => {
            cart.add(choosing.id, one, extra);
            setChoosing(null);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </>
  );
}
