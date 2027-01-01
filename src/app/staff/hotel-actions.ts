"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { Id, Money, no, Period, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import { describeStay, letGo, nameOf, readBooking, saveBooking, startBooking } from "@/lib/bookings";
import { addDays, formatTime, momentInSriLanka, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { addStay, ENTER_LATE, closeRoom, moveStay, readStay, reopenRoom } from "@/lib/front-desk";
import { changeHold, endHold, holdRoom } from "@/lib/holds";
import { readGuest } from "@/lib/guests";
import { addRoom, addRoomType, HOTEL, readHotel, renameRoom, retireRoom } from "@/lib/hotel";
import { getServices } from "@/lib/offer";
import { billCompany, readPartner } from "@/lib/partners";
import { SOURCE_NAMES } from "@/lib/sources";
import { readPlans, readRoomType, saveRoomType } from "@/lib/rate-store";
import { money, priceLines, quote } from "@/lib/rates";
import { sendBookingEmails } from "@/lib/booking-emails";
import { siteUrl } from "@/lib/site-url";
import { publishableKey } from "@/lib/stripe";
import { log } from "@/lib/staff";

const text = (max: number) => z.string().trim().max(max).default("");
const Email = text(254)
  .transform((value) => value.toLowerCase())
  .refine((value) => value === "" || z.email().safeParse(value).success);
const Dates = z
  .object({ arrive: z.iso.date(), leave: z.iso.date() })
  .refine((d) => d.arrive <= d.leave && nightsBetween(d.arrive, d.leave) <= 90)
  // Someone who leaves on the same day still takes the room for that night.
  .transform(({ arrive, leave }) => {
    const sameDay = arrive === leave;
    return { stay: { start: arrive, end: sameDay ? addDays(arrive, 1) : leave }, leave, sameDay };
  });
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

const NO_PRICE = "Your login can’t agree another price.";
const pageOf = (id: string) => `/staff/bookings/${id}`;

// ---------------------------------------------------------------- bookings

export async function newBooking(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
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
      plan: text(12),
      cameFrom: z.enum(["", ...SOURCE_NAMES]).default(""),
      partner: z.literal("").or(Id).default(""),
      confirm: z.literal("on").optional(),
      hold: z.uuid().optional(),
    })
    .safeParse(fields);
  if (!input.success) return no("Please check the guest’s name and email, and the price.");
  const { room: choice, pay, agreed, guest, plan: planId, confirm, cameFrom, partner: partnerId, hold, ...person } = input.data;
  const { stay, leave, sameDay } = dates.data;
  const today = todayInSriLanka();
  if (leave < today || stay.start < addDays(today, pay === "link" ? 0 : -ENTER_LATE)) {
    return no("Those dates have passed.");
  }
  const found = await hotelType(choice.roomTypeId);
  if (!found) return no("Please choose a room.");
  const { room, rates } = found;
  if (person.adults + person.children > room.maxGuests) {
    return no(`${room.name} sleeps ${room.maxGuests} at most.`);
  }
  if (agreed !== "" && !who.can.includes("agree-price")) return no(NO_PRICE);

  const db = getDb();
  const plan = planId ? (await readPlans(db)).find((p) => String(p.id) === planId) : null;
  if (plan === undefined) return no("That rate is no longer offered. Please open this page again.");
  const partner = partnerId ? await readPartner(db, partnerId) : null;
  const reached = {
    cameFrom: partner?.kind ?? cameFrom,
    partnerId: partner?.id,
    commissionPercent: partner?.commissionPercent,
  };
  const party = { adults: person.adults, children: person.children };
  const offerPercent = partner?.percentOff;
  const price = quote(rates, stay.start, stay.end, { party, plan, offerPercent });
  const held = hold ? await readStay(db, hold) : null;
  let id: string | null = null;
  if (pay === "link") {
    if (sameDay) return no("A payment link needs at least one night. Take the money at the desk.");
    if (agreed !== "") return no("A payment link is always for the normal price.");
    if (!person.email || person.phone.length < 5) {
      return no("A payment link needs the guest’s email and phone number.");
    }
    if (!room.terms) return no("Write the hotel’s cancellation terms on the Rates page first.");
    const services = getServices(db);
    if (!services || !publishableKey()) {
      return no("Stripe is not set up yet, so there are no payment links.");
    }
    try {
      const started = await startBooking(
        services,
        {
          ...person,
          arrive: stay.start,
          leave: stay.end,
          room: room.id,
          total: price.totalCents,
          plan: planId,
        },
        await siteUrl(),
        new Date(),
        { unit: choice.unit, percentOff: offerPercent, hold, ...reached },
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
      // The link had already taken the place of the hold, so that goes back.
      if (held?.room && held.booking.status === "on-hold" && !(await readBooking(db, held.booking.id))) {
        await saveBooking(db, held.booking, [held.room.unit]);
      }
      return no("Stripe didn’t answer, so nothing was booked. Please try again.");
    }
  } else {
    const known = guest && (await readGuest(db, guest));
    id = await addStay(db, {
      ...person,
      roomTypeId: room.id,
      unit: choice.unit,
      stay,
      sameDay,
      currency: rates.currency,
      totalCents: agreed === "" ? price.totalCents : agreed,
      terms: plan?.terms || room.terms,
      planId: plan?.id,
      planName: plan?.name,
      priceLines: agreed === "" ? priceLines(price, rates.currency) : [],
      confirm: !!confirm,
      hold,
      guestId: known ? guest : undefined,
      ...reached,
    });
    if (!id) return no("That room has just been taken. Please choose another.");
  }
  const booking = (await readBooking(db, id))!;
  if (partner?.kind === "company") await billCompany(db, id, partner);
  await log(
    db,
    who,
    `Added booking ${booking.reference}: ${room.name}, ${describeStay(booking)}, ${money(booking.totalCents, booking.currency)}${pay === "link" ? ", with a payment link" : ""}${held ? `, from hold ${held.booking.reference}` : ""}`,
  );
  if (confirm) await sendBookingEmails(db);
  redirect(pageOf(id));
}

export async function moveBooking(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book", "close-rooms");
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
  const isClosed = booking.status === "closed";
  if (!who.can.includes(isClosed ? "close-rooms" : "book")) {
    return no("Your login can’t change this.");
  }
  const { stay, sameDay } = dates.data;
  if (isClosed && sameDay) return no("Please close the room for at least one night.");
  if (booking.adults + booking.children > found.room.maxGuests) {
    return no(`${found.room.name} sleeps ${found.room.maxGuests} at most.`);
  }

  let totalCents = booking.totalCents;
  if (booking.status === "confirmed" && price === "normal") {
    const { adults, children, planId } = booking;
    const plan = planId ? (await readPlans(db)).find((p) => p.id === planId) : null;
    if (plan === undefined) {
      return no(`The rate “${booking.planName}” is no longer offered. Keep the price or agree one.`);
    }
    const party = { adults, children };
    totalCents = quote(found.rates, stay.start, stay.end, { party, plan }).totalCents;
  } else if (booking.status === "confirmed" && price === "agreed") {
    if (!who.can.includes("agree-price")) return no(NO_PRICE);
    if (agreed === "") return no("Please enter the agreed total.");
    totalCents = agreed;
  }
  const room = { roomTypeId: choice.roomTypeId, unit: choice.unit };
  const hasPrice = booking.status === "confirmed";
  const { arrivedAt, startsOn } = booking;
  if (arrivedAt && stay.start !== startsOn) {
    return no("The guest has checked in, so the day of arrival stays as it is.");
  }
  if (!(await moveStay(db, id, { room, stay, sameDay, totalCents }, todayInSriLanka()))) {
    return no(
      totalCents === booking.totalCents
        ? "That room is not free on all of those nights, so nothing was changed."
        : "Nothing was changed. The room is not free on all of those nights, or the bill has an invoice.",
    );
  }
  const after = (await readStay(db, id))!;
  await log(
    db,
    who,
    `Changed booking ${booking.reference} to ${after.room?.name}, ${describeStay(after.booking)}${hasPrice ? `, ${money(totalCents, booking.currency)}` : ""}`,
  );
  return yes(hasPrice ? `Changed. The total is ${money(totalCents, booking.currency)}.` : "Changed.");
}

/** Stops waiting for a guest who was sent a payment link or is on the payment page. */
export async function stopWaiting(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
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

// ---------------------------------------------------------------- rooms on hold

const Hold = z.object({
  name: text(120).pipe(z.string().min(2)),
  phone: text(40),
  note: text(1000),
  day: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

/** What someone typed about a hold, or what is wrong with it. */
function readHold(fields: Record<string, unknown>, arrive: string) {
  const input = Hold.safeParse(fields);
  if (!input.success) return "Please enter a name, and the day and time the hold ends.";
  const { day, time, ...who } = input.data;
  const until = momentInSriLanka(day, time);
  if (until <= new Date()) return "That time has passed. Please choose a later one.";
  if (day > arrive) return "A hold can’t last longer than the day they arrive.";
  return { ...who, until };
}

export async function holdRoomFor(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const fields = Object.fromEntries(form);
  const dates = Dates.safeParse(fields);
  const room = RoomChoice.safeParse(fields.room);
  if (!dates.success || dates.data.sameDay) return no("Please check the dates.");
  const { stay } = dates.data;
  if (stay.start < todayInSriLanka()) return no("Those dates have passed.");
  const { rooms } = await allRooms();
  const chosen = room.success
    ? rooms.find((r) => r.roomTypeId === room.data.roomTypeId && r.unit === room.data.unit)
    : undefined;
  if (!chosen) return no("Please choose a room.");
  const hold = readHold(fields, stay.start);
  if (typeof hold === "string") return no(hold);
  const db = getDb();
  const reference = await holdRoom(db, chosen, stay, hold);
  if (!reference) return no(`${chosen.name} has just been taken on some of those nights.`);
  const end = formatTime(hold.until);
  await log(
    db,
    who,
    `Put ${chosen.name} on hold, ${reference}, ${describeStay({ startsOn: stay.start, endsOn: stay.end })}, until ${end}`,
  );
  return yes(`${chosen.name} is on hold until ${end}.`);
}

export async function saveHold(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  if (!stay) return no("That hold no longer exists.");
  const hold = readHold(Object.fromEntries(form), stay.booking.startsOn);
  if (typeof hold === "string") return no(hold);
  if (!(await changeHold(db, stay.booking.id, hold))) {
    return no("This hold has ended. Put the room on hold again from the calendar.");
  }
  await log(db, who, `Changed hold ${stay.booking.reference}, until ${formatTime(hold.until)}`);
  return yes("Saved.");
}

export async function freeHold(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  if (!stay || !(await endHold(db, stay.booking.id))) return no("This hold has already ended.");
  await log(db, who, `Ended hold ${stay.booking.reference} of ${stay.room?.name}`);
  return yes("The room is free again.");
}

// ---------------------------------------------------------------- closed rooms

export async function closeRoomFor(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("close-rooms");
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
  const who = await requireStaff("close-rooms");
  const db = getDb();
  const stay = await readStay(db, String(form.get("id") ?? ""));
  if (stay && (await reopenRoom(db, stay.booking.id))) {
    await log(db, who, `Opened ${stay.room?.name} again, ${describeStay(stay.booking)}`);
  }
  redirect("/staff/calendar");
}

// ---------------------------------------------------------------- rooms

const allRooms = async () => {
  const { types } = await readHotel(getDb());
  return { rooms: types.flatMap((type) => type.rooms) };
};

export async function saveOpening(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("rooms");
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
  const who = await requireStaff("rooms");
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
  const who = await requireStaff("rooms");
  const name = text(60).pipe(z.string().min(1)).safeParse(form.get("name"));
  const type = await hotelType(String(form.get("type") ?? ""));
  if (!name.success || !type) return no("Please enter the room’s name or number.");
  const db = getDb();
  await addRoom(db, type.room.id, name.data);
  await log(db, who, `Added ${name.data}, ${type.room.name}`);
  return yes(`Added ${name.data}.`);
}

export async function editRoom(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("rooms");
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
