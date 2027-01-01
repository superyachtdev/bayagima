"use server";

import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { W } from "@/components/simple/words";
import { amountText, readAmount } from "@/lib/amounts";
import { readMenu } from "@/lib/orders";
import { optionsOf } from "@/lib/dish";
import { log, type StaffMember } from "@/lib/staff";
import {
  enterStock,
  PLACES,
  readIngredients,
  removeIngredient,
  saveIngredient,
  saveOptionRecipe,
  saveRecipe,
  type Place,
} from "@/lib/stock";

/** The stock of the hotel and the villa. Each needs its own permission. */

const text = (max: number) => z.string().trim().max(max).default("");
const PlaceName = z.enum(["hotel", "villa"]);

async function requirePlace(form: FormData): Promise<{ who: StaffMember; place: Place }> {
  const place = PlaceName.parse(form.get("place"));
  return { who: await requireStaff(`${place}-stock`), place };
}

const DID = {
  delivery: "Added to",
  waste: "Wrote down waste from",
  count: "Counted",
};

/** A delivery, waste, or a check of what is really there. */
export async function saveStock(_: Result, form: FormData): Promise<Result> {
  const { who, place } = await requirePlace(form);
  const input = z
    .object({
      job: z.enum(["delivery", "waste", "count"]),
      ref: z.uuid(),
      note: text(200),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("That didn’t work. Please try again.");
  const { job, ref, note } = input.data;
  const db = getDb();

  const entries: { id: number; amount: number }[] = [];
  for (const i of await readIngredients(db, place)) {
    const packs = String(form.get(`packs-${i.id}`) ?? "").trim();
    const loose = String(form.get(`loose-${i.id}`) ?? "").trim();
    // Nothing typed is not the same as counting 0.
    if (!packs && !loose) continue;
    const [a, b] = [readAmount(packs), readAmount(loose)];
    if (a === null || b === null) return no(`Please check the amount of ${i.name}.`);
    const amount = Math.round((a * i.packSize) / 1000) + b;
    if (amount > 0 || job === "count") entries.push({ id: i.id, amount });
  }
  if (entries.length === 0) return no("Please fill in at least one.");

  const moved = await enterStock(db, place, job, entries, {
    who: who.name,
    note,
    ref,
  });
  if (moved.length === 0) return no("That was saved already.");
  const list = moved.map((m) => `${m.name} ${amountText(Math.abs(m.amount), m.unit)}`).join(", ");
  if (job !== "count") {
    await log(db, who, `${DID[job]} the ${place}’s stock: ${note && `${note}. `}${list}`.slice(0, 900));
    return yes(`Saved: ${list}.`);
  }
  const off = moved.filter((m) => m.amount !== 0);
  await log(db, who, `Counted ${moved.length} in the ${place}’s stock, ${off.length} were different`);
  if (off.length === 0) return yes("Saved. Everything was as expected.");
  const differences = off.map(
    (m) => {
      const what = `${m.name}, ${amountText(Math.abs(m.amount), m.unit)}`;
      return m.amount < 0 ? W.lessThanExpected(what) : W.moreThanExpected(what);
    },
  );
  return yes(`Saved. Different from what we expected: ${differences.join("; ")}.`);
}

export async function changeIngredient(_: Result, form: FormData): Promise<Result> {
  await requireStaff("recipes");
  const { who, place } = await requirePlace(form);
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    const uses = await removeIngredient(db, place, id.data);
    if (uses.length > 0) return no(`It is still in the recipe of ${uses.join(", ")}.`);
    await log(db, who, `Took an ingredient off the list, ${PLACES[place]}`);
    return yes("Removed.");
  }
  const input = z
    .object({
      name: text(80).pipe(z.string().min(1)),
      kind: z.enum(["food", "drinks"]),
      unit: z.enum(["g", "ml", "piece"]),
      pack: text(40),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name.");
  const packSize = readAmount(String(form.get("packSize") ?? ""));
  const low = readAmount(String(form.get("low") ?? ""));
  if (packSize === null || low === null) return no("Please check the amounts.");
  if (!!input.data.pack !== packSize > 0) {
    return no("For a pack, fill in both what it is called and how much is in it.");
  }
  const saved = { ...input.data, packSize, low };
  if (!(await saveIngredient(db, place, id.success ? id.data : null, saved))) {
    return no("There is one with that name already.");
  }
  await log(db, who, `${id.success ? "Changed" : "Added"} ${saved.name}, ${PLACES[place]}`);
  return yes("Saved.");
}

export async function changeRecipe(_: Result, form: FormData): Promise<Result> {
  await requireStaff("recipes");
  const { who, place } = await requirePlace(form);
  const item = Id.safeParse(form.get("item"));
  if (!item.success) return no("That didn’t work. Please try again.");
  const db = getDb();
  const [menu, all] = await Promise.all([readMenu(db, place), readIngredients(db, place)]);
  const dish = menu.find((m) => m.id === item.data);
  if (!dish) return no("That is no longer on the menu.");
  const amounts = form.getAll("amount").map((typed) => readAmount(String(typed)));
  const lines = [];
  for (const [n, chosen] of form.getAll("ingredient").entries()) {
    if (!chosen) continue;
    const ingredient = all.find((i) => i.id === Number(chosen));
    if (!ingredient) return no("One of the ingredients is no longer on the list.");
    const amount = amounts[n];
    if (!amount) return no(`Please fill in how much ${ingredient.name}.`);
    lines.push({ id: ingredient.id, amount });
  }
  const option = String(form.get("option") ?? "");
  if (option) {
    if (!optionsOf(dish.choices).some((o) => o.name === option)) {
      return no("That choice is no longer on the menu.");
    }
    await saveOptionRecipe(db, dish.id, option, lines);
  } else await saveRecipe(db, place, dish.id, lines);
  const what = option ? `${dish.name}, ${option}` : dish.name;
  await log(db, who, `Changed the recipe of ${what}, ${PLACES[place]}`);
  return yes("Saved. It counts from the next order on.");
}
