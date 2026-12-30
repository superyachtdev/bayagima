"use server";

import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import {
  copyWeekBefore,
  handOver,
  notSick,
  planShift,
  removeHours,
  saveHours,
  unplanShift,
} from "@/lib/roster";
import { log } from "@/lib/staff";
import { readTeam } from "@/lib/team";

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const TimesInput = z.object({ from: Time, until: Time }).refine((t) => t.from !== t.until);
const Spot = z.object({ person: Id, day: z.iso.date() });
const SHORT = { weekday: "short", day: "numeric", month: "short" } as const;

/** The person and day a form is about. */
async function spotOf(form: FormData) {
  const { person: id, day } = Spot.parse(Object.fromEntries(form));
  const team = await readTeam(getDb());
  const person = team.find((p) => p.id === id);
  if (!person) throw new Error("Nobody has that number");
  return { team, person, day, on: formatDay(day, SHORT) };
}

/** Everything that the window of a shift can do. The button says what. */
export async function changeRoster(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const db = getDb();
  const { team, person, day, on } = await spotOf(form);
  const what = String(form.get("do"));

  if (what === "remove") {
    await unplanShift(db, person.id, day);
    await log(db, who, `Took ${person.name} off the roster on ${on}`);
    return yes("Removed.");
  }
  if (what === "back") {
    await notSick(db, person.id, day);
    await log(db, who, `${person.name} is not sick on ${on}`);
    return yes("Saved.");
  }
  if (!person.active) return no(`${person.name} no longer works here.`);
  if (what.startsWith("give")) {
    const other = team.find((p) => p.active && String(p.id) === what.slice(5));
    const sick = form.get("sick") === "on";
    if (!other && !sick) return no("Choose who takes the shift.");
    if (!(await handOver(db, person.id, day, other?.id ?? null, sick))) {
      return no("That didn’t work, because the roster has just changed. Close this and look again.");
    }
    const taken = other ? `${other.name} works for ${person.name}` : `Nobody works for ${person.name} yet`;
    await log(db, who, `${taken} on ${on}${sick ? ", who is sick" : ""}`);
    return yes("Saved.");
  }
  // "07:00-15:00" from a button, or the times that were typed.
  const [from, until] = what.includes("-") ? what.split("-") : [form.get("from"), form.get("until")];
  const times = TimesInput.safeParse({ from, until });
  if (!times.success) return no("Please enter when the shift starts and ends.");
  await planShift(db, person.id, day, times.data);
  await log(db, who, `Planned ${person.name} on ${on}, ${times.data.from} to ${times.data.until}`);
  return yes("Saved.");
}

export async function copyLastWeek(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const db = getDb();
  const monday = z.iso.date().parse(form.get("week"));
  const added = await copyWeekBefore(db, monday);
  if (added === 0) return no("There was nothing to copy into empty days.");
  await log(db, who, `Copied the roster to the week of ${formatDay(monday, SHORT)}`);
  return yes(added === 1 ? "Copied 1 shift." : `Copied ${added} shifts.`);
}

export async function correctHours(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("team");
  const db = getDb();
  const { person, day, on } = await spotOf(form);
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    await removeHours(db, id.data);
    await log(db, who, `Removed hours of ${person.name} on ${on}`);
    return yes("Removed.");
  }
  const times = TimesInput.safeParse({ from: form.get("from"), until: form.get("until") });
  if (!times.success || day > todayInSriLanka()) return no("Please check the day and the times.");
  const wrong = await saveHours(db, id.success ? id.data : null, person.id, day, times.data);
  if (wrong) return no(wrong);
  const { from, until } = times.data;
  await log(db, who, `${id.success ? "Corrected" : "Added"} hours of ${person.name} on ${on}: ${from} to ${until}`);
  return yes("Saved.");
}
