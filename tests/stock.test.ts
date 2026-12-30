import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { charges, ingredients, orderItems, orders, stockMoves } from "@/db/schema";
import { amountText, readAmount, withPacks } from "@/lib/amounts";
import { cancelLine, moveOrder, placeOrder, placeVillaOrder, readMenu, readOrders, undoOrder } from "@/lib/orders";
import {
  enterStock,
  isVillaOrder,
  isLow,
  readIngredients,
  readMoves,
  readPortions,
  readRecipes,
  readMade,
  readOrderUse,
  readUsed,
  removeIngredient,
  saveIngredient,
  saveRecipe,
  type Place,
} from "@/lib/stock";
import { openTable, openTables, readTable } from "@/lib/tables";

const NOW = new Date("2027-01-31T06:00:00Z");
const LATER = new Date("2027-01-31T07:00:00Z");
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let sandwich: number;
let beer: number;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  const menu = await readMenu(db);
  sandwich = menu.find((m) => m.name === "Club sandwich")!.id;
  beer = menu.find((m) => m.name === "Local beer")!.id;
  await openTable(db, "t1", "5", NOW);
}, 30_000);
afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  // Everything back to the examples.
  await db.batch([
    db.delete(orderItems),
    db.delete(orders),
    db.delete(charges),
    db.delete(stockMoves).where(eq(stockMoves.kind, "order")),
    db.delete(stockMoves).where(eq(stockMoves.kind, "back")),
    db.delete(stockMoves).where(eq(stockMoves.kind, "waste")),
    db.delete(stockMoves).where(eq(stockMoves.kind, "used")),
    db.delete(stockMoves).where(eq(stockMoves.kind, "delivery")),
  ]);
  // A delivery of nothing adds every row up again.
  for (const place of ["hotel", "villa"] as const) {
    const all = await readIngredients(db, place);
    await enterStock(db, place, "delivery", all.map(({ id }) => ({ id, amount: 0 })), by("reset"), NOW);
  }
});

const by = (ref: string, note = "") => ({ who: "W", note, ref });
const stockOf = async (name: string, place: Place = "hotel") =>
  (await readIngredients(db, place)).find((i) => i.name === name)!.stock / 1000;
const idOf = async (name: string, place: Place = "hotel") =>
  (await readIngredients(db, place)).find((i) => i.name === name)!.id;
const order = (id: string, now = NOW) =>
  placeOrder(
    db,
    { id, bookingId: "t1", room: "Outside guest", place: "Table 5", note: "", who: "W" },
    1,
    [
      { item: sandwich, name: "Club sandwich", kind: "food", cents: 1200, lkr: 360000, count: 2 },
      { item: beer, name: "Local beer", kind: "drinks", cents: 500, lkr: 150000, count: 1 },
    ],
    now,
  );

describe("stock", () => {
  it("starts with examples: a recipe for everything on the menu, in both places", async () => {
    const menu = await readMenu(db);
    expect(menu.length).toBe(16);
    const recipes = await readRecipes(db, "hotel");
    for (const item of menu) expect(recipes.get(item.id), item.name).toBeTruthy();
    expect((await readRecipes(db, "villa")).size).toBeGreaterThan(10);
    expect((await readIngredients(db, "hotel")).some(isLow)).toBe(false);
  });

  it("takes an order out of the hotel’s stock once, and leaves the villa’s alone", async () => {
    const villa = await stockOf("Bread", "villa");
    expect(await Promise.all([order("o1"), order("o1"), order("o1", LATER)])).toEqual([true, true, true]);
    expect(await stockOf("Bread")).toBe(90);
    expect(await stockOf("Bacon")).toBe(1920);
    expect(await stockOf("Local beer (bottles)")).toBe(71);
    expect(await stockOf("Bread", "villa")).toBe(villa);
    expect((await readUsed(db, NOW)).get(await idOf("Bread"))).toEqual({ today: 6000, week: 6000 });
  });

  it("brings a cancelled line back, once", async () => {
    await order("o1");
    await order("o10");
    await Promise.all([cancelLine(db, "o1", 0, "W", LATER), cancelLine(db, "o1", 0, "W", LATER)]);
    expect(await stockOf("Bread")).toBe(90);
    expect(await stockOf("Local beer (bottles)")).toBe(70);
    expect(await undoOrder(db, "o1", "W")).toBe(1);
    expect(await stockOf("Local beer (bottles)")).toBe(71);
  });

  it("counts what was made and then cancelled as waste", async () => {
    await order("o1");
    await moveOrder(db, "o1", [0], "ready");
    await cancelLine(db, "o1", 0, "W", LATER);
    await cancelLine(db, "o1", 0, "W", LATER);
    expect(await stockOf("Bread")).toBe(90);
    const waste = (await readMoves(db, "hotel")).filter((m) => m.move.kind === "waste");
    expect(waste.find((m) => m.name === "Bread")!.move).toMatchObject({
      amount: -6000,
      note: "Club sandwich",
    });
    expect((await readUsed(db, NOW)).get(await idOf("Bread"))?.week).toBe(0);
  });

  it("still takes orders when there is not enough, and says so", async () => {
    const [bacon] = [await idOf("Bacon")];
    await enterStock(db, "hotel", "waste", [{ id: bacon, amount: 1_950_000 }], by("w"), NOW);
    expect((await readPortions(db)).get(sandwich)).toBe(1);
    expect(await order("o1")).toBe(true);
    expect(await stockOf("Bacon")).toBe(-30);
    expect((await readPortions(db)).get(sandwich)).toBe(0);
    expect((await readIngredients(db, "hotel")).filter(isLow).map((i) => i.name)).toEqual(["Bacon"]);
  });

  it("writes down deliveries and counts once, only in their own place", async () => {
    const gin = await idOf("Gin");
    const twice = () =>
      enterStock(db, "hotel", "delivery", [{ id: gin, amount: 1_400_000 }], by("d1", "Shop"), NOW);
    expect(await twice()).toEqual([{ name: "Gin", unit: "ml", amount: 1_400_000 }]);
    expect(await twice()).toEqual([]);
    expect(await stockOf("Gin")).toBe(4200);
    const counted = await enterStock(db, "hotel", "count", [{ id: gin, amount: 4_080_000 }], by("c1"), NOW);
    expect(counted).toEqual([{ name: "Gin", unit: "ml", amount: -120_000 }]);
    expect(await stockOf("Gin")).toBe(4080);
    expect(await enterStock(db, "villa", "count", [{ id: gin, amount: 0 }], by("c2"), NOW)).toEqual([]);
    expect(await stockOf("Gin")).toBe(4080);
    await db.delete(stockMoves).where(eq(stockMoves.ref, "c1"));
  });

  it("takes what villa guests ordered out of the villa’s stock, once, without a bill", async () => {
    const bread = await stockOf("Bread");
    const send = (id: string, now = NOW) =>
      placeVillaOrder(
        db,
        { id, note: "", who: "W" },
        [{ item: sandwich, name: "Club sandwich", kind: "food", cents: 1200, lkr: 360000, count: 2 }],
        now,
      );
    expect(await Promise.all([send("v1"), send("v1", LATER)])).toEqual([true, true]);
    expect(await send("v2")).toBe(true);
    expect(await stockOf("Bread", "villa")).toBe(4);
    expect(await stockOf("Bread")).toBe(bread);
    expect(await db.select().from(charges)).toEqual([]);
    expect((await openTables(db)).map((t) => t.id)).not.toContain("villa");
    expect(await readTable(db, "villa")).toBeNull();
    // The hotel's kitchen has nothing to do with it.
    expect(await readOrders(db, LATER)).toEqual({ open: [], done: [] });
    expect(await readMade(db, "villa", LATER)).toMatchObject([{ name: "Club sandwich", today: 4 }]);
    expect(await isVillaOrder(db, "v2")).toBe(true);

    // It was only typed wrong, so it is no waste.
    expect(await cancelLine(db, "v2", 0, "W", LATER)).toBe(true);
    await cancelLine(db, "v2", 0, "W", LATER);
    expect(await stockOf("Bread", "villa")).toBe(10);
    expect((await readMoves(db, "villa")).filter((m) => m.move.kind === "waste")).toEqual([]);
    await order("o1");
    expect(await isVillaOrder(db, "o1")).toBe(false);
  });

  it("shows what orders made and used, and what had no recipe", async () => {
    const YESTERDAY = new Date(NOW.getTime() - 24 * 3600_000);
    await order("o0", YESTERDAY);
    await order("o1");
    await cancelLine(db, "o1", 1, "W", LATER);
    const water = [{ item: 999, name: "Water", kind: "drinks" as const, cents: 100, lkr: 30000, count: 1 }];
    const to = { id: "o2", bookingId: "t1", room: "Outside guest", place: "Table 5", note: "", who: "W" };
    expect(await placeOrder(db, to, 1, water, LATER)).toBe(true);
    expect(await readMade(db, "hotel", LATER)).toEqual([
      { name: "Club sandwich", kind: "food", today: 2, week: 4 },
      { name: "Local beer", kind: "drinks", today: 0, week: 1 },
      { name: "Water", kind: "drinks", today: 1, week: 1 },
    ]);
    const use = await readOrderUse(db, "hotel");
    expect(use.map((u) => [u.item.name, u.taken.length])).toEqual([
      ["Water", 0],
      ["Club sandwich", 8],
      ["Local beer", 1],
      ["Club sandwich", 8],
      ["Local beer", 1],
    ]);
    expect(await readMade(db, "villa", LATER)).toEqual([]);
  });

  it("changes a recipe in one place, from the next order on", async () => {
    const bread = await idOf("Bread");
    const before = (await readRecipes(db, "villa")).get(sandwich);
    const old = (await readRecipes(db, "hotel")).get(sandwich)!;
    await order("o1");
    // The villa's bread is not the hotel's, and the same twice is added up.
    await saveRecipe(db, "hotel", sandwich, [
      { id: bread, amount: 1000 },
      { id: bread, amount: 1000 },
      { id: await idOf("Bread", "villa"), amount: 9000 },
    ]);
    expect((await readRecipes(db, "hotel")).get(sandwich)).toMatchObject([{ name: "Bread", amount: 2000 }]);
    expect((await readRecipes(db, "villa")).get(sandwich)).toEqual(before);
    await cancelLine(db, "o1", 0, "W", LATER);
    expect(await stockOf("Bread")).toBe(96);
    await saveRecipe(db, "hotel", sandwich, old);
  });

  it("keeps an ingredient that is in a recipe, and two of the same name apart", async () => {
    const tea = { name: "Tea", kind: "drinks", unit: "g", pack: "", packSize: 0, low: 0 } as const;
    expect(await saveIngredient(db, "hotel", null, tea)).toBe(true);
    expect(await saveIngredient(db, "hotel", null, { ...tea, name: "tea" })).toBe(false);
    expect(await saveIngredient(db, "villa", null, tea)).toBe(true);
    expect(await removeIngredient(db, "hotel", await idOf("Bread"))).toEqual(["Club sandwich", "Avocado toast"]);
    expect(await removeIngredient(db, "hotel", await idOf("Tea"))).toEqual([]);
    expect((await readIngredients(db, "hotel")).some((i) => i.name === "Tea")).toBe(false);
    await db.delete(ingredients).where(eq(ingredients.name, "Tea"));
  });
});

describe("amounts", () => {
  it("reads what people type, and writes it short", () => {
    expect(["1,500", "0.25", ".5", "", "12."].map(readAmount)).toEqual([1_500_000, 250, 500, 0, 12_000]);
    expect(["1,5", "-2", "two", "1.2345", "1,50"].map(readAmount)).toEqual([null, null, null, null, null]);
    expect(amountText(1_500_000, "g")).toBe("1.5 kg");
    expect(amountText(-120_000, "ml")).toBe("-120 ml");
    expect(amountText(250, "piece")).toBe("0.25");
    expect(withPacks(2_100_000, { unit: "ml", pack: "bottle", packSize: 700_000 })).toBe("2.1 l (3 × bottle)");
  });
});
