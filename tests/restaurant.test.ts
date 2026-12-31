import { migrate } from "drizzle-orm/d1/migrator";
import { eq } from "drizzle-orm";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db";
import { charges, ingredients, menuItems, orderItems, stockMoves } from "@/db/schema";
import { isHappy, menuNow, readChoices } from "@/lib/dish";
import { fillLines, readWanted } from "@/lib/order-lines";
import { placeOrder, readMenu } from "@/lib/orders";
import { finishPhoneOrder, readFromPhones, sendFromPhone } from "@/lib/phone-orders";
import { readIngredients, readPortions, removeIngredient, saveOptionRecipe } from "@/lib/stock";
import { openTable } from "@/lib/tables";
import { markPrinted, nextTicket } from "@/lib/tickets";

const NOW = new Date("2027-01-31T12:00:00Z"); // 17:30 on a Sunday in Sri Lanka
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let dish: number;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await openTable(db, "t1", "5", NOW);
  dish = (await readMenu(db)).find((m) => m.name === "Club sandwich")!.id;
  const choices = readChoices("Small, Large +1,500\nWhite, Brown", "Egg +250")!;
  await db.update(menuItems).set({ choices, lkr: 300000 }).where(eq(menuItems.id, dish));
}, 30_000);
afterAll(() => cloudflare.dispose());

const want = (one: string[], extra: string[] = [], count = 1) => ({ item: dish, count, note: "", one, extra });
const stock = async (id: number) =>
  (await db.select().from(ingredients).where(eq(ingredients.id, id)))[0].stock;

describe("choices", () => {
  it("reads what is typed, and refuses what the recipes couldn’t tell apart", () => {
    expect(readChoices("Small, Large +1,500", " Egg + 250 ")).toEqual({
      one: [[{ name: "Small", lkr: 0 }, { name: "Large", lkr: 150000 }]],
      extra: [{ name: "Egg", lkr: 25000 }],
    });
    expect(readChoices("", "")).toEqual({ one: [], extra: [] });
    expect(readChoices("Small", "")).toBeNull();
    expect(readChoices("Small, Large", "small +100")).toBeNull();
  });

  it("puts the choices on the bill, for the price on the menu", async () => {
    const menu = await readMenu(db);
    expect(fillLines(menu, [want(["Large", "Brown"], ["Egg"])], 300)).toMatchObject([
      { name: "Club sandwich (Large, Brown, Egg)", lkr: 475000, cents: 1583, options: ["Large", "Brown", "Egg"] },
    ]);
    // One missing, one that is gone, and one that was never there.
    expect(fillLines(menu, [want(["Large"])], 300)).toContain("just changed");
    expect(fillLines(menu, [want(["Huge", "Brown"])], 300)).toContain("just changed");
    expect(fillLines(menu, [{ ...want([]), item: 99999 }], 300)).toContain("just changed");
    expect(readWanted("[]")).toBeNull();
    expect(readWanted('[{"item":1,"count":-2}]')).toBeNull();
  });

  it("takes what a choice adds out of the stock, together with the recipe", async () => {
    const all = await readIngredients(db, "hotel");
    const [bread, butter] = [all.find((i) => i.name === "Bread")!.id, all.find((i) => i.name === "Butter")?.id ?? all.at(-1)!.id];
    await saveOptionRecipe(db, dish, "Large", [{ id: bread, amount: 2000 }]);
    await saveOptionRecipe(db, dish, "Egg", [{ id: butter, amount: 7000 }]);
    const before = [await stock(bread), await stock(butter)];
    const lines = fillLines(await readMenu(db), [want(["Large", "White"], [], 2), want(["Small", "White"], ["Egg"])], 300);
    if (typeof lines === "string") throw new Error(lines);
    const order = { id: "o1", bookingId: "t1", room: "Outside guest", place: "Table 5", note: "Quick", who: "W" };
    expect(await placeOrder(db, order, 1, lines, NOW)).toBe(true);
    const plain = (await db.select().from(stockMoves).where(eq(stockMoves.ref, "o1:1"))).find((m) => m.ingredientId === bread)!;
    expect(before[0] - (await stock(bread))).toBe(-plain.amount * 3 + 2 * 2000);
    expect((await db.select().from(stockMoves).where(eq(stockMoves.ref, "o1:1"))).find((m) => m.ingredientId === butter)!.amount).toBeLessThanOrEqual(-7000);
    expect(before[1] - (await stock(butter))).toBeGreaterThanOrEqual(7000);
    expect((await db.select().from(charges)).map((c) => c.what)).toContain("Club sandwich (Large, White) × 2");
    expect(await readPortions(db)).toBeTruthy();
    expect(await removeIngredient(db, "hotel", butter)).toContain("Club sandwich");
  });
});

describe("happy hour", () => {
  const s = { happyPercent: 25, happyFrom: "17:00", happyUntil: "19:00", happyDays: [0], happyFor: [] as string[] };
  it("follows the clock of Sri Lanka and takes the percentage off drinks", () => {
    expect(isHappy(s, NOW)).toBe(true);
    expect(isHappy(s, new Date("2027-01-31T13:30:00Z"))).toBe(false);
    expect(isHappy({ ...s, happyDays: [1] }, NOW)).toBe(false);
    expect(isHappy({ ...s, happyPercent: 0 }, NOW)).toBe(false);
    const menu = [{ kind: "drinks", category: "Beer", lkr: 99900 }, { kind: "food", category: "Snacks", lkr: 50000 }];
    expect(menuNow(menu, s, NOW).map((m) => m.lkr)).toEqual([74900, 50000]);
    expect(menuNow(menu, { ...s, happyFor: ["Snacks"] }, NOW).map((m) => m.lkr)).toEqual([99900, 37500]);
  });
});

describe("orders from phones", () => {
  it("wait for staff, once each, and no more than a few for a table", async () => {
    const send = (id: string) =>
      sendFromPhone(db, { id, table: "5", lines: [want(["Small", "White"])], note: "Hi" }, NOW);
    expect([await send("a"), await send("a"), await send("b"), await send("c"), await send("d")]).toEqual([
      true, true, true, true, false,
    ]);
    const waiting = await readFromPhones(db);
    expect(waiting.map((o) => o.id)).toEqual(["a", "b", "c"]);
    expect(waiting[0].lines).toEqual([want(["Small", "White"])]);
    expect(await finishPhoneOrder(db, "a", "W", NOW)).toBeTruthy();
    expect(await finishPhoneOrder(db, "a", "W", NOW)).toBeNull();
    // Sending it again does not bring it back.
    await send("a");
    expect((await readFromPhones(db)).map((o) => o.id)).toEqual(["b", "c"]);
  });
});

describe("tickets", () => {
  it("print once, each kind apart, and not for what is made already", async () => {
    const ticket = (await nextTicket(db, "food", NOW))!;
    expect(ticket.id).toBe("o1");
    expect(ticket.text).toContain("TABLE 5");
    expect(ticket.text).toContain("2 x Club sandwich (Large, White)");
    expect(ticket.text).toContain("Quick");
    expect(await nextTicket(db, "drinks", NOW)).toBeNull();
    await markPrinted(db, "o1", "food", NOW);
    await markPrinted(db, "gone", "food", NOW);
    expect(await nextTicket(db, "food", NOW)).toBeNull();
    const drink = (await readMenu(db)).find((m) => m.name === "Local beer")!;
    const order = { id: "o2", bookingId: "t1", room: "Outside guest", place: "Table 5", note: "", who: "W" };
    await placeOrder(db, order, 1, [{ item: drink.id, name: drink.name, kind: "drinks", cents: 500, count: 1 }], NOW);
    expect((await nextTicket(db, "drinks", NOW))!.id).toBe("o2");
    expect(await nextTicket(db, "drinks", new Date(NOW.getTime() + 3 * 3600_000))).toBeNull();
    await db.update(orderItems).set({ status: "ready" }).where(eq(orderItems.orderId, "o2"));
    expect(await nextTicket(db, "drinks", NOW)).toBeNull();
  });
});
