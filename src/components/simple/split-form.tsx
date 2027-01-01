"use client";

import { useState } from "react";
import { splitTable } from "@/app/staff/table-actions";
import { ResultForm } from "@/components/staff/result-form";
import { money } from "@/lib/rates";
import { rupees, toRupees } from "@/lib/rupees";
import type { Piece } from "@/lib/split";
import { MOST_PEOPLE } from "@/lib/table-plan";
import { W } from "./words";

type Props = {
  id: string;
  bill: number;
  /** What the bill still owes, in rupees too if we have a rate. */
  owed: { cents: number; lkr: number | null };
  currency: string;
  rate: number;
  pieces: Piece[];
  /** The other bills that nobody has started to pay. */
  others: number[];
};

/** Splits a bill: a new one for what somebody had, or the same amount for everybody. */
export function SplitForm({ id, bill, owed, currency, rate, pieces, others }: Props) {
  const [how, setHow] = useState<"items" | "equal">(pieces.length > 0 ? "items" : "equal");
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [to, setTo] = useState<number | "new">("new");
  const [people, setPeople] = useState(2);
  const say = (cents: number, lkr: number | null) => (lkr === null ? money(cents, currency) : rupees(lkr));
  const priceOf = (p: Piece) => ({ cents: p.cents, lkr: p.lkr ?? (rate > 0 ? toRupees(p.cents, rate) : null) });

  const picks = pieces.flatMap((p) => (counts[p.id] ? [{ piece: p, count: counts[p.id] }] : []));
  const picked = picks.reduce((sum, { piece, count }) => sum + piece.cents * count, 0);
  const pickedLkr = owed.lkr === null ? null : picks.reduce((sum, { piece, count }) => sum + (priceOf(piece).lkr ?? 0) * count, 0);
  const set = (p: Piece, count: number) => setCounts({ ...counts, [p.id]: count });

  const each = Math.floor(owed.cents / people);
  const eachLkr = owed.lkr === null ? null : Math.floor(owed.lkr / people / 100) * 100;
  const rest = owed.cents - each * (people - 1);
  const restLkr = eachLkr === null ? null : owed.lkr! - eachLkr * (people - 1);

  const choice = (value: typeof how, name: string) => (
    <label className="pick">
      <input type="radio" name="how" value={value} checked={how === value} onChange={() => setHow(value)} />
      {name}
    </label>
  );
  return (
    <ResultForm action={splitTable} className="split">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="bill" value={bill} />
      {pieces.length > 0 && (
        <>
          <h2>{W.howSplit}</h2>
          <div className="picks">
            {choice("items", W.byItems)}
            {choice("equal", W.equally)}
          </div>
        </>
      )}
      {how === "equal" ? (
        <>
          <input type="hidden" name="how" value="equal" />
          <h2>{W.howManyPay}</h2>
          <input type="hidden" name="people" value={people} />
          <Stepper
            value={people}
            least={2}
            most={MOST_PEOPLE}
            less={W.fewerPeople}
            more={W.morePeople}
            onChange={setPeople}
          />
          <p className="easy__sum" role="status">
            {W.eachPays(say(each, eachLkr))}
            {(eachLkr === null ? rest !== each : restLkr !== eachLkr) && (
              <small>{W.firstPays(bill, say(rest, restLkr))}</small>
            )}
          </p>
          <div className="easy__turns">
            <button>{W.makeBills(people)}</button>
          </div>
        </>
      ) : (
        <>
          <input
            type="hidden"
            name="picks"
            value={JSON.stringify(picks.map(({ piece, count }) => ({ id: piece.id, count })))}
          />
          <input type="hidden" name="to" value={to} />
          <h2>{W.whatTheyPay}</h2>
          <p>{W.splitHelp}</p>
          <ul className="split__list">
            {pieces.map((p) => {
              const count = counts[p.id] ?? 0;
              const { cents, lkr } = priceOf(p);
              return (
                <li key={p.id} className={count > 0 ? "is-chosen" : undefined}>
                  <label>
                    <input
                      type="checkbox"
                      checked={count > 0}
                      onChange={(event) => set(p, event.target.checked ? 1 : 0)}
                    />
                    <span>
                      {p.what}
                      {p.count > 1 && ` × ${p.count}`}
                      <small>
                        {say(cents, lkr)}
                        {p.count > 1 && ` ${W.forOne}`}
                      </small>
                    </span>
                  </label>
                  {p.count > 1 && count > 0 && (
                    <Stepper
                      value={count}
                      least={0}
                      most={p.count}
                      less={W.oneLess(p.what)}
                      more={W.oneMore(p.what)}
                      onChange={(n) => set(p, n)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {others.length > 0 && (
            <>
              <h2>{W.onWhichBill}</h2>
              <div className="picks">
                {(["new", ...others] as const).map((n) => (
                  <label key={n} className="pick">
                    <input type="radio" name="bills" checked={to === n} onChange={() => setTo(n)} />
                    {n === "new" ? W.newBill : W.billNumber(n)}
                  </label>
                ))}
              </div>
            </>
          )}
          <ul className="list card split__sums" role="status">
            <li>
              <b>{W.thisPerson}</b>
              <b>{say(picked, pickedLkr)}</b>
            </li>
            <li>
              <span>{W.staysHere}</span>
              <span>{say(owed.cents - picked, owed.lkr === null ? null : owed.lkr - pickedLkr!)}</span>
            </li>
          </ul>
          <div className="easy__turns">
            <button disabled={picked === 0 || picked >= owed.cents}>
              {to === "new" ? W.makeBill : W.moveToBill(to)}
            </button>
          </div>
        </>
      )}
    </ResultForm>
  );
}

type StepperProps = {
  value: number;
  least: number;
  most: number;
  less: string;
  more: string;
  onChange: (value: number) => void;
};

const Stepper = ({ value, least, most, less, more, onChange }: StepperProps) => (
  <div className="split__count">
    <button type="button" className="plain" aria-label={less} disabled={value <= least} onClick={() => onChange(value - 1)}>
      −
    </button>
    <output>{value}</output>
    <button type="button" className="plain" aria-label={more} disabled={value >= most} onClick={() => onChange(value + 1)}>
      +
    </button>
  </div>
);
