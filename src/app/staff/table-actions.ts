"use server";

import { z } from "zod";
import { readPaid } from "./payment";
import { no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { takePayment } from "@/lib/bills";
import { readSettings } from "@/lib/hotel-settings";
import { log } from "@/lib/staff";
import { readTable, readTableBill } from "@/lib/tables";

/** Whoever takes orders can also take the money of a table, but not give money back. */
export async function payTable(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("orders");
  const db = getDb();
  const table = await readTable(db, z.uuid().catch("").parse(form.get("id")));
  if (!table) return no("That table no longer exists.");
  if (form.get("way") === "back" && !who.can.includes("payments")) {
    return no("Please ask a manager to give money back.");
  }
  const [bill, { rupees }] = await Promise.all([readTableBill(db, table), readSettings(db)]);
  const paid = readPaid(form, bill, rupees, table.currency);
  if ("error" in paid) return no(paid.error);
  const { cents, lkr, sum } = paid;
  const payment = { bookingId: table.id, bill: 1, cents, lkr, rate: rupees, who: who.name };
  if (!(await takePayment(db, { ...payment, method: "card machine" }))) {
    return no("The bill has just changed. Please look at it again.");
  }
  const did = cents > 0 ? "Took" : "Gave back";
  await log(db, who, `${did} ${sum} for ${table.name}, ${table.reference}, by card machine`);
  return yes(`Saved. ${sum} ${cents > 0 ? "received" : "given back"}.`);
}
