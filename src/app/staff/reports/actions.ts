"use server";

import { z } from "zod";
import { no, yes, type Result } from "../forms";
import { requireStaff } from "../session";
import { getDb } from "@/db";
import { readSettings, saveSettings } from "@/lib/hotel-settings";
import { ACCOUNT_NAMES } from "@/lib/journal";
import { log } from "@/lib/staff";

/** Keeps a report under a name, or takes it off the list. Another one with that name is replaced. */
export async function keepReport(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("reports");
  const input = z
    .object({ name: z.string().trim().min(2).max(60), query: z.string().max(300) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please give the report a name.");
  const { name, query } = input.data;
  const db = getDb();
  const { ownReports } = await readSettings(db);
  const others = ownReports.filter((r) => r.name.toLowerCase() !== name.toLowerCase());
  if (form.get("do") === "remove") {
    await saveSettings(db, { ownReports: others });
    await log(db, who, `Removed the report ${name}`);
    return yes("Removed.");
  }
  if (others.length >= 30) return no("There are 30 already. Please remove one first.");
  await saveSettings(db, {
    ownReports: [...others, { name, query }].sort((a, b) => a.name.localeCompare(b.name)),
  });
  await log(db, who, `Kept the report ${name}`);
  return yes("Kept.");
}

/** What our accounts are called in the bookkeeping program. */
export async function saveAccounts(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const accounts = Object.fromEntries(
    ACCOUNT_NAMES.map((key) => [key, String(form.get(key) ?? "").trim().slice(0, 40)]).filter(([, v]) => v),
  );
  await saveSettings(getDb(), { accounts });
  await log(getDb(), who, "Changed the account numbers for bookkeeping");
  return yes("Saved.");
}
