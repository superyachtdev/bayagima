"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { currentStaff, rememberLanguage, requireStaff, SESSION_COOKIE } from "./session";
import { getDb } from "@/db";
import { clockIn, log } from "@/lib/staff";
import { isLanguage, language } from "@/lib/language";
import { todayInSriLanka } from "@/lib/dates";
import { setSalary } from "@/lib/salaries";
import { bringBack, endShift, languageOf, readTeam, removePerson, savePerson, setLanguageOf } from "@/lib/team";

/** Someone picks their name on a shared device. The only action open before that. */
export async function chooseName(form: FormData): Promise<void> {
  const who = await currentStaff();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!who || !token) redirect("/staff/sign-in");
  const id = Id.safeParse(form.get("person"));
  if (who.simple && (!id.success || !(await clockIn(getDb(), token, id.data)))) {
    // They were just taken off the list, so show it again.
    redirect("/staff/clock-in");
  }
  if (who.simple && id.success) {
    // What they just chose on that screen wins over what they chose before.
    if (form.get("chosen")) await setLanguageOf(getDb(), id.data, language());
    else await rememberLanguage((await languageOf(getDb(), id.data)) ?? "en", true);
  }
  redirect(form.get("for") === "screen" ? "/staff/simple/screen" : "/staff/simple");
}

export async function clockOut(): Promise<void> {
  const who = await currentStaff();
  if (who?.shiftId) await endShift(getDb(), who.shiftId);
  // Whoever comes next may not read the language of the one who leaves.
  if (who) await rememberLanguage("en", who.simple);
  redirect("/staff/clock-in");
}

/** `forMe` is false on the screen that asks who is there, because that isn't known yet. */
export async function pickLanguage(to: string, forMe: boolean): Promise<void> {
  const who = await currentStaff();
  if (!who) redirect("/staff/sign-in");
  if (!isLanguage(to)) return;
  await rememberLanguage(to, who.simple);
  if (forMe && who.personId) await setLanguageOf(getDb(), who.personId, to);
}

const PersonFields = z.object({
  name: z.string().trim().min(1).max(80),
  position: z.string().trim().min(1).max(60),
});
const TAKEN = "Someone here already has that name. Add a last name, so you can tell them apart.";

/** "85,000" or "Rs 85,000" as cents. */
const Salary = z
  .string()
  .transform((value) => value.replace(/lkr|rs\.?|[,\s]/gi, ""))
  .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/))
  .transform((value) => Math.round(Number(value) * 100))
  .refine((lkr) => lkr > 0);

export async function saveTeamMember(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const input = PersonFields.safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter a name and a position.");
  const id = Id.safeParse(form.get("id"));
  const salary = Salary.or(z.literal("")).safeParse(form.get("salary") ?? "");
  if (!salary.success) return no("Please check the salary, or leave it empty for now.");
  const db = getDb();
  const saved = await savePerson(db, id.success ? id.data : null, {
    ...input.data,
    clocksIn: form.get("clocksIn") === "on",
  });
  if (!saved) return no(TAKEN);
  const { name, position } = saved;
  if (salary.data && !id.success && who.can.includes("salaries")) {
    await setSalary(db, saved.id, todayInSriLanka(), salary.data);
  }
  await log(db, who, `${id.success ? "Changed" : "Added"} the staff member ${name}, ${position}`);
  return yes(id.success ? "Saved." : `${name} is on the list.`);
}

export async function removeTeamMember(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const db = getDb();
  const gone = await removePerson(db, Id.parse(form.get("id")));
  if (gone) await log(db, who, `Took the staff member ${gone.name} off the list`);
  return yes("Removed.");
}

export async function bringBackTeamMember(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const db = getDb();
  const back = await bringBack(db, Id.parse(form.get("id")));
  if (!back) return no(TAKEN);
  await log(db, who, `Put the staff member ${back.name} back on the list`);
  return yes("Back on the list.");
}

/** The activity log says that it changed, but not the amount, because more people can read that. */
export async function saveSalary(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("salaries");
  const input = z
    .object({ id: Id, salary: Salary, from: z.iso.date() })
    .safeParse(Object.fromEntries(form));
  if (!input.success || input.data.from > todayInSriLanka()) {
    return no("Please check the salary and the day.");
  }
  const { id, salary, from } = input.data;
  const db = getDb();
  const person = (await readTeam(db)).find((p) => p.active && p.id === id);
  if (!person) return no("They no longer work here.");
  await setSalary(db, id, from, salary);
  await log(db, who, `Set the salary of ${person.name}`);
  return yes("Saved.");
}
