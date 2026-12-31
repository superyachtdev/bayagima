"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import { getDb } from "@/db";
import { menuNow } from "@/lib/dish";
import { readSettings } from "@/lib/hotel-settings";
import { withinLimit } from "@/lib/limits";
import { fillLines, readWanted } from "@/lib/order-lines";
import { readMenu } from "@/lib/orders";
import { tellPhones } from "@/lib/push";
import { sendFromPhone } from "@/lib/phone-orders";

type Answer = { ok: boolean; message: string } | null;
const no = (message: string): Answer => ({ ok: false, message });

/** An order from a table. Staff take it before anything is made, so it costs nothing yet. */
export async function orderFromTable(_: Answer, form: FormData): Promise<Answer> {
  const input = z
    .object({ id: z.uuid(), table: z.string().max(20), note: z.string().trim().max(300) })
    .safeParse(Object.fromEntries(form));
  const lines = readWanted(form.get("lines"));
  if (!input.success || !lines) return no("Please choose something from the menu.");
  if (!(await withinLimit(getCloudflareContext().env.CODE_LIMIT))) {
    return no("That was a lot at once. Please ask one of us.");
  }
  const db = getDb();
  const [menu, settings] = await Promise.all([readMenu(db), readSettings(db)]);
  const { id, table, note } = input.data;
  const isTable = settings.tables.some((t) => t.name === table);
  if (settings.guestMenu !== "order" || !isTable) return no("Please order with one of us.");
  const filled = fillLines(menuNow(menu, settings), lines, settings.rupees || 1);
  if (typeof filled === "string") return no(filled);
  if (!(await sendFromPhone(db, { id, table, lines, note }))) {
    return no("We’re still working on your last order. Please ask one of us.");
  }
  await tellPhones(db, "orders");
  return { ok: true, message: "Thank you, we have your order. One of us will be with you in a moment." };
}
