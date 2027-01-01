"use server";

import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, no, Photo, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb, type Db } from "@/db";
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
import { finishPhoneOrder, readFromPhones } from "@/lib/phone-orders";
import { fillLines, readWanted } from "@/lib/order-lines";
import { menuNow, readChoices } from "@/lib/dish";
import { HotelSettings, readSettings, saveSettings } from "@/lib/hotel-settings";
import { rupees } from "@/lib/rupees";
import { billName } from "@/lib/table-plan";
import { log } from "@/lib/staff";
import {
  billToAdd,
  hasEnded,
  isVilla,
  openTable,
  openVillaTab,
  openTables,
  openVillaTabs,
  readTable,
  readTableBills,
  titleOf,
} from "@/lib/tables";
import { isFirst, place as propertyNow } from "@/lib/place";

/** Food and drink orders, and the menu. */

const text = (max: number) => z.string().trim().max(max).default("");

/**
 * For a guest in the house (`id`), for a new table (`table`), for the villa (`villa`), or for a
 * table or villa guests with a bill (`tab`), and after a split on the one with the number `bill`. `villa` is "new" for guests who don't share the open one.
 */
export async function sendOrder(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const input = z
    .object({
      order: z.uuid(),
      id: z.uuid().optional(),
      tab: z.uuid().optional(),
      bill: Id.optional(),
      table: text(20).transform((name) => name.replace(/^table\s*/i, "")),
      villa: z.enum(["on", "new"]).optional(),
      place: text(80),
      note: text(300),
      late: z.literal("on").optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please choose the room or the table.");
  const { order, id, tab, bill: split, table, villa, place, note, late } = input.data;
  if (villa && !isFirst()) return no("Only the first property has a villa.");
  if (!id && !tab && !table && !villa) return no("Please enter the table number.");
  const db = getDb();
  const old = tab ? await readTable(db, tab) : null;
  const isForVilla = old ? isVilla(old) : !!villa;
  const [all, settings] = await Promise.all([
    readMenu(db, isForVilla ? "villa" : "hotel"),
    readSettings(db),
  ]);
  const menu = isForVilla ? all : menuNow(all, settings);
  const rate = settings.rupees;
  if (!rate) return no("We have no exchange rate yet. Please try again in a few minutes.");

  const wanted = readWanted(form.get("lines"));
  if (!wanted) return no("Please choose something from the menu.");
  const lines = fillLines(menu, wanted, rate);
  if (typeof lines === "string") return no(lines);

  let payer: Payer;
  if (id) {
    const stay = (await guestsInHouse(db, todayInSriLanka())).find((s) => s.booking.id === id);
    if (!stay) return no("That guest has checked out.");
    // The first bill without an invoice, or a new one.
    const { bills } = await readBills(db, stay.booking);
    const last = Math.max(...bills.map((b) => b.number));
    const bill = bills.find((b) => !b.invoice)?.number ?? last + 1;
    payer = { id, name: stay.booking.reference, room: stay.room.name, place, bill };
  } else {
    // One that waited for the internet joins the bill that this table has by now.
    const name = `Table ${table}`.toLowerCase();
    const same =
      late && table ? (await openTables(db)).findLast((t) => t.name.toLowerCase() === name) : null;
    const found = await tablePayer(db, { order, tab: tab ?? same?.id, split, table, villa, place });
    if (typeof found === "string") return no(found);
    payer = found;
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
  if (late) return yes("Sent.");
  redirect(form.get("simple") === "on" ? `/staff/simple/sent?order=${order}` : "/staff/orders");
}

type Payer = { id: string; name: string; room: string; place: string; bill: number };
type ForTable = { order: string; tab?: string; split?: number; table: string; villa?: "on" | "new"; place: string };

/** The bill of a table or of the villa, a new one if there is no `tab`. A string says what is wrong. */
async function tablePayer(db: Db, to: ForTable): Promise<Payer | string> {
  const { order, tab, split, table, villa, place } = to;
  // A new bill has the number of its first order, so sending that twice makes one bill.
  let bill = tab ?? order;
  if (!tab && villa) {
    // Someone else may have started the villa's tab a moment ago.
    const running = villa === "on" && (await openVillaTabs(db)).findLast((t) => !hasEnded(t));
    if (running) bill = running.id;
    else await openVillaTab(db, order);
  } else if (!tab && !(await openTable(db, order, table))) {
    return "Please add a room type under Rooms first. The bills of outside guests need one.";
  }
  const found = await readTable(db, bill);
  if (!found) return "That table no longer exists.";
  if (tab && owedOf(found) === 0) {
    return "That bill is paid already. Please go back and start a new one.";
  }
  const { number } = billToAdd(await readTableBills(db, found), split);
  return isVilla(found)
    ? { id: found.id, name: titleOf(found), room: "The Villa", place: place && `Villa: ${place}`, bill: number }
    : { id: found.id, name: found.name, room: "Outside guest", place: found.name, bill: number };
}

/** What guests sent from their phone: `do` is the bill it goes on, "new" for a new one, or "no". */
export async function answerPhone(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const id = String(form.get("id"));
  const to = String(form.get("do"));
  const sent = (await readFromPhones(db)).find((o) => o.id === id);
  if (!sent) return no("Someone has taken that one already.");
  if (to === "no") {
    await finishPhoneOrder(db, id, who.name);
    await log(db, who, `Said no to an order from the phone of ${billName(sent.table)}`);
    return yes("Removed.");
  }
  const [menu, settings] = await Promise.all([readMenu(db), readSettings(db)]);
  if (!settings.rupees) return no("We have no exchange rate yet. Please try again in a few minutes.");
  // The prices they saw, also if happy hour has ended since.
  const lines = fillLines(menuNow(menu, settings, sent.at), sent.lines, settings.rupees);
  if (typeof lines === "string") return no(`${lines} Please go to the table.`);
  const tab = to === "new" ? undefined : to;
  const payer = await tablePayer(db, { order: id, tab, table: sent.table, place: "" });
  if (typeof payer === "string") return no(payer);
  const { room, place } = payer;
  const order = { id, bookingId: payer.id, room, place, note: sent.note, who: who.name };
  if (!(await placeOrder(db, order, payer.bill, lines))) {
    return no("That didn’t work, so nothing was ordered. Please try again.");
  }
  await finishPhoneOrder(db, id, who.name);
  await log(db, who, `Took the order from the phone of ${payer.name}`);
  return yes("Sent to the kitchen and the bar.");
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
  const choices = readChoices(String(form.get("one") ?? ""), String(form.get("extra") ?? ""));
  if (!choices) {
    return no("Please check the choices. Write them like “Small, Large +500”, each name only once.");
  }
  const photo = Photo.parse(form.get("photo") ?? "");
  if (photo === undefined) return no("That photo can’t be used. Please try another.");
  const [saved] = id.success
    ? await db.update(menuItems).set({ ...input.data, choices }).where(eq(menuItems.id, id.data)).returning()
    : await db.insert(menuItems).values({ ...input.data, choices, propertyId: place.data }).returning();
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

// ---------------------------------------------------------------- how the restaurant is set up

export async function saveHappyHour(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("menu");
  const input = HotelSettings.pick({
    happyPercent: true,
    happyFrom: true,
    happyUntil: true,
    happyDays: true,
    happyFor: true,
  }).safeParse({
    happyPercent: Number(form.get("percent") || 0),
    happyFrom: form.get("from"),
    happyUntil: form.get("until"),
    happyDays: form.getAll("day").map(Number),
    happyFor: form.getAll("for"),
  });
  if (!input.success) return no("Please check the times and the percentage.");
  if (input.data.happyFrom >= input.data.happyUntil) return no("It has to end after it starts.");
  await saveSettings(getDb(), input.data);
  const { happyPercent: percent, happyFrom, happyUntil } = input.data;
  await log(
    getDb(),
    who,
    percent > 0 ? `Set happy hour to ${percent}% off, ${happyFrom} to ${happyUntil}` : "Turned happy hour off",
  );
  return yes("Saved.");
}

/** The whole plan at once, as it is on the screen. */
export async function saveTables(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("menu");
  let sent: unknown;
  try {
    sent = JSON.parse(String(form.get("tables")));
  } catch {
    return no("That didn’t work. Please try again.");
  }
  const input = HotelSettings.shape.tables.safeParse(sent);
  if (!input.success) return no("Please give every table a name.");
  const tables = input.data!;
  const names = new Set(tables.map((t) => t.name.toLowerCase()));
  if (names.size < tables.length) return no("Two tables have the same name.");
  await saveSettings(getDb(), { tables });
  await log(getDb(), who, `Changed the plan of the tables, ${tables.length} now`);
  return yes("Saved.");
}

export async function saveGuestMenu(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("menu");
  const guestMenu = z.enum(["off", "read", "order"]).safeParse(form.get("guestMenu"));
  if (!guestMenu.success) return no("Please choose one.");
  const db = getDb();
  if (guestMenu.data === "order" && (await readSettings(db)).tables.length === 0) {
    return no("Please add your tables first, so that we know where to bring it.");
  }
  await saveSettings(db, { guestMenu: guestMenu.data });
  await log(db, who, `Set the menu on guests’ phones to “${guestMenu.data}”`);
  return yes("Saved.");
}

/** A new address for the printers, or none. The old address stops. */
export async function setPrinters(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("menu");
  const isOn = form.get("do") === "on";
  await saveSettings(getDb(), { printKey: isOn ? `${isFirst() ? "" : `${propertyNow().slot}-`}${randomBytes(18).toString("base64url")}` : "" });
  await log(getDb(), who, isOn ? "Made an address for the ticket printers" : "Turned the ticket printers off");
  return yes(isOn ? "Ready. Type the addresses into the printers." : "Turned off.");
}
