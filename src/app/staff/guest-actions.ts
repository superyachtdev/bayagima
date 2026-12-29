"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { saveArrivalTime } from "@/lib/front-desk";
import { forgetGuest, mergeGuests, readGuest, saveGuest } from "@/lib/guests";
import { agree, stopNews } from "@/lib/news";
import { log } from "@/lib/staff";

/** What staff do with guest profiles. The log keeps no details, so a guest can be forgotten. */

const text = (max: number) => z.string().trim().max(max).default("");
const Email = text(254)
  .transform((value) => value.toLowerCase())
  .refine((value) => value === "" || z.email().safeParse(value).success);
const NOT_A_DAY = "That day is not in the calendar.";

/** "03-12" from the two lists of `MonthDay`, "" if nothing was chosen, or null if it is no day. */
function monthDay(form: FormData, name: string): string | null {
  const day = String(form.get(`${name}-day`) ?? "");
  const month = String(form.get(`${name}-month`) ?? "");
  if (!day && !month) return "";
  // A leap year, so that 29 February is allowed.
  const whole = z.iso.date().safeParse(`2028-${month}-${day}`);
  return whole.success ? whole.data.slice(5) : null;
}

export async function editGuest(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("guest-edit");
  const input = z
    .object({
      id: z.string().max(40),
      name: text(120).pipe(z.string().min(2)),
      email: Email,
      phone: text(40),
      country: text(80),
      allergies: text(500),
      preferences: text(1000),
      notes: text(2000),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the email.");
  const birthday = monthDay(form, "birthday");
  const anniversary = monthDay(form, "anniversary");
  if (birthday === null || anniversary === null) return no(NOT_A_DAY);
  const { id, email, ...details } = input.data;
  const db = getDb();
  if (!(await saveGuest(db, id, { ...details, birthday, anniversary, email: email || null }))) {
    return no("Another guest already has that email. You can merge the two profiles below.");
  }
  await log(db, who, "Changed a guest’s profile");
  return yes("Saved.");
}

export async function mergeInto(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("guest-edit");
  const db = getDb();
  const keep = String(form.get("id") ?? "");
  if (!(await mergeGuests(db, keep, String(form.get("other") ?? "")))) {
    return no("That profile no longer exists. Please open this page again.");
  }
  await log(db, who, "Merged two guest profiles");
  return yes("They are one profile now. Please check it.");
}

export async function setNews(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("guest-edit");
  const db = getDb();
  const found = await readGuest(db, String(form.get("id") ?? ""));
  const email = found?.guest.email;
  if (!email) return no("This guest has no email.");
  if (form.get("do") === "stop") {
    await stopNews(db, email);
    await log(db, who, "Took a guest off the list for news");
    return yes("They get no more news or offers.");
  }
  const how = text(200).pipe(z.string().min(3)).safeParse(form.get("how"));
  if (!how.success) return no("Please write how they agreed.");
  await agree(db, email, `${how.data} (${who.name})`);
  await log(db, who, "Put a guest on the list for news");
  return yes("They will get news and offers.");
}

export async function forget(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("guest-delete");
  if (!form.get("sure")) return no("Please tick the box first.");
  const db = getDb();
  const why = await forgetGuest(db, String(form.get("id") ?? ""), todayInSriLanka());
  if (why === "coming") return no("This guest is here or still coming. Cancel or finish that stay first.");
  if (why === "owing") return no("There is still an open bill. Settle it first.");
  if (why === "unknown") return no("That profile no longer exists.");
  await log(db, who, "Deleted everything about a guest");
  redirect("/staff/guests");
}

export async function setArrivalTime(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const when = text(120).safeParse(form.get("arrivalTime"));
  if (!when.success) return no("That is too long.");
  const db = getDb();
  if (!(await saveArrivalTime(db, String(form.get("id") ?? ""), when.data))) {
    return no("This guest has already arrived.");
  }
  await log(db, who, "Noted when a guest arrives");
  return yes("Saved.");
}
