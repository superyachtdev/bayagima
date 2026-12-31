"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, no, Period, Photo, yes, type Result } from "../forms";
import { requireStaff } from "../session";
import { getDb } from "@/db";
import { bookings } from "@/db/schema";
import { cancelBooking, nameOf, readBooking } from "@/lib/bookings";
import { formatDay, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { planRoomChange, readStay, saveContact } from "@/lib/front-desk";
import { HOTEL } from "@/lib/hotel";
import { getServices } from "@/lib/offer";
import {
  billCompany,
  payCommission,
  readPartner,
  retirePartner,
  savePartner,
} from "@/lib/partners";
import { addPhoto, listPhotos, removePhoto } from "@/lib/photos";
import { readRoomTypes } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import {
  addGroup,
  addRooms,
  MOST_ROOMS,
  nameRoom,
  readRoomGroup,
  releaseUnnamed,
  saveGroup,
} from "@/lib/room-groups";
import { SOURCE_NAMES } from "@/lib/sources";
import { log } from "@/lib/staff";

const text = (max: number) => z.string().trim().max(max).default("");
const Name = text(120).pipe(z.string().min(2));
const Email = text(254)
  .transform((value) => value.toLowerCase())
  .refine((value) => value === "" || z.email().safeParse(value).success);
const percent = z.coerce.number().int().min(0).max(90).default(0);

// ---------------------------------------------------------------- one booking

export async function markNoShow(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-refunds");
  const input = z.object({ id: z.uuid(), keep: Money }).safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter how much to keep, or 0.");
  const { id, keep } = input.data;
  const db = getDb();
  const stay = await readStay(db, id);
  if (!stay || stay.booking.startsOn > todayInSriLanka()) return no("This guest can still come.");
  const { booking: b } = stay;
  if (keep > b.paidCents) return no(`They paid ${money(b.paidCents, b.currency)}, so that is the most.`);
  try {
    const done = await cancelBooking(
      { db, stripe: getServices(db)?.stripe ?? null },
      id,
      b.paidCents - keep,
      { who: who.name, method: "card machine", noShow: true },
    );
    if (!done) return no("That didn’t work. Has the guest checked in after all?");
    await log(db, who, `${b.reference} did not come, kept ${money(keep, b.currency)}`);
    return yes(
      done.byHand > 0
        ? `Saved, and the room is free. Please give ${money(done.byHand, b.currency)} back on the card machine.`
        : "Saved, and the room is free.",
    );
  } catch (error) {
    console.error("Refund failed:", nameOf(error));
    return no("Stripe didn’t accept the refund, so nothing was changed.");
  }
}

export async function saveBookingContact(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const input = z
    .object({
      id: z.uuid(),
      name: Name,
      email: Email,
      phone: text(40),
      cameFrom: z.enum(["", ...SOURCE_NAMES]).default(""),
      partner: z.literal("").or(Id).default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the email.");
  const { id, partner: partnerId, cameFrom, ...person } = input.data;
  const db = getDb();
  const stay = await readStay(db, id);
  if (!stay) return no("That booking no longer exists.");
  const { booking: before } = stay;
  const partner = partnerId ? await readPartner(db, partnerId) : null;
  const isSame = before.partnerId === (partner?.id ?? null);
  if (!isSame && before.commissionPaidOn) return no("The agent has been paid for this stay already.");
  const wedding = before.roomGroupId ? await readRoomGroup(db, before.roomGroupId) : null;
  if (wedding) await nameRoom(db, wedding.group, id, person);
  const now = wedding ? (await readBooking(db, id))! : { ...before, ...person };
  const from =
    partner?.kind ?? (["agent", "company", "site"].includes(cameFrom) ? "" : cameFrom);
  const saved = await saveContact(db, id, {
    name: now.name,
    email: now.email,
    phone: now.phone,
    cameFrom: from,
    partnerId: partner?.id ?? null,
    // What was agreed with the agent then still counts.
    commissionPercent: isSame ? before.commissionPercent : (partner?.commissionPercent ?? 0),
  });
  if (!saved) return no("Only a booking that stands can be changed.");
  if (partner?.kind === "company" && !isSame) await billCompany(db, id, partner);
  await log(db, who, `Changed the guest’s details on ${before.reference}`);
  return yes("Saved.");
}

export async function splitRooms(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const input = z
    .object({ id: z.uuid(), from: z.iso.date(), room: z.string().regex(/^[\w-]+:\d+$/) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please choose the day and the room.");
  const { id, from, room } = input.data;
  const [roomTypeId, unit] = room.split(":");
  const db = getDb();
  if (!(await planRoomChange(db, id, { roomTypeId, unit: Number(unit) }, from, todayInSriLanka()))) {
    return no("That room is not free on all of those nights, or the day is not during the stay.");
  }
  const { booking, room: next } = (await readStay(db, id))!;
  const day = formatDay(from, { day: "numeric", month: "long" });
  await log(db, who, `Planned a move of ${booking.reference} to ${next?.name} on ${day}`);
  return yes(`They move to ${next?.name} on ${day}.`);
}

export async function addPaper(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  const name = text(80).safeParse(form.get("name") ?? "");
  const photo = Photo.safeParse(form.get("photo") ?? "").data;
  if (!stay || !name.success || !photo) return no("Please choose a photo.");
  const { id, reference } = stay.booking;
  if ((await listPhotos(db, "booking", id)).length >= 12) return no("There are 12 papers already.");
  await addPhoto(db, { kind: "booking", ref: id, name: name.data, who: who.name, jpeg: photo });
  await log(db, who, `Added a paper to ${reference}`);
  return yes("Added.");
}

export async function removePaper(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  const photo = Id.safeParse(form.get("photo"));
  if (!stay || !photo.success) return no("That didn’t work. Please try again.");
  await removePhoto(db, "booking", stay.booking.id, photo.data);
  await log(db, who, `Deleted a paper of ${stay.booking.reference}`);
  return yes("Deleted.");
}

// ---------------------------------------------------------------- agents and companies

export async function editPartner(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("partners");
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    const partner = await readPartner(db, id.data);
    await retirePartner(db, id.data);
    await log(db, who, `Took ${partner?.name} off the list of agents and companies`);
    redirect("/staff/bookings/partners");
  }
  const input = z
    .object({
      kind: z.enum(["agent", "company", "site"]),
      name: Name,
      contact: text(120),
      email: Email,
      phone: text(40),
      address: text(300),
      taxNumber: text(40),
      commissionPercent: percent,
      percentOff: percent,
      notes: text(2000),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name, the email and the percentages.");
  const saved = await savePartner(db, id.success ? id.data : null, input.data);
  await log(db, who, `${id.success ? "Changed" : "Added"} ${input.data.name}`);
  if (!id.success) redirect(`/staff/bookings/partners/${saved}`);
  return yes("Saved. Bookings from before keep what was agreed then.");
}

export async function markCommissionPaid(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("partners");
  const id = Id.safeParse(form.get("id"));
  const stays = z.array(z.uuid()).min(1).safeParse(form.getAll("stay"));
  if (!id.success || !stays.success) return no("Please tick the stays you have paid for.");
  const db = getDb();
  const partner = await readPartner(db, id.data);
  const count = await payCommission(db, id.data, stays.data, todayInSriLanka());
  await log(db, who, `Paid ${partner?.name} the commission for ${count} stays`);
  return yes("Saved as paid.");
}

// ---------------------------------------------------------------- weddings and other groups

const readWanted = (form: FormData, types: { id: string }[]) =>
  types.flatMap(({ id }) => {
    const count = z.coerce.number().int().min(0).max(MOST_ROOMS).catch(0).parse(form.get(`rooms-${id}`));
    return count > 0 ? [{ roomTypeId: id, count }] : [];
  });
const NOT_FREE = "There are not that many rooms free on all of those nights, so nothing was booked.";
const ReleaseOn = z.literal("").or(z.iso.date()).default("").transform((day) => day || null);

async function groupDates(form: FormData) {
  const period = Period.safeParse({ first: form.get("arrive"), last: form.get("last") });
  if (!period.success) return null;
  const { start, end } = period.data;
  return start >= todayInSriLanka() && nightsBetween(start, end) <= 60 ? period.data : null;
}

export async function newGroup(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const input = z
    .object({
      name: Name,
      organiser: Name,
      email: Email,
      phone: text(40),
      percentOff: percent,
      releaseOn: ReleaseOn,
      notes: text(2000),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the names, the email and the discount.");
  if (input.data.percentOff > 0 && !who.can.includes("agree-price")) {
    return no("Your login can’t give a discount.");
  }
  const stay = await groupDates(form);
  if (!stay) return no("Please check the dates. A group can stay for up to 60 nights.");
  const db = getDb();
  const wanted = readWanted(form, (await readRoomTypes(db, HOTEL)).map((t) => t.room));
  if (wanted.length === 0) return no("Please say how many rooms they need.");
  const id = await addGroup(db, { ...input.data, stay, wanted });
  if (!id) return no(NOT_FREE);
  await log(db, who, `Added the group ${input.data.name}`);
  redirect(`/staff/bookings/groups/${id}`);
}

export async function editGroup(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const input = z
    .object({ id: z.uuid(), name: Name, releaseOn: ReleaseOn, notes: text(2000) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the date.");
  const { id, ...to } = input.data;
  const db = getDb();
  await saveGroup(db, id, to);
  await log(db, who, `Changed the group ${to.name}`);
  return yes("Saved.");
}

export async function moreRooms(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const db = getDb();
  const found = await readRoomGroup(db, String(form.get("id") ?? ""));
  if (!found) return no("That group no longer exists.");
  const stay = await groupDates(form);
  if (!stay) return no("Please check the dates.");
  const wanted = readWanted(form, (await readRoomTypes(db, HOTEL)).map((t) => t.room));
  if (wanted.length === 0) return no("Please say how many rooms they need.");
  if (!(await addRooms(db, found.group, stay, wanted))) return no(NOT_FREE);
  await log(db, who, `Added rooms to the group ${found.group.name}`);
  return yes("Added.");
}

export async function setSleeper(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const input = z
    .object({ id: z.uuid(), group: z.uuid(), name: Name, email: Email, phone: text(40) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the email.");
  const { id, group: groupId, ...person } = input.data;
  const db = getDb();
  const found = await readRoomGroup(db, groupId);
  const room = found?.rooms.find((r) => r.booking.id === id);
  if (!found || !room || !(await nameRoom(db, found.group, id, person))) {
    return no("That room is no longer part of the group.");
  }
  await log(db, who, `Named the guest of ${room.booking.reference} in ${found.group.name}`);
  return yes("Saved.");
}

export async function giveBack(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-refunds");
  const db = getDb();
  const found = await readRoomGroup(db, String(form.get("id") ?? ""));
  if (!found) return no("That group no longer exists.");
  const count = await releaseUnnamed(db, found.group.id, who.name);
  if (count === 0) return no("There is no such room. Rooms that something was paid for stay.");
  await log(db, who, `Gave back ${count} rooms of ${found.group.name}`);
  return yes(count === 1 ? "One room is free again." : `${count} rooms are free again.`);
}

/** The code of the lock on their door, which the guest sees on their booking page. */
export async function saveDoorCode(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const input = z
    .object({ id: z.string().max(40), doorCode: z.string().trim().max(40) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("That is too long.");
  const db = getDb();
  const [saved] = await db
    .update(bookings)
    .set({ doorCode: input.data.doorCode })
    .where(and(eq(bookings.id, input.data.id), eq(bookings.status, "confirmed"), isNull(bookings.leftAt)))
    .returning({ reference: bookings.reference });
  if (!saved) return no("This guest has left already.");
  await log(db, who, `Set the door code of booking ${saved.reference}`);
  return yes("Saved.");
}
