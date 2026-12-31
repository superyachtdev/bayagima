"use server";

import { z } from "zod";
import { Id, Money, no, Photo, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { cashIn, closeDays, readClosing } from "@/lib/day-close";
import { todayInSriLanka } from "@/lib/dates";
import { readSettings, saveSettings } from "@/lib/hotel-settings";
import {
  assignRooms,
  cleanWithList,
  listFor,
  readRoomsToday,
  reportFault,
  setCleaner,
  setCleaning,
  setFixed,
  shareOut,
} from "@/lib/housekeeping";
import { getServices } from "@/lib/offer";
import { addPhoto } from "@/lib/photos";
import { money } from "@/lib/rates";
import { listStaff, log } from "@/lib/staff";

/** Cleaning, repairs and closing the day. */

const roomOf = async (id: unknown) => {
  const rooms = await readRoomsToday(getDb(), todayInSriLanka());
  return rooms.find((r) => r.room.id === Number(id))?.room;
};

export async function markRoom(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("housekeeping");
  const cleaning = z.enum(["dirty", "clean", "checked"]).safeParse(form.get("cleaning"));
  const room = await roomOf(form.get("room"));
  if (!room || !cleaning.success) return no("That didn’t work. Please try again.");
  if (cleaning.data === "checked" && !who.can.includes("room-checks")) {
    return no("Someone else checks the room.");
  }
  const db = getDb();
  await setCleaning(db, room.id, cleaning.data, todayInSriLanka());
  await log(db, who, `Marked ${room.name} as ${cleaning.data}`);
  return yes(`${room.name} is ${cleaning.data}.`);
}

/** Cleaned with the checklist. Everything on it has to be ticked. */
export async function finishRoom(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("housekeeping");
  const db = getDb();
  const today = todayInSriLanka();
  const [all, settings] = await Promise.all([readRoomsToday(db, today), readSettings(db)]);
  const found = all.find((r) => r.room.id === Number(form.get("room")));
  if (!found) return no("That room no longer exists.");
  const ticked = form.getAll("tick").map(String);
  const list = listFor(settings, found);
  const missing = list.filter((item) => !ticked.includes(item));
  if (missing.length > 0) return no(`Not ticked yet: ${missing.join(", ")}.`);
  const photo = Photo.safeParse(form.get("photo") ?? "").data;
  if (photo === undefined) return no("That photo can’t be used. Please try another.");
  const id = await cleanWithList(db, found.room.id, list, who.name, today);
  if (photo) await addPhoto(db, { kind: "cleaning", ref: id, who: who.name, jpeg: photo });
  await log(db, who, `Cleaned ${found.room.name} with the checklist`);
  return yes(`${found.room.name} is clean.`);
}

export async function saveCleanLists(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("room-checks");
  const read = (name: string) =>
    z
      .array(z.string().max(120))
      .max(30)
      .safeParse(
        String(form.get(name) ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      );
  const [leaving, staying] = [read("leaving"), read("staying")];
  if (!leaving.success || !staying.success) return no("Please keep each list to 30 short lines.");
  const db = getDb();
  await saveSettings(db, { cleanLeaving: leaving.data, cleanStaying: staying.data });
  await log(db, who, "Changed the cleaning checklists");
  return yes("Saved.");
}

/** Shares today's rooms out between the people who are ticked. */
export async function shareRooms(_: Result, form: FormData): Promise<Result> {
  await requireStaff("room-checks");
  const db = getDb();
  const [rooms, people] = await Promise.all([
    readRoomsToday(db, todayInSriLanka()),
    listStaff(db),
  ]);
  const ticked = form.getAll("cleaner").map(Number);
  const cleaners = people.filter((p) => ticked.includes(p.id)).map((p) => p.id);
  if (cleaners.length === 0) return no("Please tick who cleans today.");
  const shares = shareOut(rooms, cleaners);
  if (shares.length === 0) return no("There is nothing to clean.");
  await assignRooms(db, shares);
  return yes(`Shared out ${shares.length} rooms.`);
}

export async function assignRoom(_: Result, form: FormData): Promise<Result> {
  await requireStaff("room-checks");
  const db = getDb();
  const [room, people] = await Promise.all([roomOf(form.get("room")), listStaff(db)]);
  if (!room) return no("That room no longer exists.");
  const person = people.find((p) => p.id === Number(form.get("cleaner")));
  await setCleaner(db, room.id, person?.id ?? null);
  return yes(person ? `${person.name} cleans ${room.name}.` : `Nobody is down for ${room.name}.`);
}

export async function reportRepair(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const input = z
    .object({
      room: z.literal("").or(Id),
      what: z.string().trim().min(3).max(500),
      urgent: z.literal("on").optional(),
      photo: Photo,
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write what is wrong.");
  const { room: roomId, what, urgent, photo } = input.data;
  const room = roomId === "" ? null : await roomOf(roomId);
  if (room === undefined) return no("That room no longer exists.");
  if (photo === undefined) return no("That photo can’t be used. Please try another.");
  const db = getDb();
  await reportFault(db, {
    roomId: room?.id ?? null,
    what,
    urgent: urgent === "on",
    who: who.name,
    photo,
  });
  await log(db, who, `Reported a fault${room ? ` in ${room.name}` : ""}: ${what}`);
  return yes("Reported. Thank you.");
}

export async function markFixed(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("repairs");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("That didn’t work. Please try again.");
  const isFixed = form.get("do") === "fixed";
  const db = getDb();
  await setFixed(db, id.data, isFixed ? who.name : null);
  await log(db, who, `Marked fault ${id.data} as ${isFixed ? "fixed" : "not fixed"}`);
  return yes(isFixed ? "Marked as fixed." : "It is back on the list.");
}

// ---------------------------------------------------------------- closing the day

export async function closeBooks(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("close-day");
  const input = z
    .object({
      start: z.iso.date(),
      end: z.iso.date(),
      counted: z.literal("").or(Money).default(""),
      note: z.string().trim().max(1000).default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the cash you counted.");
  const { start, end, counted, note } = input.data;
  const db = getDb();
  const settings = await readSettings(db);
  const today = todayInSriLanka();
  const stripe = getServices(db)?.stripe ?? null;
  const { report, problems, currency } = await readClosing(db, stripe, { start, end }, settings);
  const expected = cashIn(report);
  if (counted === "" && report.payments.cash) return no("Please count the cash and enter it.");
  if (counted !== "" && counted !== expected) {
    const gap = money(Math.abs(counted - expected), currency);
    problems.push(`Cash: ${gap} ${counted > expected ? "too much" : "missing"}`);
  }
  if (problems.length > 0 && !note) {
    return no(`Something does not add up. Please write a note about it. ${problems.join(". ")}.`);
  }
  const closing = { who: who.name, note, countedCents: counted === "" ? null : counted, problems };
  if (!(await closeDays(db, { start, end }, closing, settings, today))) {
    return no("Something changed in the meantime. Please look at the numbers again.");
  }
  await log(db, who, `Closed the books from ${start} to ${end}`);
  return yes("Closed. What is added from now on counts for the next day.");
}
