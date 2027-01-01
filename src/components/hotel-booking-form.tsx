"use client";

import { useState } from "react";
import { BookingForm } from "./booking-form";
import type { Day } from "@/lib/dates";
import type { Offer } from "@/lib/offer";
import {
  chooseExtra,
  depositOf,
  money,
  PER,
  quote,
  sumOf,
  type DepositRule,
  type OnlineExtra,
  type Party,
  type Plan,
  type Rates,
} from "@/lib/rates";

type Props = {
  rooms: { id: string; name: string; rates: Rates; party: Party }[];
  arrive: Day;
  leave: Day;
  today: Day;
  offer: Offer;
  plans: Plan[];
  extras: OnlineExtra[];
  deposit: DepositRule | null;
  discount?: { code: string; percent: number };
};

/** Lets a guest choose a rate and extras, if there are any, and then book. */
export function HotelBookingForm(props: Props) {
  const { rooms, arrive, leave, today, offer, plans, extras, discount } = props;
  const [planId, setPlanId] = useState<number | null>(null);
  const [wanted, setWanted] = useState<number[]>([]);
  const plan = plans.find((p) => p.id === planId) ?? null;
  const { currency } = offer.rates;
  const guests = rooms.reduce(
    (sum, r) => ({
      adults: sum.adults + r.party.adults,
      children: sum.children + r.party.children,
    }),
    { adults: 0, children: 0 },
  );
  const priced = (withPlan: Plan | null) =>
    rooms.map(({ name, rates, party }) => ({
      name,
      party,
      price: quote(rates, arrive, leave, {
        offerPercent: discount?.percent,
        today,
        party,
        plan: withPlan,
      }),
    }));
  const totalOf = (withPlan: Plan | null) =>
    priced(withPlan).reduce((sum, r) => sum + r.price.totalCents, 0);
  const now = priced(plan);
  const { nights } = now[0].price;
  const add = (extra: OnlineExtra) => chooseExtra(extra, guests.adults + guests.children, nights);
  const chosen = extras.filter((e) => wanted.includes(e.id)).map(add);
  const rule = plan?.payInFull ? null : props.deposit;
  // Worked out for each room, as the server does, so that no cent is different.
  const deposits = now.map((r, i) =>
    depositOf(r.price.totalCents + (i === 0 ? sumOf(chosen) : 0), rule, arrive, today),
  );

  return (
    <>
      {plans.length > 0 && (
        <fieldset className="rate">
          <legend>Your rate</legend>
          {[null, ...plans].map((p) => (
            <label key={p?.id ?? 0}>
              <input
                type="radio"
                name="rate"
                checked={planId === (p?.id ?? null)}
                onChange={() => setPlanId(p?.id ?? null)}
              />
              <span>
                <b>{p?.name ?? "Standard"}</b>
                {p?.about && <small>{p.about}</small>}
              </span>
              <span>{money(totalOf(p), currency)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {extras.length > 0 && (
        <fieldset className="rate">
          <legend>Add to your stay</legend>
          {extras.map((e) => (
            <label key={e.id}>
              <input
                type="checkbox"
                checked={wanted.includes(e.id)}
                onChange={(event) =>
                  setWanted(
                    event.target.checked ? [...wanted, e.id] : wanted.filter((id) => id !== e.id),
                  )
                }
              />
              <span>
                <b>{e.name}</b>
                {e.per !== "stay" && <small>{`${money(e.cents, currency)} ${PER[e.per]}`}</small>}
              </span>
              <span>{money(add(e).cents, currency)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <BookingForm
        room={rooms.map((r) => r.id).join(",")}
        arrive={arrive}
        leave={leave}
        today={today}
        guests={guests}
        offer={offer}
        price={now[0].price}
        code={discount?.code}
        choice={{
          rooms: now,
          plan,
          extras: chosen,
          deposit: deposits.some((d) => d)
            ? {
                cents: now.reduce(
                  (sum, r, i) => sum + (deposits[i]?.cents ?? r.price.totalCents),
                  0,
                ),
                balanceOn: deposits.find((d) => d)!.balanceOn,
              }
            : null,
        }}
      />
    </>
  );
}
