import type { Metadata } from "next";
import Link from "next/link";
import { markSoldOut, saveMenuItem } from "../../order-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { MenuPhoto } from "@/components/staff/menu-photo";
import { NoRate } from "@/components/staff/no-rate";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { Left } from "@/components/stock/left";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu, type MenuItem } from "@/lib/orders";
import { readPortions } from "@/lib/stock";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";

export const metadata: Metadata = { title: "Menu" };

export default async function MenuPage() {
  const who = await requireStaff("orders");
  const mayChange = who.can.includes("menu");
  const db = getDb();
  const [menu, { rupees: rate }, portions] = await Promise.all([
    readMenu(db),
    readSettings(db),
    readPortions(db),
  ]);
  const both = (lkr: number) =>
    rate ? `${rupees(lkr)} (${money(fromRupees(lkr, rate), "usd")})` : rupees(lkr);

  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head title="Menu" about="What guests can order.">
          {who.can.includes("hotel-stock") && (
            <Link href="/staff/stock/hotel/recipes" className="as-button plain">
              Recipes
            </Link>
          )}
          <Link href="/staff/orders" className="as-button plain">
            Back to the orders
          </Link>
        </Head>
        {!rate && <NoRate />}
        {(["drinks", "food"] as const).map((kind) => (
          <section key={kind} className="card">
            <h2>{kind === "food" ? "Food" : "Drinks"}</h2>
            <ul className="list">
              {menu
                .filter((item) => item.kind === kind)
                .map((item) => (
                  <li key={item.id}>
                    <MenuPhoto item={item} />
                    <span className="menu-line">
                      <b>{item.name}</b>, {both(item.lkr)}
                      {item.soldOut && <b className="warn"> Sold out</b>}
                      {!item.soldOut && <Left left={portions.get(item.id)} />}
                      {(item.category || item.about) && (
                        <>
                          <br />
                          <small>{[item.category, item.about].filter(Boolean).join(". ")}</small>
                        </>
                      )}
                    </span>
                    <ResultForm action={markSoldOut}>
                      <input type="hidden" name="id" value={item.id} />
                      <button className="plain" name="do" value={item.soldOut ? "back" : "out"}>
                        {item.soldOut ? "Available again" : "Sold out"}
                      </button>
                    </ResultForm>
                    {mayChange && (
                      <details className="wide">
                        <summary>Change</summary>
                        <ItemForm key={item.photo} item={item} />
                      </details>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        ))}
        <datalist id="categories">
          {[...new Set(menu.map((item) => item.category).filter(Boolean))].map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {mayChange && (
          <section className="card">
            <h2>Add to the menu</h2>
            <ItemForm key={menu.length} />
          </section>
        )}
      </main>
    </>
  );
}

function ItemForm({ item }: { item?: MenuItem }) {
  return (
    <ResultForm action={saveMenuItem} className="row">
      {item && <input type="hidden" name="id" value={item.id} />}
      <label>
        Name
        <input name="name" required maxLength={80} defaultValue={item?.name} />
      </label>
      <label>
        Description
        <input name="about" maxLength={200} defaultValue={item?.about} />
      </label>
      <label>
        Kind
        <select name="kind" defaultValue={item?.kind ?? "food"}>
          <option value="food">Food, from the kitchen</option>
          <option value="drinks">Drinks, from the bar</option>
        </select>
      </label>
      <label>
        Category, the button it is under
        <input
          name="category"
          list="categories"
          maxLength={30}
          defaultValue={item?.category}
          placeholder="Cocktails"
          autoComplete="off"
        />
      </label>
      <label>
        Price in rupees, taxes included
        <input
          name="lkr"
          inputMode="decimal"
          required
          defaultValue={item ? item.lkr / 100 : undefined}
        />
      </label>
      <PhotoField label={item?.photo ? "Another photo" : "Photo"} longestSide={640} />
      {item?.photo && (
        <label className="tick">
          <input type="checkbox" name="noPhoto" /> Remove the photo
        </label>
      )}
      <div className="turns">
        <button className={item && "plain"}>{item ? "Save" : "Add"}</button>
        {item && (
          <button className="plain" name="do" value="remove">
            Remove
          </button>
        )}
      </div>
    </ResultForm>
  );
}
