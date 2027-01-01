import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { charges, orders, payments } from "@/db/schema";
import { takePayment } from "@/lib/bills";
import { acceptAsGuest, acceptBill, readAccepts, readView, removeScreen, setUpScreen, showOnScreen } from "@/lib/customer-screen";
import { cancelLine, placeOrder } from "@/lib/orders";
import { readFromPhones, sendFromPhone } from "@/lib/phone-orders";
import { inRupees } from "@/lib/rupees";
import { shownLines } from "@/lib/shown-lines";
import { joinBills, joinTable, moveTable, readPieces, splitByItems, splitEqually } from "@/lib/split";
import { billToAdd, openTable, openTables, readOwed, readTable, readTableBill, readTableBills } from "@/lib/tables";

const NOW = new Date("2027-02-03T12:00:00Z");
const RATE = 300;
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let count = 0;
let id: string;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => cloudflare.dispose());

/** A table with a curry for LKR 3,000 and three beers for LKR 1,000 each. */
async function table(name: string) {
  const id = `t${++count}`;
  await openTable(db, id, name, NOW);
  const order = { id: `${id}-o`, bookingId: id, room: "Outside guest", place: `Table ${name}`, note: "", who: "W" };
  await placeOrder(db, order, 1, [
    { name: "Curry", kind: "food", cents: 1000, lkr: 300000, count: 1 },
    { name: "Beer", kind: "drinks", cents: 333, lkr: 100000, count: 3 },
  ], NOW);
  return id;
}
const get = async (of = id) => (await readTable(db, of))!;
const bills = async (of = id) => readTableBills(db, await get(of));
const owed = async (of = id) => (await bills(of)).map((b) => [b.number, b.owedCents, inRupees(b, RATE)!.owed]);
const pick = async (what: string, count: number, from = 1, to: number | "new" = "new") => {
  const pieces = (await readPieces(db, await bills())).get(from)!;
  return splitByItems(db, await get(), { from, to, picks: [{ id: pieces.find((p) => p.what === what)!.id, count }] }, "W", NOW);
};
const pay = async (bill: number) => {
  const { owedCents: cents } = (await readTableBill(db, await get(), bill))!;
  return takePayment(db, { bookingId: id, bill, cents, method: "card machine", who: "W" }, NOW);
};

beforeEach(async () => {
  id = await table(`${10 + count}`);
});

describe("a split bill", () => {
  it("moves what someone had, also a part of a line, and keeps the sum", async () => {
    expect(await pick("Curry", 1)).toBe(2);
    expect(await pick("Beer", 1, 1, 2)).toBe(2);
    expect(await owed()).toEqual([[1, 666, 200000], [2, 1333, 400000]]);
    expect(await pick("Beer", 1)).toBe(3);
    expect(await owed()).toEqual([[1, 333, 100000], [2, 1333, 400000], [3, 333, 100000]]);
    expect(shownLines((await bills())[1].charges).map((c) => c.what)).toEqual(["Curry", "Beer"]);
    expect((await readPieces(db, await bills())).get(1)).toMatchObject([{ what: "Beer", count: 1 }]);
    const [{ owed: sum }] = await readOwed(db, [await get()], RATE);
    expect(sum).toContain("6,000");
    // More than there is, and the last thing on the bill.
    expect(await pick("Beer", 2)).toBe("changed");
    expect(await pick("Beer", 1)).toBe("everything");
  });

  it("splits into equal parts to the rupee, and is paid one by one", async () => {
    expect(await splitEqually(db, await get(), { from: 1, people: 7, rate: RATE }, "W", NOW)).toBe(true);
    const parts = await owed();
    expect(parts).toHaveLength(7);
    expect(parts[1]).toEqual([2, 285, 85700]);
    expect(parts[0]).toEqual([1, 289, 85800]);
    expect(shownLines((await bills())[0].charges).map((c) => c.what)).toEqual(["Curry", "Beer × 3", "Equal shares, on the other bills"]);
    for (const [n] of parts) expect(await pay(n)).toBe(true);
    expect((await openTables(db)).map((t) => t.id)).not.toContain(id);
    expect(await splitEqually(db, await get(), { from: 1, people: 2, rate: RATE }, "W", NOW)).toBe(false);
  });

  it("goes back on one bill, except for what was paid", async () => {
    await pick("Beer", 1);
    await pick("Curry", 1);
    await splitEqually(db, await get(), { from: 3, people: 2, rate: RATE }, "W", NOW);
    await pay(2);
    expect(await joinBills(db, await get(), "W", NOW)).toBe(true);
    expect(await owed()).toEqual([[1, 1666, 500000], [2, 0, 0]]);
    expect(shownLines((await bills())[0].charges).map((c) => c.what)).toEqual(["Curry", "Beer × 3", "Beer, on another bill"]);
    expect(await joinBills(db, await get(), "W", NOW)).toBe(false);
    const rows = await db.select().from(charges).where(eq(charges.bookingId, id));
    expect(rows.filter((c) => c.kind === "share").reduce((sum, c) => sum + c.cents, 0)).toBe(0);
  });

  it("takes a cancelled line off every bill that has a part of it", async () => {
    await pick("Beer", 2);
    expect(await cancelLine(db, `${id}-o`, 1, "W", NOW)).toBe(true);
    expect(await owed()).toEqual([[1, 1000, 300000]]);
    expect(await cancelLine(db, `${id}-o`, 1, "W", NOW)).toBe(true);
    expect(await owed()).toEqual([[1, 1000, 300000]]);
  });

  it("is split once when two people do it at the same time", async () => {
    const done = await Promise.all([pick("Curry", 1), pick("Curry", 1)]);
    expect(done.filter((d) => d === 2)).toHaveLength(1);
    expect(await owed()).toEqual([[1, 999, 300000], [2, 1000, 300000]]);
  });

  it("puts a new order on the bill they ask for, or on one that is open", async () => {
    await pick("Curry", 1);
    expect(billToAdd(await bills(), 2).number).toBe(2);
    expect(billToAdd(await bills()).number).toBe(1);
    await pay(1);
    expect(billToAdd(await bills(), 1).number).toBe(2);
  });

  it("is accepted on the iPad bill by bill", async () => {
    await setUpScreen(db, "ipad", "W", NOW);
    const state = async (n: number) => readAccepts(db, (await readTableBill(db, await get(), n))!, id);
    await pick("Curry", 1);
    await showOnScreen(db, id, NOW, 2);
    const view = await readView(db, "ipad", NOW);
    expect(view).toMatchObject({ show: "bill", lines: [{ what: "Curry" }] });
    expect("name" in view && view.name).toMatch(/, bill 2$/);
    expect(await acceptAsGuest(db, "ipad", (await state(1)).seen, NOW)).toBe(false);
    const { seen } = await state(2);
    expect(await acceptAsGuest(db, "ipad", seen, NOW)).toBe(true);
    expect(await acceptBill(db, await get(), "staff", seen, NOW, "W", 2)).toBe(true);
    expect([(await state(2)).isReady, (await state(1)).isReady]).toEqual([true, false]);
    // Something else comes on it, so both are asked again.
    await pick("Beer", 1, 1, 2);
    expect((await state(2)).isReady).toBe(false);
    await joinBills(db, await get(), "W", NOW);
    expect((await readView(db, "ipad", NOW)).show).toBe("idle");
    await removeScreen(db);
  });
});

describe("guests at another table", () => {
  const placeOf = async (of: string) => (await db.select().from(orders).where(eq(orders.id, `${of}-o`)))[0];

  it("keep their bill, and the kitchen sees the new table", async () => {
    const number = (await get()).name.replace("Table ", "");
    await sendFromPhone(db, { id: "p1", table: number, lines: [], note: "" }, NOW);
    expect(await moveTable(db, await get(), "Pool 1")).toBe(true);
    expect((await get()).name).toBe("Table Pool 1");
    expect((await placeOf(id)).place).toBe("Table Pool 1");
    expect((await readFromPhones(db))[0].table).toBe("Pool 1");
    expect(await owed()).toEqual([[1, 1999, 600000]]);
  });

  it("can go on the bill of the guests there", async () => {
    const other = await table("90");
    expect(await joinTable(db, await get(), await get(other))).toBe(true);
    expect(await owed(other)).toEqual([[1, 3998, 1200000]]);
    expect(await placeOf(id)).toMatchObject({ bookingId: other, place: "Table 90" });
    expect((await openTables(db)).map((t) => t.id)).not.toContain(id);
    expect(await cancelLine(db, `${id}-o`, 0, "W", NOW)).toBe(true);
    expect(await owed(other)).toEqual([[1, 2998, 900000]]);
  });

  it("stay apart once their bill is split or partly paid", async () => {
    const other = await table("91");
    await pick("Curry", 1);
    expect(await joinTable(db, await get(), await get(other))).toBe(false);
    expect(await joinTable(db, await get(other), await get())).toBe(true);
    expect(await owed()).toEqual([[1, 2998, 900000], [2, 1000, 300000]]);
    expect(await db.select().from(payments).where(eq(payments.bookingId, id))).toEqual([]);
  });
});
