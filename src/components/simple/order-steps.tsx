"use client";

import { useState } from "react";
import { sendOrder } from "@/app/staff/order-actions";
import { Icon } from "@/components/staff/icon";
import { ResultForm } from "@/components/staff/result-form";
import { MenuBlocks } from "@/components/staff/menu-blocks";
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
  /** The same for the villa's own stock. */
  villaLeft?: number;
};
type Group = { name: string; items: Item[] };
type Stay = { id: string; room: string; name: string; allergies: string | null };
/** A table with an open bill. */
type Tab = { id: string; name: string; owed: string };
/** An open tab of the villa. `ended` is for guests who leave today or have left. */
type VillaTab = Tab & { ended: boolean };
/** Who pays: a room, a table with or without a bill, or the villa with or without a tab. */
type Payer =
  | { stay: Stay }
  | { table: string; tab?: string }
  | { villa: "on" | "new"; name: string; tab?: string };
type Props = {
  stays: Stay[];
  tables: Tab[];
  villa: VillaTab[];
  groups: Group[];
  /** Rupees for one dollar. */
  rate: number;
  /** Start with the table number, or with the villa. */
  start?: "outside" | "villa";
  /** Start with the menu, for the table or the villa with this bill. */
  tab?: string;
  /** Start with where it goes, for the guest with this booking. */
  room?: string;
};
type Step = "room" | "table" | "villa" | "place" | "items" | "check";
type Place = "room" | "pool" | "other";

const villaStock = (group: Group): Group => ({
  ...group,
  items: group.items.map((item) => ({ ...item, left: item.villaLeft })),
});
/** The tab that an order for the villa goes on, or null if staff have to say who it is for. */
const villaPayer = (tabs: VillaTab[]): Payer | null =>
  tabs.length === 0
    ? { villa: "on", name: W.villa }
    : tabs.length === 1 && !tabs[0].ended
      ? { villa: "on", name: tabs[0].name, tab: tabs[0].id }
      : null;

/** An order in four screens: who pays, where it goes, what they want, and reading it back. */
export function OrderSteps({ stays, tables, villa: villaTabs, groups, rate, start, tab, room }: Props) {
  const more = tables.find((t) => t.id === tab);
  const guest = stays.find((s) => s.id === room);
  const [payer, setPayer] = useState<Payer | null>(() => {
    if (more) return { table: more.name, tab: more.id };
    if (guest) return { stay: guest };
    const mine = villaTabs.find((t) => t.id === tab);
    if (mine) return { villa: "on", name: mine.name, tab: mine.id };
    return start === "villa" ? villaPayer(villaTabs) : null;
  });
  const [step, setStep] = useState<Step>(() => {
    if (payer) return "table" in payer ? "items" : "place";
    return start === "outside" ? "table" : (start ?? "room");
  });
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
  const villa = payer && "villa" in payer ? payer : null;
  const pick = (who: Payer) => {
    setPayer(who);
    // Another payer makes it another order.
    setOrder(crypto.randomUUID());
    go("table" in who ? "items" : "place");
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

  if (step === "villa") {
    return (
      <>
        <h2>{W.villaWho}</h2>
        <p className="warn">{W.villaEnded}</p>
        <div className="easy__turns">
          {villaTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => pick({ villa: "on", name: t.name, tab: t.id })}
            >
              {t.name}. {W.sameGuests}, {t.owed}
            </button>
          ))}
          <button
            type="button"
            className="plain"
            onClick={() => pick({ villa: "new", name: W.villa })}
          >
            {W.newGuests}
          </button>
          {back("room")}
        </div>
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
        <button
          type="button"
          className="big big--villa"
          onClick={() => {
            const who = villaPayer(villaTabs);
            if (who) pick(who);
            else go("villa");
          }}
        >
          <Icon name="villa" />
          <span>
            <b>{W.villa}</b>
            <small>{W.villaTap}</small>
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
              ["room", villa ? W.toVilla : W.toRoom],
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
        <MenuBlocks
          groups={villa ? groups.map(villaStock) : groups}
          counts={counts}
          onAdd={add}
        />
        <div className="easy__turns easy__turns--stay">
          <button type="button" disabled={pieces === 0} onClick={() => go("check")}>
            {pieces === 0 ? W.chooseSomething : W.checkOrder(pieces, rupees(total))}
          </button>
          {back("table" in payer ? "table" : "place")}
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
      ) : villa ? (
        <>
          <input type="hidden" name="villa" value={villa.villa} />
          {villa.tab && <input type="hidden" name="tab" value={villa.tab} />}
          <input type="hidden" name="place" value={where} />
        </>
      ) : payer.tab ? (
        <input type="hidden" name="tab" value={payer.tab} />
      ) : (
        <input type="hidden" name="table" value={"table" in payer ? payer.table : ""} />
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
        ) : "villa" in payer ? (
          <>
            {W.bringTo} <b>{where ? `${W.villa}: ${where}` : W.villa}</b>. {W.paysRoom}{" "}
            <b>{payer.name}</b>.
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
