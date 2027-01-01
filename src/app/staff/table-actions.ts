"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readPaid } from "./payment";
import { Id, no, yes, type Result } from "./forms";
import { rememberPlace, requireStaff, SESSION_COOKIE, signOutAnywhere } from "./session";
import { getDb, type Db } from "@/db";
import { takePayment } from "@/lib/bills";
import {
  acceptBill,
  readAccepts,
  removeScreen,
  SCREEN_COOKIE,
  setUpScreen,
  showOnScreen,
} from "@/lib/customer-screen";
import { readSettings } from "@/lib/hotel-settings";
import { place } from "@/lib/place";
import { log } from "@/lib/staff";
import { joinBills, joinTable, moveTable, splitByItems, splitEqually } from "@/lib/split";
import { billName, MOST_PEOPLE } from "@/lib/table-plan";
import { isVilla, openTables, readTable, readTableBill, titleOf } from "@/lib/tables";

const CHANGED = "The bill has just changed. Please look at it again.";
const tableOf = (db: Db, form: FormData) => readTable(db, z.uuid().catch("").parse(form.get("id")));
const billOf = (form: FormData) => Id.catch(1).parse(form.get("bill"));

/** Whoever takes orders can also take the money of a table or the villa, but not give money back. */
export async function payTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await tableOf(db, form);
  if (!table) return no("That table no longer exists.");
  if (form.get("way") === "back" && !who.can.includes("payments")) {
    return no("Please ask a manager to give money back.");
  }
  const number = billOf(form);
  const [bill, { rupees }] = await Promise.all([readTableBill(db, table, number), readSettings(db)]);
  if (!bill) return no(CHANGED);
  // The villa pays when its guests leave, without the iPad.
  const needsAccept = form.get("way") !== "back" && !isVilla(table);
  if (needsAccept && !(await readAccepts(db, bill, table.id)).isReady) {
    return no("The customer and you both have to accept the bill first.");
  }
  const paid = readPaid(form, bill, rupees, table.currency);
  if ("error" in paid) return no(paid.error);
  const { cents, lkr, sum } = paid;
  const payment = { bookingId: table.id, bill: number, cents, lkr, rate: rupees, who: who.name };
  if (!(await takePayment(db, { ...payment, method: "card machine" }))) {
    return no(CHANGED);
  }
  const did = cents > 0 ? "Took" : "Gave back";
  await log(db, who, `${did} ${sum} for ${titleOf(table)}, ${table.reference}, by card machine`);
  return yes(`Saved. ${sum} ${cents > 0 ? "received" : "given back"}.`);
}

/** The steps before the money: put the bill on the iPad, accept it, or go on without the iPad. */
export async function acceptTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await tableOf(db, form);
  if (!table) return no("That table no longer exists.");
  const about = `the bill of ${table.name}, ${table.reference}`;
  const step = form.get("step");
  if (step === "show") {
    await showOnScreen(db, table.id, new Date(), billOf(form));
  } else {
    const seen = z.coerce.number().int().catch(-1).parse(form.get("seen"));
    const side = step === "skip" ? "skipped" : "staff";
    if (!(await acceptBill(db, table, side, seen, new Date(), who.name, billOf(form)))) {
      return no(CHANGED);
    }
    await log(db, who, side === "staff" ? `Accepted ${about}` : `Went on without the customer screen for ${about}`);
  }
  refresh();
  return null;
}

/** A new bill for what someone had, or one for everybody with the same amount. */
export async function splitTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await tableOf(db, form);
  if (!table) return no("That table no longer exists.");
  const from = billOf(form);
  const about = `of ${titleOf(table)}, ${table.reference}`;
  if (form.get("how") === "equal") {
    const people = z.coerce.number().int().min(2).max(MOST_PEOPLE).safeParse(form.get("people"));
    if (!people.success) return no("Please say how many people pay.");
    const { rupees: rate } = await readSettings(db);
    if (!(await splitEqually(db, table, { from, people: people.data, rate }, who.name))) return no(CHANGED);
    await log(db, who, `Split bill ${from} ${about} into ${people.data} equal parts`);
  } else {
    const input = z
      .object({
        to: z.union([z.literal("new"), Id]),
        picks: z.array(z.object({ id: Id, count: Id })).min(1).max(200),
      })
      .safeParse({ to: form.get("to"), picks: readJson(form.get("picks")) });
    if (!input.success) return no("Please tap what they pay for.");
    const to = await splitByItems(db, table, { from, ...input.data }, who.name);
    if (to === "everything") return no("Something has to stay on this bill.");
    if (to === "changed") return no(CHANGED);
    await log(db, who, `Moved a part of bill ${from} to bill ${to} ${about}`);
  }
  redirect(`/staff/simple/tables/${table.id}`);
}

function readJson(sent: unknown): unknown {
  try {
    return JSON.parse(String(sent));
  } catch {
    return null;
  }
}

/** Puts the bills of a table together again, except for those that were paid. */
export async function unsplitTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await tableOf(db, form);
  if (!table) return no("That table no longer exists.");
  if (!(await joinBills(db, table, who.name))) return no(CHANGED);
  await log(db, who, `Put the bills of ${titleOf(table)}, ${table.reference}, together again`);
  refresh();
  return null;
}

/** The guests sit down at another table. With `join`, everything goes on the bill of the guests there. */
export async function moveGuests(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await tableOf(db, form);
  if (!table || isVilla(table)) return no("That table no longer exists.");
  const to = z.string().trim().max(20).catch("").parse(form.get("table")).replace(/^table\s*/i, "");
  if (!to) return no("Please choose the table.");
  const name = billName(to);
  if (name.toLowerCase() === table.name.toLowerCase()) return no("They sit at that table already.");
  const there = (await openTables(db)).filter((t) => t.name.toLowerCase() === name.toLowerCase());
  const join = form.get("join");
  const other = there.find((t) => t.id === join);
  // Someone else may have taken an order there since they chose it.
  if (join ? join !== "no" && !other : there.length > 0) {
    return no("That table has just changed. Please choose it again.");
  }
  if (!(await (other ? joinTable(db, table, other) : moveTable(db, table, to)))) return no(CHANGED);
  const on = other ? `, on the bill ${other.reference}` : "";
  await log(db, who, `Moved ${table.name}, ${table.reference}, to ${name}${on}`);
  redirect(`/staff/simple/tables/${other ? other.id : table.id}`);
}

/** Makes the device in their hands the customer screen, and signs them out of it. */
export async function useAsScreen(): Promise<void> {
  const who = await requireStaff("orders");
  const db = getDb();
  const key = randomBytes(32).toString("base64url");
  await setUpScreen(db, key, who.name);
  await log(db, who, "Set up the customer screen");
  const jar = await cookies();
  jar.set(SCREEN_COOKIE, key, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/outsideguest-tab",
    maxAge: 400 * 24 * 60 * 60,
  });
  // Guests will hold it, so it must not stay signed in.
  const session = jar.get(SESSION_COOKIE)?.value;
  if (session) await signOutAnywhere(session);
  await rememberPlace(place(), 400 * 24 * 60 * 60);
  jar.delete({ name: SESSION_COOKIE, path: "/staff" });
  redirect("/outsideguest-tab");
}

export async function stopScreen(): Promise<void> {
  const who = await requireStaff("orders");
  await removeScreen(getDb());
  await log(getDb(), who, "Stopped using the customer screen");
  refresh();
}
