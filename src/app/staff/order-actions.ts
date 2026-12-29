"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { menuItems } from "@/db/schema";
import { readBills } from "@/lib/bills";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { cancelLine, moveOrder, placeOrder, readMenu, undoOrder } from "@/lib/orders";
import { log } from "@/lib/staff";

/** Food and drink orders, and the menu. */

const text = (max: number) => z.string().trim().max(max).default("");

export async function sendOrder(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const input = z
    .object({ order: z.uuid(), id: z.uuid(), place: text(80), note: text(300) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please choose the room.");
  const { order, id, place, note } = input.data;
  const db = getDb();
  const [inHouse, menu] = await Promise.all([guestsInHouse(db, todayInSriLanka()), readMenu(db)]);
  const stay = inHouse.find((s) => s.booking.id === id);
  if (!stay) return no("That guest has checked out.");

  const lines = [];
  for (const item of menu) {
    const count = z.coerce.number().int().min(0).max(50).safeParse(form.get(`item-${item.id}`) ?? 0);
    if (!count.success) return no(`Please check how many of ${item.name}.`);
    if (count.data === 0) continue;
    if (item.soldOut) return no(`${item.name} has just sold out.`);
    const { name, kind, cents } = item;
    lines.push({ name, kind, cents, count: count.data });
  }
  if (lines.length === 0) return no("Please choose something from the menu.");

  // The first bill without an invoice, or a new one.
  const { bills } = await readBills(db, stay.booking);
  const last = Math.max(...bills.map((b) => b.number));
  const bill = bills.find((b) => !b.invoice)?.number ?? last + 1;
  const { booking, room } = stay;
  const details = { id: order, bookingId: id, room: room.name, place, note, who: who.name };
  if (!(await placeOrder(db, details, bill, lines))) {
    return no("That didn’t work, so nothing was ordered. Please try again.");
  }
  const what = lines.map((l) => `${l.count} ${l.name}`).join(", ");
  await log(db, who, `Ordered ${what} for ${booking.reference}`);
  redirect(form.get("simple") === "on" ? `/staff/simple/sent?order=${order}` : "/staff/orders");
}

export async function moveLines(_: Result, form: FormData): Promise<Result> {
  await requireStaff("orders");
  const input = z
    .object({
      order: z.uuid(),
      lines: z.array(z.coerce.number().int().min(0)).min(1).max(200),
      status: z.enum(["new", "ready", "served"]),
    })
    .safeParse({
      order: form.get("order"),
      lines: String(form.get("lines") ?? "").split(","),
      status: form.get("status"),
    });
  if (!input.success) return no("That didn’t work. Please try again.");
  const { order, lines, status } = input.data;
  if (!(await moveOrder(getDb(), order, lines, status))) return no("That was cancelled.");
  return yes("Saved.");
}

export async function cancelItem(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const input = z
    .object({ order: z.uuid(), line: z.coerce.number().int().min(0) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("That didn’t work. Please try again.");
  const { order, line } = input.data;
  const db = getDb();
  if (!(await cancelLine(db, order, line, who.name))) {
    return no("The bill has an invoice, so the front desk has to change it.");
  }
  await log(db, who, `Cancelled line ${line + 1} of an order`);
  return yes("Cancelled, and taken off the bill.");
}

/** For the waiter, right after sending. */
export async function cancelOrder(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const order = z.uuid().safeParse(form.get("order"));
  if (!order.success) return no("That didn’t work. Please try again.");
  const db = getDb();
  const count = await undoOrder(db, order.data, who.name);
  if (count === 0) return no("It is too late to undo that. Please ask the kitchen.");
  await log(db, who, "Cancelled an order right after sending it");
  return yes("Cancelled, and taken off the bill.");
}

export async function markSoldOut(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("That didn’t work. Please try again.");
  const soldOut = form.get("do") === "out";
  const db = getDb();
  const [item] = await db
    .update(menuItems)
    .set({ soldOut })
    .where(eq(menuItems.id, id.data))
    .returning();
  if (!item) return no("That is no longer on the menu.");
  await log(db, who, `Marked ${item.name} as ${soldOut ? "sold out" : "available"}`);
  return yes("Saved.");
}

export async function saveMenuItem(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("menu");
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    await db.update(menuItems).set({ active: false }).where(eq(menuItems.id, id.data));
    await log(db, who, "Took something off the menu");
    return yes("Removed. Earlier orders stay as they are.");
  }
  const input = z
    .object({
      name: text(80).pipe(z.string().min(1)),
      about: text(200),
      kind: z.enum(["food", "drinks"]),
      cents: Money.refine((cents) => cents > 0),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the price.");
  if (id.success) await db.update(menuItems).set(input.data).where(eq(menuItems.id, id.data));
  else await db.insert(menuItems).values(input.data);
  const price = (input.data.cents / 100).toFixed(2);
  await log(db, who, `${id.success ? "Changed" : "Added"} ${input.data.name}, ${price}, on the menu`);
  return yes("Saved.");
}
