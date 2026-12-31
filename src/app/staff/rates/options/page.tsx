import type { Metadata } from "next";
import { saveBookingSettings, saveGuestPage, saveOnlineExtras, savePlan } from "./actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { MaybeLink } from "@/components/staff/maybe-link";
import { RateTabs } from "@/components/staff/rate-tabs";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readExtras } from "@/lib/bills";
import { HOTEL } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readPlans, readRoomTypes } from "@/lib/rate-store";
import { money, PER, type Plan } from "@/lib/rates";

export const metadata: Metadata = { title: "Booking options" };

const plain = (cents: number) => String(cents / 100);

/** What guests can choose while they book a hotel room, for every room type together. */
export default async function BookingOptionsPage() {
  const who = await requireStaff("hotel-rates");
  const db = getDb();
  const [plans, extras, types, s] = await Promise.all([
    readPlans(db),
    readExtras(db),
    readRoomTypes(db, HOTEL),
    readSettings(db),
  ]);

  return (
    <>
      <Bar who={who} here="/staff/rates?room=hotel" />
      <main>
        <Head
          title="Booking options"
          about="The same for every hotel room. What you leave empty or at 0 is off, and guests don’t see it."
        />
        <RateTabs types={types.map((t) => t.room)} here="options" />

        <section className="card">
          <h2>Payment, rooms and check-in</h2>
          <ResultForm action={saveBookingSettings}>
            <div className="row">
              <Whole
                name="depositPercent"
                label="Deposit to book, % of the price. 0 takes all of it"
                max={100}
                value={s.depositPercent}
              />
              <Whole
                name="balanceDays"
                label="The rest is due this many days before arrival. 0 is at the hotel"
                max={120}
                value={s.balanceDays}
              />
              <Whole
                name="mostRooms"
                label="Most rooms in one booking"
                min={1}
                max={5}
                value={s.mostRooms}
              />
              <Whole
                name="checkInDays"
                label="Online check-in opens this many days before arrival. 0 is off"
                max={60}
                value={s.checkInDays}
              />
              <Whole
                name="longestStay"
                label="Most nights in one booking on the website. 0 is no limit"
                max={90}
                value={s.longestStay}
              />
            </div>
            <details className="fold" open={s.noArrival.length > 0}>
              <summary>Days when nobody can arrive</summary>
              <div className="turns">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, i) => (
                  <label className="tick" key={name}>
                    <input
                      type="checkbox"
                      name="noArrival"
                      value={(i + 1) % 7}
                      defaultChecked={s.noArrival.includes((i + 1) % 7)}
                    />
                    {name}
                  </label>
                ))}
              </div>
              <p>Only for the website. Staff can still book any day.</p>
            </details>
            <p>
              Guests get an email three days before the rest is due, and pay it on their booking
              page. If you take deposits, say so in the cancellation terms.
            </p>
            <button>Save</button>
          </ResultForm>
        </section>

        <section className="card">
          <h2>Rates to choose from</h2>
          <p>
            Your normal price is always there, as “Standard”. Add others next to it, such as with
            breakfast, or for less without a refund.
          </p>
          {plans.map((plan) => (
            <details key={plan.id} className="fold">
              <summary>
                {plan.name}
                {plan.percentOff > 0 && `, ${plan.percentOff}% off`}
                {plan.guestCents > 0 && `, ${money(plan.guestCents, "usd")} per guest and night`}
              </summary>
              <PlanForm plan={plan} />
            </details>
          ))}
          <details className="fold" key={`new-${plans.length}`}>
            <summary>Add a rate</summary>
            <PlanForm />
          </details>
        </section>

        <section className="card">
          <h2>During the stay</h2>
          <p>What guests can do on their booking page once they have checked in.</p>
          <ResultForm action={saveGuestPage}>
            <label className="tick">
              <input type="checkbox" name="showBill" defaultChecked={s.showBill} />
              See their bill, and pay it by card
            </label>
            <label className="tick">
              <input type="checkbox" name="leaveOnline" defaultChecked={s.leaveOnline} />
              Check out themselves on the last day, once everything is paid
            </label>
            <label>
              Ask for something with one tap, one on each line. Empty is off
              <textarea
                name="askFor"
                rows={5}
                maxLength={1000}
                defaultValue={s.askFor.join("\n")}
                placeholder={"Fresh towels\nDrinking water\nClean my room now\nA taxi or tuk tuk"}
              />
            </label>
            <button>Save</button>
          </ResultForm>
        </section>

        <section className="card">
          <h2>Extras to add while booking</h2>
          <p>
            These come from the list of extras under{" "}
            <MaybeLink href={who.can.includes("settings") && "/staff/settings"}>Settings</MaybeLink>
            . Tick the ones guests can add themselves.
          </p>
          {extras.length === 0 && <p className="none">There are no extras yet.</p>}
          {extras.length > 0 && (
            <ResultForm action={saveOnlineExtras}>
              <ul className="list">
                {extras.map((extra) => (
                  <li key={extra.id}>
                    <label className="tick">
                      <input
                        type="checkbox"
                        name="online"
                        value={extra.id}
                        defaultChecked={extra.online}
                      />
                      {extra.name}, {money(extra.cents, "usd")}
                    </label>
                    <select
                      name={`per-${extra.id}`}
                      defaultValue={extra.per}
                      aria-label={`What the price of ${extra.name} is for`}
                    >
                      {Object.entries(PER).map(([per, label]) => (
                        <option key={per} value={per}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
              <button>Save</button>
            </ResultForm>
          )}
        </section>
      </main>
    </>
  );
}

function PlanForm({ plan }: { plan?: Plan }) {
  return (
    <ResultForm action={savePlan}>
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <div className="row">
        <label>
          Name
          <input
            name="name"
            required
            minLength={2}
            maxLength={60}
            placeholder="With breakfast"
            defaultValue={plan?.name}
          />
        </label>
        <label>
          One line about it
          <input name="about" maxLength={200} defaultValue={plan?.about} />
        </label>
      </div>
      <div className="row">
        <Whole name="percentOff" label="% off each night" max={90} value={plan?.percentOff ?? 0} />
        <label>
          Added per guest and night (USD)
          <input
            name="guestCents"
            inputMode="decimal"
            required
            defaultValue={plain(plan?.guestCents ?? 0)}
          />
        </label>
      </div>
      <label>
        Its own cancellation terms. Leave it empty for the usual ones
        <textarea name="terms" rows={2} maxLength={2000} defaultValue={plan?.terms} />
      </label>
      <label>
        With its own terms: guests can cancel online until this many days before check-in. Empty for
        no cancel button
        <input
          name="cancelDays"
          type="number"
          min={1}
          max={365}
          defaultValue={plan?.cancelDays ?? ""}
        />
      </label>
      <label className="tick">
        <input type="checkbox" name="payInFull" defaultChecked={plan?.payInFull} />
        Guests pay everything when they book, without a deposit
      </label>
      <div className="turns">
        <button>{plan ? "Save" : "Add the rate"}</button>
        {plan && (
          <button className="plain" name="do" value="remove">
            Stop offering it
          </button>
        )}
      </div>
    </ResultForm>
  );
}

type WholeProps = { name: string; label: string; min?: number; max: number; value: number };

const Whole = ({ name, label, min = 0, max, value }: WholeProps) => (
  <label>
    {label}
    <input name={name} type="number" min={min} max={max} required defaultValue={value} />
  </label>
);
