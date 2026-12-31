"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readPaid } from "./payment";
import { no, yes, type Result } from "./forms";
import { rememberPlace, requireStaff, SESSION_COOKIE, signOutAnywhere } from "./session";
import { getDb } from "@/db";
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
import { isVilla, readTable, readTableBill, titleOf } from "@/lib/tables";

/** Whoever takes orders can also take the money of a table or the villa, but not give money back. */
export async function payTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await readTable(db, z.uuid().catch("").parse(form.get("id")));
  if (!table) return no("That table no longer exists.");
  if (form.get("way") === "back" && !who.can.includes("payments")) {
    return no("Please ask a manager to give money back.");
  }
  const [bill, { rupees }] = await Promise.all([readTableBill(db, table), readSettings(db)]);
  // The villa pays when its guests leave, without the iPad.
  const needsAccept = form.get("way") !== "back" && !isVilla(table);
  if (needsAccept && !(await readAccepts(db, bill, table.id)).isReady) {
    return no("The customer and you both have to accept the bill first.");
  }
  const paid = readPaid(form, bill, rupees, table.currency);
  if ("error" in paid) return no(paid.error);
  const { cents, lkr, sum } = paid;
  const payment = { bookingId: table.id, bill: 1, cents, lkr, rate: rupees, who: who.name };
  if (!(await takePayment(db, { ...payment, method: "card machine" }))) {
    return no("The bill has just changed. Please look at it again.");
  }
  const did = cents > 0 ? "Took" : "Gave back";
  await log(db, who, `${did} ${sum} for ${titleOf(table)}, ${table.reference}, by card machine`);
  return yes(`Saved. ${sum} ${cents > 0 ? "received" : "given back"}.`);
}

/** The steps before the money: put the bill on the iPad, accept it, or go on without the iPad. */
export async function acceptTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await readTable(db, z.uuid().catch("").parse(form.get("id")));
  if (!table) return no("That table no longer exists.");
  const about = `the bill of ${table.name}, ${table.reference}`;
  const step = form.get("step");
  if (step === "show") {
    await showOnScreen(db, table.id);
  } else {
    const seen = z.coerce.number().int().catch(-1).parse(form.get("seen"));
    const side = step === "skip" ? "skipped" : "staff";
    if (!(await acceptBill(db, table, side, seen, new Date(), who.name))) {
      return no("The bill has just changed. Please look at it again.");
    }
    await log(db, who, side === "staff" ? `Accepted ${about}` : `Went on without the customer screen for ${about}`);
  }
  refresh();
  return null;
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
