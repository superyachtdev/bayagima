"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, no, Photo, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { makePhoto } from "@/lib/ai-photo";
import { menuItems } from "@/db/schema";
import { owedOf, readBills } from "@/lib/bills";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import {
  cancelLine,
  moveOrder,
  placeOrder,
  readMenu,
  removeMenuPhoto,
  saveMenuPhoto,
  undoOrder,
} from "@/lib/orders";
import { readSettings } from "@/lib/hotel-settings";
import { fromRupees, rupees } from "@/lib/rupees";
import { log } from "@/lib/staff";
import {
  hasEnded,
  isVilla,
  openTable,
  openVillaTab,
  openVillaTabs,
  readTable,
  titleOf,
} from "@/lib/tables";

/** Food and drink orders, and the menu. */

const text = (max: number) => z.string().trim().max(max).default("");

/**
 * For a guest in the house (`id`), for a new table (`table`), for the villa (`villa`), or for a
 * table or villa guests with a bill (`tab`). `villa` is "new" for guests who don't share the open one.
 */
export async function sendOrder(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const input = z
    .object({
      order: z.uuid(),
      id: z.uuid().optional(),
      tab: z.uuid().optional(),
      table: text(20).transform((name) => name.replace(/^table\s*/i, "")),
      villa: z.enum(["on", "new"]).optional(),
      place: text(80),
      note: text(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please choose the room or the table.");
  const { order, id, tab, table, villa, place, note } = input.data;
  if (!id && !tab && !table && !villa) return no("Please enter the table number.");
  const db = getDb();
  const old = tab ? await readTable(db, tab) : null;
  const isForVilla = old ? isVilla(old) : !!villa;
  const [menu, settings] = await Promise.all([
    readMenu(db, isForVilla ? "villa" : "hotel"),
    readSettings(db),
  ]);
  const rate = settings.rupees;
  if (!rate) return no("We have no exchange rate yet. Please try again in a few minutes.");

  // The menu may have changed since they opened the page, and nothing may be left out in silence.
  const isKnown = (field: string) => menu.some((item) => field === `item-${item.id}`);
  if ([...form.keys()].some((field) => field.startsWith("item-") && !isKnown(field))) {
    return no("The menu has just changed. Please go back and choose again.");
  }
  const lines = [];
  for (const item of menu) {
    const count = z.coerce.number().int().min(0).max(50).safeParse(form.get(`item-${item.id}`) ?? 0);
    if (!count.success) return no(`Please check how many of ${item.name}.`);
    if (count.data === 0) continue;
    if (item.soldOut) return no(`${item.name} has just sold out.`);
    const { name, kind, lkr } = item;
    const about = text(120).safeParse(form.get(`note-${item.id}`) ?? "");
    if (!about.success) return no(`Please make the note for ${name} shorter.`);
    lines.push({
      item: item.id,
      name,
      kind,
      lkr,
      cents: fromRupees(lkr, rate),
      count: count.data,
      note: about.data,
    });
  }
  if (lines.length === 0) return no("Please choose something from the menu.");

  let payer: { id: string; name: string; room: string; place: string; bill: number };
  if (id) {
    const stay = (await guestsInHouse(db, todayInSriLanka())).find((s) => s.booking.id === id);
    if (!stay) return no("That guest has checked out.");
    // The first bill without an invoice, or a new one.
    const { bills } = await readBills(db, stay.booking);
    const last = Math.max(...bills.map((b) => b.number));
    const bill = bills.find((b) => !b.invoice)?.number ?? last + 1;
    payer = { id, name: stay.booking.reference, room: stay.room.name, place, bill };
  } else {
    // A new bill has the number of its first order, so sending that twice makes one bill.
    let bill = tab ?? order;
    if (!tab && villa) {
      // Someone else may have started the villa's tab a moment ago.
      const running = villa === "on" && (await openVillaTabs(db)).findLast((t) => !hasEnded(t));
      if (running) bill = running.id;
      else await openVillaTab(db, order);
    } else if (!tab) await openTable(db, order, table);
    const found = await readTable(db, bill);
    if (!found) return no("That table no longer exists.");
    if (tab && owedOf(found) === 0) {
      return no("That bill is paid already. Please go back and start a new one.");
    }
    payer = isVilla(found)
      ? { id: found.id, name: titleOf(found), room: "The Villa", place: place && `Villa: ${place}`, bill: 1 }
      : { id: found.id, name: found.name, room: "Outside guest", place: found.name, bill: 1 };
  }
  const details = {
    id: order,
    bookingId: payer.id,
    room: payer.room,
    place: payer.place,
    note,
    who: who.name,
  };
  if (!(await placeOrder(db, details, payer.bill, lines))) {
    return no("That didn’t work, so nothing was ordered. Please try again.");
  }
  const what = lines.map((l) => `${l.count} ${l.name}`).join(", ");
  await log(db, who, `Ordered ${what} for ${payer.name}`);
  redirect(form.get("simple") === "on" ? `/staff/simple/sent?order=${order}` : "/staff/orders");
}

export async function moveLines(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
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
  if (!(await moveOrder(getDb(), order, lines, status, who.name))) return no("That was cancelled.");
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
      about: text(300),
      photoIdea: text(300),
      kind: z.enum(["food", "drinks"]),
      category: text(30),
      lkr: Money.refine((lkr) => lkr > 0),
    })
    .safeParse(Object.fromEntries(form));
  const place = z.enum(["hotel", "villa"]).safeParse(form.get("menu"));
  if (!input.success || !place.success) return no("Please check the name and the price.");
  const photo = Photo.parse(form.get("photo") ?? "");
  if (photo === undefined) return no("That photo can’t be used. Please try another.");
  const [saved] = id.success
    ? await db.update(menuItems).set(input.data).where(eq(menuItems.id, id.data)).returning()
    : await db.insert(menuItems).values({ ...input.data, propertyId: place.data }).returning();
  if (!saved) return no("That is no longer on the menu.");
  if (photo) await saveMenuPhoto(db, saved.id, photo);
  else if (form.get("noPhoto") === "on") await removeMenuPhoto(db, saved.id);
  const price = rupees(input.data.lkr);
  await log(db, who, `${id.success ? "Changed" : "Added"} ${input.data.name}, ${price}, on the menu`);
  return yes("Saved.");
}

/** Makes a photo of something on the menu with AI, in place of the one it has. */
export async function makeMenuPhoto(item: number): Promise<Result> {
  const who = await requireStaff("menu");
  const db = getDb();
  const id = Id.safeParse(item);
  const [found] = id.success
    ? await db.select().from(menuItems).where(eq(menuItems.id, id.data))
    : [];
  if (!found?.active) return no("That is no longer on the menu.");
  try {
    await saveMenuPhoto(db, found.id, await makePhoto(found));
  } catch (error) {
    console.error("A photo could not be made:", error);
    const reason = error instanceof Error ? error.message : "";
    return no(
      /neurons|allocation/i.test(reason)
        ? "Today’s free photos are used up. The rest can be made after 5:30 in the morning."
        : `No photo could be made. ${reason.slice(0, 200)}`,
    );
  }
  await log(db, who, `Had a photo made of ${found.name}`);
  return yes("Saved.");
}
