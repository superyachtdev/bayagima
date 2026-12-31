import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { RecipeForm } from "@/components/stock/recipe-form";
import { getDb } from "@/db";
import { amountText } from "@/lib/amounts";
import { optionsOf } from "@/lib/dish";
import { readMenu } from "@/lib/orders";
import { isLow, PLACES, readIngredients, readOptionRecipes, readPortions, readRecipes } from "@/lib/stock";

export const metadata: Metadata = { title: "Recipes" };

/** What goes into each dish and drink, and how many the stock is enough for. */
export default async function RecipesPage({ params }: PageProps<"/staff/stock/[place]/recipes">) {
  const place = z.enum(["hotel", "villa"]).safeParse((await params).place);
  if (!place.success) notFound();
  const here = place.data;
  const who = await requireStaff(`${here}-stock`);
  const mayChange = who.can.includes("recipes");
  const db = getDb();
  const [menu, all, recipes, portions, added] = await Promise.all([
    readMenu(db, here),
    readIngredients(db, here),
    readRecipes(db, here),
    readPortions(db, here),
    readOptionRecipes(db, here),
  ]);
  const choices = all.map(({ id, name, unit }) => ({ id, name, unit }));
  const guesses = menu.filter((item) => item.recipeGuess).length;
  const page = `/staff/stock/${here}`;

  return (
    <>
      <Bar who={who} here={page} />
      <main>
        <Head title={PLACES[here]} about="What goes into one of each dish and drink on the menu.">
          {who.can.includes("menu") && (
            <Link href={`/staff/orders/menu?menu=${here}`} className="as-button plain">
              Change the menu
            </Link>
          )}
        </Head>
        <Tabs
          label="What to show"
          tabs={[
            { href: page, name: "Ingredients", here: false },
            { href: `${page}?show=orders`, name: "Made from orders", here: false },
            { href: `${page}?show=low`, name: "Shopping list", count: all.filter(isLow).length, here: false },
            { href: `${page}/recipes`, name: "Recipes", here: true },
            { href: `${page}?show=history`, name: "History", here: false },
          ]}
        />
        {guesses > 0 && (
          <p className="card">
            <b className="warn">
              {guesses} of {menu.length} recipes are estimates.
            </b>{" "}
            The chef should check each one. Press Change the recipe, correct the amounts, and save it,
            also when it was right already.
          </p>
        )}
        {(["food", "drinks"] as const).map((kind) => (
          <section key={kind} className="card">
            <h2>{kind === "food" ? "Food" : "Drinks"}</h2>
            <ul className="list">
              {menu
                .filter((item) => item.kind === kind)
                .map((item) => {
                  const lines = recipes.get(item.id) ?? [];
                  const left = portions.get(item.id);
                  return (
                    <li key={item.id}>
                      <span>
                        <b>{item.name}</b>
                        {item.recipeGuess && <b className="warn"> Estimate</b>}
                        <br />
                        {lines.length === 0 ? (
                          <span className="warn">No recipe yet, so it takes nothing out of the stock.</span>
                        ) : (
                          lines
                            .map((l) =>
                              l.unit === "piece"
                                ? `${amountText(l.amount, l.unit)} × ${l.name}`
                                : `${amountText(l.amount, l.unit)} ${l.name}`,
                            )
                            .join(", ")
                        )}
                      </span>
                      {left !== undefined && (
                        <span className={left <= 10 ? "warn" : undefined}>Enough for {left}</span>
                      )}
                      {mayChange && (
                        <details className="wide">
                          <summary>Change the recipe</summary>
                          <RecipeForm
                            place={here}
                            item={item.id}
                            dish={item.name}
                            lines={lines}
                            choices={choices}
                          />
                          {optionsOf(item.choices).map((option) => (
                            <details key={option.name}>
                              <summary>What “{option.name}” adds</summary>
                              <RecipeForm
                                place={here}
                                item={item.id}
                                dish={`${item.name}, ${option.name}`}
                                option={option.name}
                                lines={added(item.id, option.name)}
                                choices={choices}
                              />
                            </details>
                          ))}
                        </details>
                      )}
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}
