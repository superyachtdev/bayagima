"use client";

import { useState } from "react";
import { sendOrder } from "@/app/staff/order-actions";
import { ResultForm } from "@/components/staff/result-form";
import { money } from "@/lib/rates";
import { W } from "./words";

type Item = { id: number; name: string; about: string; cents: number; soldOut: boolean };
type Stay = { id: string; room: string; name: string; allergies: string | null };
type Props = { stays: Stay[]; groups: { name: string; items: Item[] }[]; currency: string };
type Step = "room" | "place" | "items" | "check";
type Place = "room" | "pool" | "other";

/** An order in four screens: who pays, where it goes, what they want, and reading it back. */
export function OrderSteps({ stays, groups, currency }: Props) {
  const [step, setStep] = useState<Step>("room");
  const [stay, setStay] = useState<Stay | null>(null);
  // The order has its number before it is sent, so sending it twice makes one order.
  const [order, setOrder] = useState("");
  const [place, setPlace] = useState<Place | null>(null);
  const [spot, setSpot] = useState("");
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");

  const items = groups.flatMap((group) => group.items);
  const chosen = items.filter((item) => counts[item.id] > 0);
  const pieces = chosen.reduce((sum, item) => sum + counts[item.id], 0);
  const total = chosen.reduce((sum, item) => sum + item.cents * counts[item.id], 0);
  const add = (id: number, by: number) =>
    setCounts((now) => ({ ...now, [id]: Math.min(Math.max((now[id] ?? 0) + by, 0), 50) }));
  const go = (to: Step) => {
    setStep(to);
    window.scrollTo(0, 0);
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

  if (step === "room" || !stay) {
    return (
      <>
        <h2>{W.whichRoom}</h2>
        <div className="bigs">
          {stays.map((s) => (
            <button
              key={s.id}
              type="button"
              className="big"
              onClick={() => {
                setStay(s);
                setOrder(crypto.randomUUID());
                go("place");
              }}
            >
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
                        {money(item.cents, currency)}
                        {item.about && `, ${item.about}`}
                      </small>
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
          {back("place")}
        </div>
      </>
    );
  }

  return (
    <ResultForm action={sendOrder}>
      <input type="hidden" name="order" value={order} />
      <input type="hidden" name="id" value={stay.id} />
      <input type="hidden" name="place" value={where} />
      <input type="hidden" name="simple" value="on" />
      <h2>{W.readBack}</h2>
      {allergies}
      <ul className="list easy__order">
        {chosen.map((item) => (
          <li key={item.id}>
            <span>
              <b>{counts[item.id]}</b> {item.name}
            </span>
            <span>{money(item.cents * counts[item.id], currency)}</span>
            <input type="hidden" name={`item-${item.id}`} value={counts[item.id]} />
          </li>
        ))}
        <li>
          <b>{W.total}</b>
          <b>{money(total, currency)}</b>
        </li>
      </ul>
      <p>
        {W.bringTo} <b>{where || stay.room}</b>. {W.paysRoom}{" "}
        <b>
          {stay.room}, {stay.name}
        </b>
        .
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
