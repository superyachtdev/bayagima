import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "../../session";
import { changeIngredient } from "../../stock-actions";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { StepTimes } from "@/components/staff/times";
import { getDb } from "@/db";
import { amountText, UNITS, withPacks } from "@/lib/amounts";
import { formatTime } from "@/lib/dates";
import {
  isLow,
  PLACES,
  readIngredients,
  readMoves,
  readMade,
  readOrderUse,
  readUsed,
  type Ingredient,
  type Move,
} from "@/lib/stock";

export const metadata: Metadata = { title: "Stock" };

const KINDS = { delivery: "Delivery", waste: "Waste", count: "Corrected", used: "Used", order: "", back: "" };

/** What is on the shelves of the hotel or of the villa. */
export default async function StockPage({
  params,
  searchParams,
}: PageProps<"/staff/stock/[place]">) {
  const place = z.enum(["hotel", "villa"]).safeParse((await params).place);
  if (!place.success) notFound();
  const here = place.data;
  const who = await requireStaff(`${here}-stock`);
  const mayChange = who.can.includes("recipes");
  const show = z.enum(["orders", "low", "history"]).optional().catch(undefined).parse((await searchParams).show);
  const db = getDb();
  const [all, used, moves, made, latest] = await Promise.all([
    readIngredients(db, here),
    readUsed(db),
    show === "history" ? readMoves(db, here) : [],
    show === "orders" ? readMade(db, here) : [],
    show === "orders" ? readOrderUse(db, here) : [],
  ]);
  const low = all.filter(isLow);
  const uncounted = all.filter((i) => !i.counted).length;
  const page = `/staff/stock/${here}`;
  const job = `/staff/simple/stock/${here}`;

  return (
    <>
      <Bar who={who} here={page} />
      <main>
        <Head
          title={PLACES[here]}
          about={
            here === "hotel"
              ? "Every order for a room or an outside guest takes its ingredients out by itself. Enter only what is delivered or thrown away."
              : "Every order for the villa takes its ingredients out by itself. Enter only what is delivered or thrown away."
          }
        >
          <Link href={`${job}/count`} className="as-button plain">
            Correct an amount
          </Link>
          <Link href={`${job}/waste`} className="as-button plain">
            Waste
          </Link>
          <Link href={`${job}/delivery`} className="as-button">
            Delivery
          </Link>
        </Head>
        <Tabs
          label="What to show"
          tabs={[
            { href: page, name: "Ingredients", here: !show },
            { href: `${page}?show=orders`, name: "Made from orders", here: show === "orders" },
            { href: `${page}?show=low`, name: "Shopping list", count: low.length, here: show === "low" },
            { href: `${page}/recipes`, name: "Recipes", here: false },
            { href: `${page}?show=history`, name: "History", here: show === "history" },
          ]}
        />
        {(!show || show === "low") && uncounted > 0 && (
          <p className="card">
            <b className="warn">{uncounted} ingredients have not been counted yet.</b> Until someone
            enters how much there is, they are not on the shopping list.{" "}
            <Link href={`${job}/count`}>Count them</Link>
          </p>
        )}
        {show === "history" ? (
          <History moves={moves} />
        ) : show === "orders" ? (
          <FromOrders made={made} latest={latest} />
        ) : show === "low" && low.length === 0 ? (
          <p className="card none">Nothing is running low.</p>
        ) : (
          (["food", "drinks"] as const).map((kind) => {
            const rows = (show === "low" ? low : all).filter((i) => i.kind === kind);
            return (
              rows.length > 0 && (
                <section key={kind} className="card card--flush">
                  <div className="card__head">
                    <h2>{kind === "food" ? "Kitchen" : "Bar"}</h2>
                  </div>
                  <div className="scroll">
                    <table className="grid">
                      <thead>
                        <tr>
                          <th>Ingredient</th>
                          <th>In stock</th>
                          <th>Buy below</th>
                          <th>Used today</th>
                          <th>In 7 days</th>
                          {mayChange && <th />}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((i) => (
                          <tr key={i.id}>
                            <td>
                              <b>{i.name}</b>
                            </td>
                            <td>
                              {i.counted ? withPacks(i.stock, i) : <b className="warn">Not counted yet</b>}
                              {isLow(i) && (
                                <>
                                  {" "}
                                  <b className="warn">{i.stock < 0 ? "Please count it" : "Low"}</b>
                                </>
                              )}
                            </td>
                            <td>{i.low > 0 ? amountText(i.low, i.unit) : ""}</td>
                            <td>{amountText(used.get(i.id)?.today ?? 0, i.unit)}</td>
                            <td>{amountText(used.get(i.id)?.week ?? 0, i.unit)}</td>
                            {mayChange && (
                              <td>
                                <details>
                                  <summary>Change</summary>
                                  <IngredientForm place={here} i={i} />
                                </details>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            );
          })
        )}
        {!show && mayChange && (
          <section className="card">
            <h2>Add an ingredient</h2>
            <IngredientForm key={all.length} place={here} />
          </section>
        )}
      </main>
    </>
  );
}

type FromOrdersProps = {
  made: Awaited<ReturnType<typeof readMade>>;
  latest: Awaited<ReturnType<typeof readOrderUse>>;
};

/** Nobody types any of this in. */
function FromOrders({ made, latest }: FromOrdersProps) {
  if (latest.length === 0) {
    return (
      <p className="card none">
        No orders yet. What people order shows up here, with the ingredients it used.
      </p>
    );
  }
  return (
    <>
      {made.length > 0 && (
        <section className="card card--flush">
          <div className="card__head">
            <h2>Dishes and drinks made</h2>
          </div>
          <div className="scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Dish or drink</th>
                  <th>Today</th>
                  <th>In 7 days</th>
                </tr>
              </thead>
              <tbody>
                {made.map((m) => (
                  <tr key={`${m.kind} ${m.name}`}>
                    <td>
                      <b>{m.name}</b>
                    </td>
                    <td>{m.today}</td>
                    <td>{m.week}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card card--flush">
        <div className="card__head">
          <h2>Latest orders, and what they used</h2>
        </div>
        <div className="scroll">
          <table className="grid">
            <thead>
              <tr>
                <th>When</th>
                <th>For</th>
                <th>Ordered</th>
                <th>Taken out of the stock</th>
              </tr>
            </thead>
            <tbody>
              {latest.map(({ order: o, item, steps, taken }) => (
                <tr key={`${o.id}:${item.line}`}>
                  <td className="nowrap">
                    {formatTime(o.at)}
                    <br />
                    <small>{o.who}</small>
                  </td>
                  <td>{o.room === "Outside guest" ? o.place : o.room}</td>
                  <td>
                    {item.count} {item.name}
                    <StepTimes steps={steps} />
                  </td>
                  <td>
                    {taken.length === 0 ? (
                      <span className="warn">Nothing, it had no recipe at the time</span>
                    ) : (
                      taken.map((t) => `${t.name} ${amountText(-t.amount, t.unit)}`).join(", ")
                    )}
                    {item.status === "cancelled" && <b className="warn"> Cancelled</b>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function History({ moves }: { moves: { move: Move; name: string; unit: Ingredient["unit"] }[] }) {
  if (moves.length === 0) return <p className="card none">Nothing yet.</p>;
  return (
    <section className="card card--flush">
      <div className="card__head">
        <h2>Entered by staff</h2>
      </div>
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>When</th>
              <th>What</th>
              <th>Ingredient</th>
              <th>Change</th>
              <th>Who</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {moves.map(({ move: m, name, unit }) => (
              <tr key={m.id}>
                <td className="nowrap">{formatTime(m.at)}</td>
                <td>{KINDS[m.kind]}</td>
                <td>{name}</td>
                <td className="nowrap">
                  {m.kind === "count" && m.amount === 0
                    ? "As expected"
                    : `${m.amount > 0 ? "+" : ""}${amountText(m.amount, unit)}`}
                </td>
                <td>{m.who}</td>
                <td>{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function IngredientForm({ place, i }: { place: string; i?: Ingredient }) {
  return (
    <ResultForm action={changeIngredient} className="row">
      <input type="hidden" name="place" value={place} />
      {i && <input type="hidden" name="id" value={i.id} />}
      <label>
        Name
        <input name="name" required maxLength={80} defaultValue={i?.name} />
      </label>
      <label>
        Where
        <select name="kind" defaultValue={i?.kind ?? "food"}>
          <option value="food">Kitchen</option>
          <option value="drinks">Bar</option>
        </select>
      </label>
      {i ? (
        <input type="hidden" name="unit" value={i.unit} />
      ) : (
        <label>
          Measured in
          <select name="unit">
            {Object.entries(UNITS).map(([unit, name]) => (
              <option key={unit} value={unit}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Buy more below{i && `, in ${UNITS[i.unit]}`}
        <input name="low" inputMode="decimal" defaultValue={i?.low ? i.low / 1000 : undefined} />
      </label>
      <label>
        Bought by the (optional)
        <input name="pack" maxLength={40} placeholder="bottle" defaultValue={i?.pack} />
      </label>
      <label>
        How much is in one{i && `, in ${UNITS[i.unit]}`}
        <input
          name="packSize"
          inputMode="decimal"
          placeholder="700"
          defaultValue={i?.packSize ? i.packSize / 1000 : undefined}
        />
      </label>
      <div className="turns">
        <button className={i && "plain"}>{i ? "Save" : "Add"}</button>
        {i && (
          <button className="plain" name="do" value="remove">
            Remove
          </button>
        )}
      </div>
    </ResultForm>
  );
}
