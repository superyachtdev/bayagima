"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { Id, Money, no, Period, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import { describeStay, letGo, nameOf, readBooking, startBooking } from "@/lib/bookings";
import { nightsBetween, todayInSriLanka } from "@/lib/dates";
import { addStay, closeRoom, moveStay, readStay, reopenRoom, takePayment } from "@/lib/front-desk";
import { readGuest, saveGuest } from "@/lib/guests";
import { addRoom, addRoomType, HOTEL, readHotel, renameRoom, retireRoom } from "@/lib/hotel";
import { getServices } from "@/lib/offer";
import { readRoomType, saveRoomType } from "@/lib/rate-store";
import { money, quote } from "@/lib/rates";
import { siteUrl } from "@/lib/site-url";
import { log } from "@/lib/staff";

const text = (max: number) => z.string().trim().max(max).default("");
const Email = text(254)
  .transform((value) => value.toLowerCase())
  .refine((value) => value === "" || z.email().safeParse(value).success);
const Dates = z
  .object({ arrive: z.iso.date(), leave: z.iso.date() })
  .refine((d) => d.arrive < d.leave && nightsBetween(d.arrive, d.leave) <= 90)
  .transform((d) => ({ start: d.arrive, end: d.leave }));
/** A choice in the list of rooms: "hotel-1:2" is one room, and "hotel-1:" is any of that type. */
const RoomChoice = z
  .string()
  .regex(/^[\w-]+:\d*$/)
  .transform((value) => {
    const [roomTypeId, unit] = value.split(":");
    return { roomTypeId, unit: unit ? Number(unit) : undefined };
  });

/** The room type, only if it belongs to the hotel. */
async function hotelType(id: string) {
  const found = await readRoomType(getDb(), id).catch(() => null);
  return found?.room.propertyId === HOTEL ? found : null;
}

const pageOf = (id: string) => `/staff/bookings/${id}`;

// ---------------------------------------------------------------- bookings

export async function newBooking(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const fields = Object.fromEntries(form);
  const dates = Dates.safeParse(fields);
  if (!dates.success) return no("Please check the dates.");
  const input = z
    .object({
      room: RoomChoice,
      adults: z.coerce.number().int().min(1),
      children: z.coerce.number().int().min(0),
      name: text(120).pipe(z.string().min(2)),
      email: Email,
      phone: text(40),
      note: text(1000),
      guest: z.uuid().or(z.string().regex(/^[0-9a-f]{32}$/)).optional(),
      pay: z.enum(["later", "link"]),
      agreed: z.literal("").or(Money).default(""),
    })
    .safeParse(fields);
  if (!input.success) return no("Please check the guest’s name and email, and the price.");
  const { room: choice, pay, agreed, guest, ...person } = input.data;
  const stay = dates.data;
  if (stay.start < todayInSriLanka()) return no("Those dates have passed.");
  const found = await hotelType(choice.roomTypeId);
  if (!found) return no("Please choose a room.");
  const { room, rates } = found;
  if (person.adults + person.children > room.maxGuests) {
    return no(`${room.name} sleeps ${room.maxGuests} at most.`);
  }
  if (agreed !== "" && who.role !== "manager") return no("Only a manager can agree another price.");

  const db = getDb();
  const price = quote(rates, stay.start, stay.end);
  let id: string | null = null;
  if (pay === "link") {
    if (agreed !== "") return no("A payment link is always for the normal price.");
    if (!person.email || person.phone.length < 5) {
      return no("A payment link needs the guest’s email and phone number.");
    }
    if (!room.terms) return no("Write the hotel’s cancellation terms on the Rates page first.");
    const services = getServices(db);
    if (!services) return no("Stripe is not set up yet, so there are no payment links.");
    try {
      const started = await startBooking(
        services,
        {
          ...person,
          arrive: stay.start,
          leave: stay.end,
          room: room.id,
          total: price.totalCents,
        },
        await siteUrl(),
        new Date(),
        { unit: choice.unit },
      );
      if (!started.ok) {
        return no(
          started.reason === "taken"
            ? "That room has just been taken. Please choose another."
            : "A payment link can’t be made for those dates.",
        );
      }
      id = started.id;
    } catch (error) {
      console.error("Payment link failed:", nameOf(error));
      return no("Stripe didn’t answer, so nothing was booked. Please try again.");
    }
  } else {
    const known = guest && (await readGuest(db, guest));
    id = await addStay(db, {
      ...person,
      roomTypeId: room.id,
      unit: choice.unit,
      stay,
      currency: rates.currency,
      totalCents: agreed === "" ? price.totalCents : agreed,
      terms: room.terms,
      guestId: known ? guest : undefined,
    });
    if (!id) return no("That room has just been taken. Please choose another.");
  }
  const booking = (await readBooking(db, id))!;
  await log(
    db,
    who,
    `Added booking ${booking.reference}: ${room.name}, ${describeStay(booking)}, ${money(booking.totalCents, booking.currency)}${pay === "link" ? ", with a payment link" : ""}`,
  );
  redirect(pageOf(id));
}

export async function moveBooking(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const fields = Object.fromEntries(form);
  const dates = Dates.safeParse(fields);
  if (!dates.success) return no("Please check the dates.");
  const input = z
    .object({
      id: z.uuid(),
      room: RoomChoice,
      price: z.enum(["keep", "normal", "agreed"]).default("keep"),
      agreed: z.literal("").or(Money).default(""),
    })
    .safeParse(fields);
  if (!input.success) return no("Please check the room and the price.");
  const { id, room: choice, price, agreed } = input.data;
  const db = getDb();
  const [before, found] = await Promise.all([readStay(db, id), hotelType(choice.roomTypeId)]);
  if (!before || !found || !choice.unit) return no("Please choose a room.");
  const { booking } = before;
  if (booking.adults + booking.children > found.room.maxGuests) {
    return no(`${found.room.name} sleeps ${found.room.maxGuests} at most.`);
  }

  let totalCents = booking.totalCents;
  if (booking.status === "confirmed" && price === "normal") {
    totalCents = quote(found.rates, dates.data.start, dates.data.end).totalCents;
  } else if (booking.status === "confirmed" && price === "agreed") {
    if (who.role !== "manager") return no("Only a manager can agree another price.");
    if (agreed === "") return no("Please enter the agreed total.");
    totalCents = agreed;
  }
  const room = { roomTypeId: choice.roomTypeId, unit: choice.unit };
  if (!(await moveStay(db, id, { room, stay: dates.data, totalCents }))) {
    return no("That room is not free on all of those nights, so nothing was changed.");
  }
  const after = (await readStay(db, id))!;
  await log(
    db,
    who,
    `Changed booking ${booking.reference} to ${after.room?.name}, ${describeStay(after.booking)}, ${money(totalCents, booking.currency)}`,
  );
  return yes(`Changed. The total is ${money(totalCents, booking.currency)}.`);
}

const METHODS = ["cash", "card machine", "bank transfer"] as const;

export async function recordPayment(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const input = z
    .object({
      id: z.uuid(),
      amount: Money.refine((cents) => cents > 0),
      method: z.enum(METHODS),
      way: z.enum(["in", "back"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the amount.");
  const { id, amount, method, way } = input.data;
  const db = getDb();
  const booking = await takePayment(db, id, way === "in" ? amount : -amount);
  if (!booking) {
    return no(
      way === "in" ? "That is more than the guest still owes." : "That is more than we owe the guest.",
    );
  }
  const sum = money(amount, booking.currency);
  const did = way === "in" ? "Took" : "Gave back";
  await log(db, who, `${did} ${sum} for ${booking.reference}, by ${method}`);
  return yes(`Saved. ${sum} ${way === "in" ? "received" : "given back"}.`);
}

/** Stops waiting for a guest who was sent a payment link or is on the payment page. */
export async function stopWaiting(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const db = getDb();
  const services = getServices(db);
  const stay = await readStay(db, String(form.get("id") ?? ""));
  if (!stay || !services) return no("That didn’t work. Please try again.");
  try {
    await letGo(services, stay.booking.id);
  } catch (error) {
    console.error("Could not close a payment page:", nameOf(error));
    return no("Stripe didn’t answer. Please try again.");
  }
  const { status } = (await readBooking(db, stay.booking.id))!;
  if (status !== "expired") return no("The guest has just paid, so the booking stands.");
  await log(db, who, `Stopped waiting for payment of ${stay.booking.reference}`);
  return yes("The room is free again.");
}

// ---------------------------------------------------------------- closed rooms

export async function closeRoomFor(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const fields = Object.fromEntries(form);
  const period = Period.safeParse(fields);
  const room = RoomChoice.safeParse(fields.room);
  const why = text(200).safeParse(fields.why);
  if (!period.success || !why.success) return no("Please choose the first and the last night.");
  const { rooms } = await allRooms();
  const chosen = room.success
    ? rooms.find((r) => r.roomTypeId === room.data.roomTypeId && r.unit === room.data.unit)
    : undefined;
  if (!chosen) return no("Please choose a room.");
  const db = getDb();
  if (!(await closeRoom(db, chosen, period.data, why.data))) {
    return no(`${chosen.name} is taken on some of those nights. Move that booking first.`);
  }
  const { start, end } = period.data;
  await log(db, who, `Closed ${chosen.name}, ${describeStay({ startsOn: start, endsOn: end })}`);
  return yes(`${chosen.name} is closed on those nights.`);
}

export async function openAgain(form: FormData): Promise<void> {
  const who = await requireStaff();
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  if (stay && (await reopenRoom(db, stay.booking.id))) {
    await log(db, who, `Opened ${stay.room?.name} again, ${describeStay(stay.booking)}`);
  }
  redirect("/staff/calendar");
}

// ---------------------------------------------------------------- guests

export async function editGuest(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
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
  const { id, email, ...details } = input.data;
  const db = getDb();
  if (!(await saveGuest(db, id, { ...details, email: email || null }))) {
    return no("Another guest already has that email.");
  }
  // The log keeps no details, so a guest can be forgotten completely.
  await log(db, who, "Changed a guest’s profile");
  return yes("Saved.");
}

// ---------------------------------------------------------------- rooms

const allRooms = async () => {
  const { types } = await readHotel(getDb());
  return { rooms: types.flatMap((type) => type.rooms) };
};

export async function saveOpening(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const day = z.literal("").or(z.iso.date()).safeParse(form.get("opensOn"));
  if (!day.success) return no("Please check the date.");
  const db = getDb();
  await db
    .update(properties)
    .set({ opensOn: day.data || null })
    .where(eq(properties.id, HOTEL));
  await log(db, who, day.data ? `Set the hotel’s opening to ${day.data}` : "Removed the opening date");
  return yes(day.data ? "Saved." : "Saved. Guests can’t book until there is a date.");
}

export async function saveType(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const input = z
    .object({
      id: text(60),
      name: text(80).pipe(z.string().min(2)),
      beds: text(120),
      about: text(600),
      maxGuests: z.coerce.number().int().min(1).max(12),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the number of guests.");
  const { id, ...details } = input.data;
  const db = getDb();
  if (id) {
    if (!(await hotelType(id))) return no("That room type no longer exists.");
    await saveRoomType(db, id, details);
  } else {
    await addRoomType(db, details);
  }
  await log(db, who, `${id ? "Changed" : "Added"} the room type ${details.name}`);
  return yes(id ? "Saved." : "Added. Now add its rooms, and set its rates.");
}

export async function newRoom(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const name = text(60).pipe(z.string().min(1)).safeParse(form.get("name"));
  const type = await hotelType(String(form.get("type") ?? ""));
  if (!name.success || !type) return no("Please enter the room’s name or number.");
  const db = getDb();
  await addRoom(db, type.room.id, name.data);
  await log(db, who, `Added ${name.data}, ${type.room.name}`);
  return yes(`Added ${name.data}.`);
}

export async function editRoom(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const id = Id.safeParse(form.get("id"));
  const { rooms } = await allRooms();
  const room = rooms.find((r) => r.id === id.data);
  if (!room) return no("That room no longer exists.");
  const db = getDb();
  if (form.get("do") === "remove") {
    if (!(await retireRoom(db, room.id, todayInSriLanka()))) {
      return no("Someone is booked into this room. Move them first.");
    }
    await log(db, who, `Stopped using ${room.name}`);
    return yes(`${room.name} is no longer used.`);
  }
  const name = text(60).pipe(z.string().min(1)).safeParse(form.get("name"));
  if (!name.success) return no("Please enter the room’s name or number.");
  await renameRoom(db, room.id, name.data);
  await log(db, who, `Renamed ${room.name} to ${name.data}`);
  return yes("Saved.");
}
