import "server-only";
import { and, asc, desc, eq, getTableColumns, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, ingredients, menuItems, optionRecipes, orderItems, orders, recipeLines, stockMoves } from "@/db/schema";
import { VILLA } from "./availability";
import { todayInSriLanka } from "./dates";
import { readStepsOf } from "./order-steps";

/** The stock of the hotel and of the villa, each on its own. See `stock_moves` for how it adds up. */

export const PLACES = { hotel: "Hotel stock", villa: "Villa stock" } as const;
export type Place = keyof typeof PLACES;
/** `counted` is false until someone enters how much there is. Before that we warn about nothing. */
export type Ingredient = typeof ingredients.$inferSelect & { counted: boolean };
export type Move = typeof stockMoves.$inferSelect;
/** What staff enter by hand. */
export type Job = "delivery" | "waste" | "count";

const DAY = 24 * 3600_000;

/** Brings the stock in line with its rows, for whatever `which` moved. Goes in the same batch. */
const addUp = (db: Db, which: ReturnType<typeof sql>) =>
  db
    .update(ingredients)
    .set({
      stock: sql`(select coalesce(sum(m.amount), 0) from ${stockMoves} as m where m.ingredient_id = ${ingredients}.id)`,
    })
    .where(sql`${ingredients.id} in (select ingredient_id from ${stockMoves} where ${which})`);

/** The rows of all lines of one order. A ref is "order:line", and ";" comes right after ":". */
const ofOrder = (orderId: string) => sql`ref >= ${`${orderId}:`} and ref < ${`${orderId};`}`;

// ---------------------------------------------------------------- orders

/** What an order takes out of the stock of its place, if `when` holds. For the batch that places it. */
export const takeForOrder = (
  db: Db,
  place: Place,
  orderId: string,
  items: string,
  who: string,
  when: ReturnType<typeof sql>,
  now: Date,
) =>
  [
    db
      .insert(stockMoves)
      .select(
        sql`select null, r.ingredient_id, ${now.getTime()}, ${who}, 'order',
          -sum(r.amount) * (l.value ->> 'count'), l.value ->> 'name', ${orderId} || ':' || (l.value ->> 'line')
          from json_each(${items}) as l
          join (
            select menu_item_id, null as option, ingredient_id, amount from ${recipeLines}
            union all select menu_item_id, option, ingredient_id, amount from ${optionRecipes}
          ) as r on r.menu_item_id = l.value ->> 'item' and (r.option is null
            or exists (select 1 from json_each(l.value, '$.options') as o where o.value = r.option))
          join ${ingredients} as i on i.id = r.ingredient_id and i.property_id = ${place} and i.active
          where ${when} group by l.key, r.ingredient_id`,
      )
      .onConflictDoNothing(),
    addUp(db, ofOrder(orderId)),
  ] as const;

/**
 * Brings back what a line took out, if `when` holds. What was made already goes out again as
 * waste. For the batch that cancels it, before its status changes.
 */
export const bringBack = (
  db: Db,
  orderId: string,
  line: number,
  who: string,
  when: ReturnType<typeof sql>,
  now: Date,
) => {
  const ref = `${orderId}:${line}`;
  const isMade = sql`exists (select 1 from ${orderItems} where ${orderItems.orderId} = ${orderId}
    and ${orderItems.line} = ${line} and ${orderItems.status} in ('ready', 'served'))`;
  const row = (kind: "back" | "waste", amount: ReturnType<typeof sql>, and: ReturnType<typeof sql>) =>
    db
      .insert(stockMoves)
      .select(
        sql`select null, m.ingredient_id, ${now.getTime()}, ${who}, ${kind}, ${amount}, m.note, m.ref
          from ${stockMoves} as m where m.ref = ${ref} and m.kind = 'order' and ${when} and ${and}`,
      )
      .onConflictDoNothing();
  return [
    row("back", sql`-m.amount`, sql`true`),
    row("waste", sql`m.amount`, isMade),
    addUp(db, sql`ref = ${ref}`),
  ] as const;
};

/** Whether anyone has entered how much of it there is, as a condition. */
const isCounted = sql<number>`exists (select 1 from ${stockMoves} as m
  where m.ingredient_id = ${ingredients}.id and m.kind in ('count', 'delivery'))`;

/**
 * How many of each thing on the menu the stock is enough for. What has no recipe, or needs
 * something that nobody has counted yet, isn't in there.
 */
export async function readPortions(db: Db, place: Place = "hotel"): Promise<Map<number, number>> {
  const rows = await db
    .select({
      id: recipeLines.menuItemId,
      left: sql<number>`max(min(${ingredients.stock} / ${recipeLines.amount}), 0)`,
    })
    .from(recipeLines)
    .innerJoin(ingredients, eq(ingredients.id, recipeLines.ingredientId))
    .where(and(eq(ingredients.propertyId, place), eq(ingredients.active, true)))
    .groupBy(recipeLines.menuItemId)
    .having(sql`min(${isCounted}) = 1`);
  return new Map(rows.map((r) => [r.id, r.left]));
}

// ---------------------------------------------------------------- by hand

type Entry = { id: number; amount: number };
type Entered = { name: string; unit: Ingredient["unit"]; amount: number };

/**
 * Writes down what came in, what was thrown away, or what is really there. Returns how much
 * each one changed. Sending the same `ref` again changes nothing.
 */
export async function enterStock(
  db: Db,
  place: Place,
  job: Job,
  entries: Entry[],
  by: { who: string; note: string; ref: string },
  now = new Date(),
): Promise<Entered[]> {
  const amount = {
    delivery: sql`(value ->> 'amount')`,
    waste: sql`-(value ->> 'amount')`,
    count: sql`(value ->> 'amount') - i.stock`,
  }[job];
  const [moved] = await db.batch([
    db
      .insert(stockMoves)
      .select(
        sql`select null, i.id, ${now.getTime()}, ${by.who}, ${job}, ${amount}, ${by.note}, ${by.ref}
          from json_each(${JSON.stringify(entries)})
          join ${ingredients} as i on i.id = value ->> 'id' and i.property_id = ${place} and i.active
          where true`,
      )
      .onConflictDoNothing()
      .returning({ id: stockMoves.ingredientId, amount: stockMoves.amount }),
    addUp(db, sql`ref = ${by.ref}`),
  ]);
  const all = await readIngredients(db, place);
  return all.flatMap(({ id, name, unit }) => {
    const move = moved.find((m) => m.id === id);
    return move ? [{ name, unit, amount: move.amount }] : [];
  });
}

// ---------------------------------------------------------------- reading

export const readIngredients = (db: Db, place: Place): Promise<Ingredient[]> =>
  db
    .select({ ...getTableColumns(ingredients), counted: isCounted.mapWith(Boolean) })
    .from(ingredients)
    .where(and(eq(ingredients.propertyId, place), eq(ingredients.active, true)))
    .orderBy(desc(ingredients.kind), asc(sql`lower(${ingredients.name})`));

export const isLow = (i: Ingredient) => i.counted && (i.stock < i.low || i.stock < 0);

const midnight = (now: Date) => new Date(`${todayInSriLanka(now)}T00:00:00+05:30`).getTime();

/** How much of each was used today and in the last seven days, waste left out. */
export async function readUsed(db: Db, now = new Date()) {
  const rows = await db
    .select({
      id: stockMoves.ingredientId,
      today: sql<number>`-sum(case when ${stockMoves.at} >= ${midnight(now)} then ${stockMoves.amount} else 0 end)`,
      week: sql<number>`-sum(${stockMoves.amount})`,
    })
    .from(stockMoves)
    .where(
      and(
        inArray(stockMoves.kind, ["order", "back", "used"]),
        sql`${stockMoves.at} >= ${now.getTime() - 7 * DAY}`,
      ),
    )
    .groupBy(stockMoves.ingredientId);
  // What was brought back to go out as waste is not used either, so this may be 0.
  return new Map(rows.map(({ id, ...used }) => [id, used]));
}

/** Orders on a tab of the villa, or all others. */
const from = (place: Place) =>
  sql`${orders.bookingId} ${sql.raw(place === "villa" ? "in" : "not in")}
    (select ${bookings.id} from ${bookings} where ${bookings.roomTypeId} = ${VILLA})`;

/** Dishes and drinks that were ordered and not cancelled, today and in the last seven days. */
export const readMade = (db: Db, place: Place, now = new Date()) =>
  db
    .select({
      name: orderItems.name,
      kind: orderItems.kind,
      today: sql<number>`sum(case when ${orders.at} >= ${midnight(now)} then ${orderItems.count} else 0 end)`,
      week: sql<number>`sum(${orderItems.count})`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        from(place),
        ne(orderItems.status, "cancelled"),
        sql`${orders.at} >= ${now.getTime() - 7 * DAY}`,
      ),
    )
    .groupBy(orderItems.name, orderItems.kind)
    .orderBy(desc(sql`sum(${orderItems.count})`), asc(orderItems.name));

/** The latest orders, line by line, with what each took out of the stock. */
export async function readOrderUse(db: Db, place: Place) {
  const lines = await db
    .select({ order: orders, item: orderItems })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(from(place))
    .orderBy(desc(orders.at), asc(orders.id), asc(orderItems.line))
    .limit(40);
  const refs = lines.map(({ item }) => `${item.orderId}:${item.line}`);
  const taken = await db
    .select({ ref: stockMoves.ref, name: ingredients.name, unit: ingredients.unit, amount: stockMoves.amount })
    .from(stockMoves)
    .innerJoin(ingredients, eq(ingredients.id, stockMoves.ingredientId))
    .where(
      and(
        sql`${stockMoves.ref} in (select value from json_each(${JSON.stringify(refs)}))`,
        eq(stockMoves.kind, "order"),
      ),
    )
    .orderBy(asc(ingredients.name));
  const steps = await readStepsOf(db, [...new Set(lines.map(({ order }) => order.id))]);
  return lines.map((line, n) => ({
    ...line,
    steps: steps.get(refs[n]) ?? [],
    taken: taken.filter((t) => t.ref === refs[n]),
  }));
}

/** What staff entered, and what was made for nothing, the latest first. */
export const readMoves = (db: Db, place: Place) =>
  db
    .select({ move: stockMoves, name: ingredients.name, unit: ingredients.unit })
    .from(stockMoves)
    .innerJoin(ingredients, eq(ingredients.id, stockMoves.ingredientId))
    .where(
      and(
        eq(ingredients.propertyId, place),
        inArray(stockMoves.kind, ["used", "delivery", "waste", "count"]),
      ),
    )
    .orderBy(desc(stockMoves.at), asc(stockMoves.id))
    .limit(150);

export type RecipeLine = { id: number; name: string; unit: Ingredient["unit"]; amount: number };

/** What goes in, by the number of the thing on the menu. */
export async function readRecipes(db: Db, place: Place): Promise<Map<number, RecipeLine[]>> {
  const rows = await db
    .select({
      item: recipeLines.menuItemId,
      id: ingredients.id,
      name: ingredients.name,
      unit: ingredients.unit,
      amount: recipeLines.amount,
    })
    .from(recipeLines)
    .innerJoin(ingredients, eq(ingredients.id, recipeLines.ingredientId))
    .where(and(eq(ingredients.propertyId, place), eq(ingredients.active, true)))
    .orderBy(asc(sql`lower(${ingredients.name})`));
  const recipes = new Map<number, RecipeLine[]>();
  for (const { item, ...line } of rows) recipes.set(item, [...(recipes.get(item) ?? []), line]);
  return recipes;
}

// ---------------------------------------------------------------- changing

/** Replaces a recipe in one place. The other place keeps its own. Earlier orders stay as they are. */
export async function saveRecipe(db: Db, place: Place, item: number, lines: Entry[]) {
  const here = sql`(select id from ${ingredients} where property_id = ${place})`;
  await db.batch([
    db
      .delete(recipeLines)
      .where(and(eq(recipeLines.menuItemId, item), sql`${recipeLines.ingredientId} in ${here}`)),
    db.insert(recipeLines).select(
      sql`select ${item}, value ->> 'id', sum(value ->> 'amount') from json_each(${JSON.stringify(lines)})
        where value ->> 'id' in ${here} group by value ->> 'id'`,
    ),
    db.update(menuItems).set({ recipeGuess: false }).where(eq(menuItems.id, item)),
  ]);
}

/** What each choice of a dish adds, by the number of the dish and the name of the choice. */
export async function readOptionRecipes(db: Db, place: Place) {
  const rows = await db
    .select({
      item: optionRecipes.menuItemId,
      option: optionRecipes.option,
      id: ingredients.id,
      name: ingredients.name,
      unit: ingredients.unit,
      amount: optionRecipes.amount,
    })
    .from(optionRecipes)
    .innerJoin(ingredients, eq(ingredients.id, optionRecipes.ingredientId))
    .where(and(eq(ingredients.propertyId, place), eq(ingredients.active, true)));
  return (item: number, option: string): RecipeLine[] =>
    rows.filter((r) => r.item === item && r.option === option);
}

export async function saveOptionRecipe(db: Db, item: number, option: string, lines: Entry[]) {
  await db.batch([
    db
      .delete(optionRecipes)
      .where(and(eq(optionRecipes.menuItemId, item), eq(optionRecipes.option, option))),
    db.insert(optionRecipes).select(
      sql`select ${item}, ${option}, value ->> 'id', sum(value ->> 'amount')
        from json_each(${JSON.stringify(lines)}) where true group by value ->> 'id'`,
    ),
  ]);
}

type NewIngredient = Pick<Ingredient, "name" | "kind" | "unit" | "pack" | "packSize" | "low">;

/** Adds or changes an ingredient. The unit of an old one stays. False if the name is taken. */
export async function saveIngredient(db: Db, place: Place, id: number | null, i: NewIngredient) {
  const [same] = await db
    .select({ id: ingredients.id })
    .from(ingredients)
    .where(
      and(
        eq(ingredients.propertyId, place),
        eq(ingredients.active, true),
        sql`lower(${ingredients.name}) = lower(${i.name})`,
        ne(ingredients.id, id ?? 0),
      ),
    );
  if (same) return false;
  if (id) {
    const { name, kind, pack, packSize, low } = i;
    await db
      .update(ingredients)
      .set({ name, kind, pack, packSize, low })
      .where(and(eq(ingredients.id, id), eq(ingredients.propertyId, place)));
  } else await db.insert(ingredients).values({ ...i, propertyId: place });
  return true;
}

/** Takes an ingredient off the list. Returns what still needs it, and then it stays. */
export async function removeIngredient(db: Db, place: Place, id: number): Promise<string[]> {
  const [dishes, choices] = await db.batch([
    db
      .select({ name: menuItems.name })
      .from(recipeLines)
      .innerJoin(menuItems, eq(menuItems.id, recipeLines.menuItemId))
      .where(and(eq(recipeLines.ingredientId, id), eq(menuItems.active, true))),
    db
      .select({ name: menuItems.name })
      .from(optionRecipes)
      .innerJoin(menuItems, eq(menuItems.id, optionRecipes.menuItemId))
      .where(and(eq(optionRecipes.ingredientId, id), eq(menuItems.active, true))),
  ]);
  const uses = [...dishes, ...choices];
  if (uses.length === 0) {
    await db
      .update(ingredients)
      .set({ active: false })
      .where(and(eq(ingredients.id, id), eq(ingredients.propertyId, place)));
  }
  return uses.map((u) => u.name);
}
