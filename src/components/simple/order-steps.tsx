"use client";

import { useState } from "react";
import { sendOrder } from "@/app/staff/order-actions";
import { Icon } from "@/components/staff/icon";
import { ResultForm } from "@/components/staff/result-form";
import { Left } from "@/components/stock/left";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";
import { W } from "./words";

type Item = {
  id: number;
  name: string;
  about: string;
  lkr: number;
  soldOut: boolean;
  /** How many the stock is enough for, if it has a recipe. */
  left?: number;
};
type Stay = { id: string; room: string; name: string; allergies: string | null };
/** A table with an open bill. */
type Tab = { id: string; name: string; owed: string };
/** Who pays: a room, or a table with or without a bill. */
type Payer = { stay: Stay } | { table: string; tab?: string };
type Props = {
  stays: Stay[];
  tables: Tab[];
  groups: { name: string; items: Item[] }[];
  /** Rupees for one dollar. */
  rate: number;
  /** Start with the table number. */
  outside: boolean;
  /** Start with the menu, for the table with this bill. */
  tab?: string;
  /** Start with where it goes, for the guest with this booking. */
  room?: string;
};
type Step = "room" | "table" | "place" | "items" | "check";
type Place = "room" | "pool" | "other";

/** An order in four screens: who pays, where it goes, what they want, and reading it back. */
export function OrderSteps({ stays, tables, groups, rate, outside, tab, room }: Props) {
  const more = tables.find((t) => t.id === tab);
  const guest = stays.find((s) => s.id === room);
  const [step, setStep] = useState<Step>(
    more ? "items" : guest ? "place" : outside ? "table" : "room",
  );
  const [payer, setPayer] = useState<Payer | null>(
    more ? { table: more.name, tab: more.id } : guest ? { stay: guest } : null,
  );
  const [table, setTable] = useState("");
  // The order has its number before it is sent, so sending it twice makes one order.
  const [order, setOrder] = useState(() => crypto.randomUUID());
  const [place, setPlace] = useState<Place | null>(null);
  const [spot, setSpot] = useState("");
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");

  const items = groups.flatMap((group) => group.items);
  const chosen = items.filter((item) => counts[item.id] > 0);
  const pieces = chosen.reduce((sum, item) => sum + counts[item.id], 0);
  const total = chosen.reduce((sum, item) => sum + item.lkr * counts[item.id], 0);
  const add = (id: number, by: number) =>
    setCounts((now) => ({ ...now, [id]: Math.min(Math.max((now[id] ?? 0) + by, 0), 50) }));
  const go = (to: Step) => {
    setStep(to);
    window.scrollTo(0, 0);
  };
  const stay = payer && "stay" in payer ? payer.stay : null;
  const pick = (who: Payer) => {
    setPayer(who);
    // Another payer makes it another order.
    setOrder(crypto.randomUUID());
    go("stay" in who ? "place" : "items");
  };
  const where =
    place === "pool"
      ? ["Pool", spot.trim()].filter(Boolean).join(", ")
      : place === "other"
        ? spot.trim()
        : "";
  const back = (to: Step) => (
    <button type="button" className="plain" onClick={() => go(to)}>
      {W.back}
    </button>
  );
  const allergies = stay?.allergies && <p className="bad">{W.allergies(stay.allergies)}</p>;

  if (step === "table") {
    const name = `Table ${table.trim().replace(/^table\s*/i, "")}`;
    const open = tables.filter((t) => t.name.toLowerCase() === name.toLowerCase());
    return (
      <>
        <h2>{W.whichTable}</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (open.length === 0) pick({ table: name });
          }}
        >
          <label>
            {W.tableNumber}
            <input
              value={table}
              onChange={(event) => setTable(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
              maxLength={20}
              required
              autoFocus
            />
          </label>
          {open.length > 0 && <p className="warn">{W.hasBill}</p>}
          <div className="easy__turns">
            {open.map((t) => (
              <button key={t.id} type="button" onClick={() => pick({ table: t.name, tab: t.id })}>
                {W.sameGuests}, {t.owed}
              </button>
            ))}
            {open.length > 0 ? (
              <button type="button" className="plain" onClick={() => pick({ table: name })}>
                {W.newGuests}
              </button>
            ) : (
              <button>{W.next}</button>
            )}
            {back("room")}
          </div>
        </form>
      </>
    );
  }

  if (step === "room" || !payer) {
    return (
      <>
        <button type="button" className="big big--go" onClick={() => go("table")}>
          <Icon name="orders" />
          <span>
            <b>{W.outsideGuest}</b>
            <small>{W.outsideHelp}</small>
          </span>
        </button>
        <h2>{W.whichRoom}</h2>
        {stays.length === 0 && <p>{W.nobodyHere}</p>}
        <div className="bigs">
          {stays.map((s) => (
            <button key={s.id} type="button" className="big" onClick={() => pick({ stay: s })}>
              <span>
                <b>{s.room}</b>
                <small>{s.name}</small>
              </span>
            </button>
          ))}
        </div>
      </>
    );
  }

  if (step === "place") {
    return (
      <>
        <h2>{W.whereTo}</h2>
        <div className="picks">
          {(
            [
              ["room", W.toRoom],
              ["pool", W.toPool],
              ["other", W.toOther],
            ] as const
          ).map(([value, name]) => (
            <label key={value} className="pick">
              <input
                type="radio"
                name="where"
                checked={place === value}
                onChange={() => setPlace(value)}
              />
              {name}
            </label>
          ))}
        </div>
        {(place === "pool" || place === "other") && (
          <label>
            {place === "pool" ? W.whichBed : W.whereElse}
            <input
              value={spot}
              onChange={(event) => setSpot(event.target.value)}
              maxLength={70}
              placeholder={place === "pool" ? W.bedExample : undefined}
            />
          </label>
        )}
        <div className="easy__turns">
          <button
            type="button"
            disabled={!place || (place === "other" && !spot.trim())}
            onClick={() => go("items")}
          >
            {W.next}
          </button>
          {back("room")}
        </div>
      </>
    );
  }

  if (step === "items") {
    return (
      <>
        <h2>{W.whatWant}</h2>
        {allergies}
        {groups.map((group) => (
          <section key={group.name}>
            <h3>{group.name}</h3>
            <ul className="list">
              {group.items.map((item) => {
                const count = counts[item.id] ?? 0;
                return (
                  <li key={item.id} className="dish">
                    <span>
                      <b>{item.name}</b>
                      <br />
                      <small>
                        {rupees(item.lkr)}
                        {item.about && `, ${item.about}`}
                      </small>
                      <Left left={item.left} />
                    </span>
                    {item.soldOut ? (
                      <span>{W.soldOut}</span>
                    ) : (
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
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <div className="easy__turns easy__turns--stay">
          <button type="button" disabled={pieces === 0} onClick={() => go("check")}>
            {pieces === 0 ? W.chooseSomething : W.checkOrder(pieces)}
          </button>
          {back(stay ? "place" : "table")}
        </div>
      </>
    );
  }

  return (
    <ResultForm action={sendOrder}>
      <input type="hidden" name="order" value={order} />
      {"stay" in payer ? (
        <>
          <input type="hidden" name="id" value={payer.stay.id} />
          <input type="hidden" name="place" value={where} />
        </>
      ) : payer.tab ? (
        <input type="hidden" name="tab" value={payer.tab} />
      ) : (
        <input type="hidden" name="table" value={payer.table} />
      )}
      <input type="hidden" name="simple" value="on" />
      <h2>{W.readBack}</h2>
      {allergies}
      <ul className="list easy__order">
        {chosen.map((item) => (
          <li key={item.id}>
            <span>
              <b>{counts[item.id]}</b> {item.name}
            </span>
            <span>{rupees(item.lkr * counts[item.id])}</span>
            <input type="hidden" name={`item-${item.id}`} value={counts[item.id]} />
          </li>
        ))}
        <li>
          <b>{W.total}</b>
          <b>
            {rupees(total)} <small>({money(fromRupees(total, rate), "usd")})</small>
          </b>
        </li>
      </ul>
      <p>
        {"stay" in payer ? (
          <>
            {W.bringTo} <b>{where || payer.stay.room}</b>. {W.paysRoom}{" "}
            <b>
              {payer.stay.room}, {payer.stay.name}
            </b>
            .
          </>
        ) : (
          <>
            {W.bringTo} <b>{payer.table}</b>.
          </>
        )}
      </p>
      <label>
        {W.note}
        <textarea
          name="note"
          rows={2}
          maxLength={300}
          placeholder={W.noteExample}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="easy__turns">
        <button>{W.sendOrder}</button>
        {back("items")}
      </div>
    </ResultForm>
  );
}
