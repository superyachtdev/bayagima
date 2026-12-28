"use server";

import { z } from "zod";
import { Id, Money, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { cashIn, closeDays, readClosing } from "@/lib/day-close";
import { todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import {
  isJpeg,
  LARGEST_PHOTO,
  readRoomsToday,
  reportFault,
  setCleaner,
  setCleaning,
  setFixed,
} from "@/lib/housekeeping";
import { getServices } from "@/lib/offer";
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
  if (cleaning.data === "checked" && who.role === "housekeeping") {
    return no("Someone from the front desk checks the room.");
  }
  const db = getDb();
  await setCleaning(db, room.id, cleaning.data, todayInSriLanka());
  await log(db, who, `Marked ${room.name} as ${cleaning.data}`);
  return yes(`${room.name} is ${cleaning.data}.`);
}

export async function assignRoom(_: Result, form: FormData): Promise<Result> {
  await requireStaff();
  const db = getDb();
  const [room, people] = await Promise.all([roomOf(form.get("room")), listStaff(db)]);
  if (!room) return no("That room no longer exists.");
  const person = people.find((p) => p.id === Number(form.get("cleaner")));
  await setCleaner(db, room.id, person?.id ?? null);
  return yes(person ? `${person.name} cleans ${room.name}.` : `Nobody is down for ${room.name}.`);
}

const JPEG = "data:image/jpeg;base64,";

export async function reportRepair(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("housekeeping");
  const input = z
    .object({
      room: z.literal("").or(Id),
      what: z.string().trim().min(3).max(500),
      urgent: z.literal("on").optional(),
      photo: z
        .string()
        .max(Math.ceil((LARGEST_PHOTO * 4) / 3) + JPEG.length)
        .default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write what is wrong.");
  const { room: roomId, what, urgent, photo: sent } = input.data;
  const room = roomId === "" ? null : await roomOf(roomId);
  if (room === undefined) return no("That room no longer exists.");
  let photo: Buffer | null = null;
  if (sent) {
    photo = sent.startsWith(JPEG) ? Buffer.from(sent.slice(JPEG.length), "base64") : null;
    if (!photo || !isJpeg(photo)) return no("That photo can’t be used. Please try another.");
  }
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
  const who = await requireStaff("housekeeping");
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
  const who = await requireStaff("manager");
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
