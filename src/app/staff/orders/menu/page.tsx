import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { markSoldOut, saveMenuItem } from "../../order-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { MakePhotos } from "@/components/staff/make-photos";
import { MenuPhoto } from "@/components/staff/menu-photo";
import { NoRate } from "@/components/staff/no-rate";
import { PhotoField } from "@/components/staff/photo-field";
import { ResultForm } from "@/components/staff/result-form";
import { Left } from "@/components/stock/left";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { listText, optionsOf } from "@/lib/dish";
import { readMenu, type MenuItem } from "@/lib/orders";
import { readPortions, type Place } from "@/lib/stock";
import { money } from "@/lib/rates";
import { fromRupees, rupees } from "@/lib/rupees";
import { isFirst, localMoney } from "@/lib/place";

export const metadata: Metadata = { title: "Menu" };

/** The menu of the hotel, or of the villa with `?menu=villa`. */
export default async function MenuPage({ searchParams }: PageProps<"/staff/orders/menu">) {
  const who = await requireStaff("orders");
  const mayChange = who.can.includes("menu");
  const place = z
    .enum(["hotel", "villa"])
    .catch("hotel")
    .parse((await searchParams).menu);
  const db = getDb();
  const [menu, { rupees: rate }, portions] = await Promise.all([
    readMenu(db, place),
    readSettings(db),
    readPortions(db, place),
  ]);
  const withoutPhoto = menu.filter((item) => !item.photo);
  const both = (lkr: number) =>
    rate ? `${rupees(lkr)} (${money(fromRupees(lkr, rate), "usd")})` : rupees(lkr);

  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head title="Menu" about={`What guests can order.${isFirst() ? " The hotel and the villa each have their own." : ""}`}>
          {who.can.includes(`${place}-stock`) && (
            <Link href={`/staff/stock/${place}/recipes`} className="as-button plain">
              Recipes
            </Link>
          )}
          {mayChange && place === "hotel" && (
            <Link href="/staff/orders/setup" className="as-button plain">
              Tables, happy hour and phones
            </Link>
          )}
          <Link href="/staff/orders" className="as-button plain">
            Back to the orders
          </Link>
        </Head>
        {isFirst() && (
          <Tabs
            label="Which menu"
            tabs={[
              { href: "/staff/orders/menu", name: "Hotel", here: place === "hotel" },
              { href: "/staff/orders/menu?menu=villa", name: "Villa", here: place === "villa" },
            ]}
          />
        )}
        {!rate && <NoRate />}
        {mayChange && (
          <section className="card">
            <h2>Photos</h2>
            <p>
              {withoutPhoto.length
                ? `${withoutPhoto.length} of ${menu.length} have no photo. AI can make them, one after the other. Keep this page open until it is done.`
                : "Everything has a photo."}{" "}
              An AI photo shows only roughly what guests get, so replace it with a real one when you
              can.
            </p>
            <MakePhotos
              items={withoutPhoto.map(({ id, name }) => ({ id, name }))}
              label={`Make ${withoutPhoto.length} photos with AI`}
            />
          </section>
        )}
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
                      {optionsOf(item.choices).length > 0 && (
                        <>
                          <br />
                          <small>
                            {[...item.choices.one, item.choices.extra]
                              .filter((list) => list.length > 0)
                              .map(listText)
                              .join(". ")}
                          </small>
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
                        <ItemForm key={item.photo} place={place} item={item} />
                        <MakePhotos
                          items={[{ id: item.id, name: item.name }]}
                          label={item.photo ? "Make another photo with AI" : "Make a photo with AI"}
                        />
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
            <h2>Add to the {place}’s menu</h2>
            <ItemForm key={`${place}${menu.length}`} place={place} />
          </section>
        )}
      </main>
    </>
  );
}

function ItemForm({ place, item }: { place: Place; item?: MenuItem }) {
  return (
    <ResultForm action={saveMenuItem} className="row">
      <input type="hidden" name="menu" value={place} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <label>
        Name
        <input name="name" required maxLength={80} defaultValue={item?.name} />
      </label>
      <label>
        Description
        <input name="about" maxLength={300} defaultValue={item?.about} />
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
        Price in {localMoney()}, taxes included
        <input
          name="lkr"
          inputMode="decimal"
          required
          defaultValue={item ? item.lkr / 100 : undefined}
        />
      </label>
      <label>
        What an AI photo shows
        <input
          name="photoIdea"
          maxLength={300}
          defaultValue={item?.photoIdea}
          placeholder="Empty for the name and description"
        />
      </label>
      <details open={!!item && optionsOf(item.choices).length > 0} className="wide">
        <summary>Sizes and extras</summary>
        <label>
          Guests choose one, each choice on its own line. The number is added to the price
          <textarea
            name="one"
            rows={2}
            maxLength={600}
            placeholder={"Small, Large +500\nCow’s milk, Oat milk +200"}
            defaultValue={item?.choices.one.map(listText).join("\n")}
          />
        </label>
        <label>
          Guests can add
          <input
            name="extra"
            maxLength={600}
            placeholder="Egg +250, Cheese +300"
            defaultValue={item && listText(item.choices.extra)}
            autoComplete="off"
          />
        </label>
      </details>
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
