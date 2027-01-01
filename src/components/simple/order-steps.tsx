"use client";

import { unstable_rethrow } from "next/navigation";
import { useState } from "react";
import { sendOrder } from "@/app/staff/order-actions";
import { useCart } from "@/components/use-cart";
import { Icon } from "@/components/staff/icon";
import { ResultForm } from "@/components/staff/result-form";
import { OrderMenu } from "@/components/staff/order-menu";
import type { Choices } from "@/lib/dish";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";
import { billName, type PlanTable } from "@/lib/table-plan";
import { keepForLater, LateOrders } from "./late-orders";
import { TablePlan } from "./table-plan";
import { W } from "./words";
import { isFirst } from "@/lib/place";

type Item = {
  id: number;
  name: string;
  about: string;
  kind: "food" | "drinks";
  category: string;
  photo: string;
  lkr: number;
  was?: number;
  choices: Choices;
  soldOut: boolean;
  /** How many the stock is enough for, if it has a recipe. */
  left?: number;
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
  /** The hotel and the villa each have their own. */
  menus: { hotel: Group[]; villa: Group[] };
  /** Rupees for one dollar. */
  rate: number;
  /** The tables of the restaurant, if someone has put them on the plan. */
  plan: PlanTable[];
  /** Start with the menu, for new guests at the table with this number. */
  number?: string;
  /** Start with the table number, or with the villa. */
  start?: "outside" | "villa";
  /** Start with the menu, for the table or the villa with this bill. */
  tab?: string;
  /** Which of its bills, if it is split. */
  bill?: string;
  /** Start with where it goes, for the guest with this booking. */
  room?: string;
  /** Go on to the simple screens after sending. */
  simple: boolean;
};
type Step = "room" | "table" | "villa" | "place" | "items" | "check";
type Place = "room" | "pool" | "other";

/** The tab that an order for the villa goes on, or null if staff have to say who it is for. */
const villaPayer = (tabs: VillaTab[]): Payer | null =>
  tabs.length === 0
    ? { villa: "on", name: W.villa }
    : tabs.length === 1 && !tabs[0].ended
      ? { villa: "on", name: tabs[0].name, tab: tabs[0].id }
      : null;

/** An order: who pays, where it goes, and then the menu with the order beside it. */
export function OrderSteps(props: Props) {
  const { stays, tables, villa: villaTabs, menus, rate, plan, number, start, tab, bill, room, simple } = props;
  const more = tables.find((t) => t.id === tab);
  const guest = stays.find((s) => s.id === room);
  const [payer, setPayer] = useState<Payer | null>(() => {
    if (more) return { table: more.name, tab: more.id };
    if (guest) return { stay: guest };
    const mine = villaTabs.find((t) => t.id === tab);
    if (mine) return { villa: "on", name: mine.name, tab: mine.id };
    if (number) return { table: billName(number) };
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
  const [note, setNote] = useState("");
  const groups = payer && "villa" in payer ? menus.villa : menus.hotel;
  const items = groups.flatMap((group) => group.items);
  const { lines, counts, pieces, total, sent, add, change, setNote: setLineNote, clear } = useCart(items);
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
  /** Without internet the order waits on this iPad, and the next one can be taken. */
  const send: typeof sendOrder = async (before, form) => {
    try {
      if (navigator.onLine) return await sendOrder(before, form);
    } catch (problem) {
      // After an order that did arrive, Next.js goes on to the next page this way.
      unstable_rethrow(problem);
      if (navigator.onLine && !(problem instanceof TypeError)) throw problem;
    }
    const whose = stay ? stay.room : payer && "table" in payer ? W.spot(payer.table) : W.villa;
    const what = `${whose}: ${lines.map((l) => `${l.count} ${l.name}`).join(", ")}`;
    try {
      keepForLater(form, what);
    } catch {
      return { ok: false, message: W.noInternet };
    }
    clear();
    setNote("");
    setPayer(null);
    go("room");
    return null;
  };
  const allergies = stay?.allergies && <p className="bad">{W.allergies(stay.allergies)}</p>;

  if (step === "table") {
    const name = `Table ${table.trim().replace(/^table\s*/i, "")}`;
    const open = tables.filter((t) => t.name.toLowerCase() === name.toLowerCase());
    return (
      <>
        <h2>{W.whichTable}</h2>
        {plan.length > 0 && (
          <>
            <TablePlan
              tables={plan}
              open={tables}
              onPick={(name) => {
                const bill = tables.some((t) => t.name.toLowerCase() === billName(name).toLowerCase());
                setTable(name);
                if (!bill) pick({ table: billName(name) });
              }}
            />
            <h2>{W.orType}</h2>
          </>
        )}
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
              autoFocus={plan.length === 0}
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
              {W.spot(t.name)}. {W.sameGuests}, {t.owed}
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
        <LateOrders />
        <button type="button" className="big big--go" onClick={() => go("table")}>
          <Icon name="orders" />
          <span>
            <b>{W.outsideGuest}</b>
            <small>{W.outsideHelp}</small>
          </span>
        </button>
        {isFirst() && (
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
        )}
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

  const isChecking = step === "check";
  return (
    <ResultForm action={send} className="pos-form">
      <input type="hidden" name="lines" value={sent} />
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
      {bill && "tab" in payer && payer.tab === tab && <input type="hidden" name="bill" value={bill} />}
      {simple && <input type="hidden" name="simple" value="on" />}
      <div
        className={isChecking ? "pos is-checking" : "pos"}
        onKeyDown={(event) => {
          // Enter in the search or in a note would send the order.
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
          }
        }}
      >
        <OrderMenu groups={groups} counts={counts} onAdd={add} />
        <section className="pos__order" aria-label={W.theOrder}>
          <header>
            <div>
              <h2>{stay ? stay.room : W.spot("table" in payer ? payer.table : (villa?.name ?? ""))}</h2>
              <p>
                {stay && `${stay.name}. `}
                {W.bringTo} {W.spot(where) || (stay ? W.theirRoom : villa ? W.theVilla : W.theirTable)}
              </p>
            </div>
            <button type="button" className="plain" onClick={() => go("room")}>
              {W.change}
            </button>
          </header>
          {allergies}
          {lines.length === 0 ? (
            <p className="pos__empty">{W.tapToAdd}</p>
          ) : (
            <ul className="pos__lines">
              {lines.map(({ key, name, lkr, count, note: about }) => (
                <li key={key}>
                  <div className="pos__what">
                    <b>{name}</b>
                    <button
                      type="button"
                      className="plain pos__icon pos__remove"
                      aria-label={W.removeAll(name)}
                      onClick={() => change(key, -count)}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                  <p>
                    {rupees(lkr)} × {count} = <b>{rupees(lkr * count)}</b>
                  </p>
                  <div className="pos__do">
                    <button
                      type="button"
                      className="plain pos__icon"
                      aria-label={W.oneLess(name)}
                      onClick={() => change(key, -1)}
                    >
                      −
                    </button>
                    <output aria-label={W.howMany(name)}>{count}</output>
                    <button
                      type="button"
                      className="pos__icon"
                      aria-label={W.oneMoreOf(name)}
                      onClick={() => change(key, 1)}
                    >
                      +
                    </button>
                    {about === undefined && (
                      <button
                        type="button"
                        className="plain pos__note"
                        onClick={() => setLineNote(key, "")}
                      >
                        <Icon name="note" /> {W.addNote}
                      </button>
                    )}
                  </div>
                  {about !== undefined && (
                    <input
                      aria-label={W.noteFor(name)}
                      placeholder={W.itemExample}
                      value={about}
                      onChange={(event) => setLineNote(key, event.target.value)}
                      maxLength={120}
                      autoComplete="off"
                      autoFocus={!about}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <footer>
            <label>
              {W.note}
              <input
                name="note"
                maxLength={300}
                placeholder={W.noteExample}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                autoComplete="off"
              />
            </label>
            <p className="pos__total">
              <b>{W.total}</b>
              <b>
                {rupees(total)} <small>{money(fromRupees(total, rate), "usd")}</small>
              </b>
            </p>
            <button disabled={pieces === 0}>{W.sendOrder}</button>
            <button type="button" className="plain pos__back" onClick={() => go("items")}>
              {W.addMore}
            </button>
          </footer>
        </section>
        {/* On a phone the order is a screen of its own, behind this. */}
        <div className="pos__bar">
          <button type="button" disabled={pieces === 0} onClick={() => go("check")}>
            {pieces === 0 ? W.chooseSomething : W.checkOrder(pieces, rupees(total))}
          </button>
        </div>
      </div>
    </ResultForm>
  );
}
