"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { Id, no, Photo, yes, type Result } from "../forms";
import { requireStaff } from "../session";
import { getDb } from "@/db";
import { repeatingJobs } from "@/db/schema";
import { todayInSriLanka } from "@/lib/dates";
import {
  addFound,
  addJob,
  endFound,
  makeJobs,
  setJobDone,
} from "@/lib/jobs";
import { addPhoto } from "@/lib/photos";
import { log } from "@/lib/staff";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const Room = z.literal("").or(Id).default("");

export async function newJob(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const input = z
    .object({
      what: text(3, 300),
      room: Room,
      day: z.iso.date(),
      every: z.coerce.number().int().min(0).max(366),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write what there is to do, and check the day.");
  const { what, room, day, every } = input.data;
  const db = getDb();
  const roomId = room === "" ? null : room;
  if (every > 0) {
    await db.insert(repeatingJobs).values({ what, roomId, every, next: day });
    await makeJobs(db, todayInSriLanka());
  } else {
    await addJob(db, { what, roomId, day, who: who.name });
  }
  await log(db, who, `Added the job “${what}”`);
  return yes(day > todayInSriLanka() ? "Saved. It is on the list from that day." : "Added.");
}

export async function finishJob(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs", "bookings");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("That didn’t work. Please try again.");
  const isDone = form.get("do") !== "open";
  const db = getDb();
  const job = await setJobDone(db, id.data, isDone ? who.name : null);
  if (job) await log(db, who, `${isDone ? "Did" : "Reopened"} the job “${job.what}”`);
  return yes(isDone ? "Done. Thank you." : "It is back on the list.");
}

export async function stopRepeating(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("That didn’t work. Please try again.");
  const db = getDb();
  const [job] = await db
    .update(repeatingJobs)
    .set({ active: false })
    .where(eq(repeatingJobs.id, id.data))
    .returning();
  await log(db, who, `Stopped the repeating job “${job?.what}”`);
  return yes("It won’t come back.");
}

export async function newFound(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const input = z
    .object({
      what: text(2, 200),
      place: text(1, 120),
      day: z.iso.date(),
      note: text(0, 500),
      photo: Photo,
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write what it is and where it was.");
  const { photo, ...item } = input.data;
  if (photo === undefined) return no("That photo can’t be used. Please try another.");
  const db = getDb();
  const id = await addFound(db, { ...item, who: who.name });
  if (photo) await addPhoto(db, { kind: "found", ref: id, who: who.name, jpeg: photo });
  await log(db, who, `Found “${item.what}”, ${item.place}`);
  return yes("Saved.");
}

export async function closeFound(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const input = z
    .object({ id: Id, do: z.enum(["kept", "returned", "gone"]) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("That didn’t work. Please try again.");
  const db = getDb();
  await endFound(db, input.data.id, input.data.do, who.name, todayInSriLanka());
  await log(db, who, `Lost property ${input.data.id}: ${input.data.do}`);
  return yes("Saved.");
}
