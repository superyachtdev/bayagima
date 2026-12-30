"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { currentStaff, requireStaff, SESSION_COOKIE } from "./session";
import { getDb } from "@/db";
import { clockIn, log } from "@/lib/staff";
import { bringBack, endShift, removePerson, savePerson } from "@/lib/team";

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
  redirect(form.get("for") === "screen" ? "/staff/simple/screen" : "/staff/simple");
}

export async function clockOut(): Promise<void> {
  const who = await currentStaff();
  if (who?.shiftId) await endShift(getDb(), who.shiftId);
  redirect("/staff/clock-in");
}

const PersonFields = z.object({
  name: z.string().trim().min(1).max(80),
  position: z.string().trim().min(1).max(60),
});
const TAKEN = "Someone here already has that name. Add a last name, so you can tell them apart.";

export async function saveTeamMember(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const input = PersonFields.safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter a name and a position.");
  const id = Id.safeParse(form.get("id"));
  const db = getDb();
  const saved = await savePerson(db, id.success ? id.data : null, input.data);
  if (!saved) return no(TAKEN);
  const { name, position } = saved;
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
