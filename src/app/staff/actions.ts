"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff, SESSION_COOKIE } from "./session";
import { getDb } from "@/db";
import { bookings, calendarBlocks } from "@/db/schema";
import { OWN_FEED, syncVillaCalendar, VILLA } from "@/lib/availability";
import { cancelBooking, describeStay, nameOf, readBooking } from "@/lib/bookings";
import { addDays } from "@/lib/dates";
import { withinLimit } from "@/lib/limits";
import { getServices } from "@/lib/offer";
import { markNights, readRoomType, saveRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import {
  addStaff,
  log,
  removeStaff,
  resetPassword,
  SESSION_SECONDS,
  signIn,
  signOut,
} from "@/lib/staff";

export type Result = { ok: boolean; message: string } | null;
const no = (message: string): Result => ({ ok: false, message });
const yes = (message: string): Result => {
  refresh();
  return { ok: true, message };
};

const Id = z.coerce.number().int().positive();
/** "1,039" or "1039.50" typed by a person, as cents. */
const Money = z
  .string()
  .trim()
  .transform((value) => value.replace(/[$,\s]/g, ""))
  .pipe(z.string().regex(/^\d{1,6}(\.\d{1,2})?$/))
  .transform((value) => Math.round(Number(value) * 100));
const Price = Money.refine((cents) => cents >= 100);
const Nights = z.coerce.number().int().min(1).max(60);
/** The first and the last night, as people choose them. We store the morning after instead. */
const Period = z
  .object({ first: z.iso.date(), last: z.iso.date() })
  .refine((p) => p.first <= p.last)
  .transform((p) => ({ start: p.first, end: addDays(p.last, 1) }));

// ---------------------------------------------------------------- signing in

export async function enter(_: Result, form: FormData): Promise<Result> {
  const { SIGN_IN_LIMIT } = getCloudflareContext().env;
  if (!(await withinLimit(SIGN_IN_LIMIT))) {
    return no("That was a lot of tries. Please wait a minute.");
  }
  const token = await signIn(
    getDb(),
    String(form.get("username") ?? ""),
    String(form.get("password") ?? "").trim(),
  );
  if (!token) return no("That username or password is not right.");
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/staff",
    maxAge: SESSION_SECONDS,
  });
  redirect("/staff");
}

export async function leave(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await signOut(getDb(), token);
  jar.delete({ name: SESSION_COOKIE, path: "/staff" });
  redirect("/staff/sign-in");
}

// ---------------------------------------------------------------- bookings

export async function cancel(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const input = z.object({ id: z.uuid(), refund: Money }).safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter the amount to refund, or 0.");
  const services = getServices();
  if (!services) return no("Stripe is not set up, so nothing can be refunded.");

  const { id, refund } = input.data;
  try {
    if (!(await cancelBooking(services, id, refund))) {
      return no("That didn’t work. The refund can’t be more than the guest paid.");
    }
  } catch (error) {
    console.error("Refund failed:", nameOf(error));
    return no("Stripe didn’t accept the refund, so the booking still stands. Check it in Stripe.");
  }
  const booking = (await readBooking(services.db, id))!;
  const refunded = money(booking.refundedCents, booking.currency);
  await log(services.db, who, `Cancelled ${booking.reference} and refunded ${refunded}`);
  return yes(`Cancelled. Refunded: ${refunded}.`);
}

// ---------------------------------------------------------------- rates

export async function saveRates(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const input = z
    .object({
      offPeak: Price,
      peak: Price,
      cleaning: Money,
      minNights: Nights,
      noticeDays: z.coerce.number().int().min(0).max(365),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the numbers.");
  const { offPeak, peak, cleaning, minNights, noticeDays } = input.data;
  const db = getDb();
  await saveRoomType(db, VILLA, {
    offPeakCents: offPeak,
    peakCents: peak,
    cleaningCents: cleaning,
    minNights,
    noticeDays,
  });
  const { room } = await readRoomType(db, VILLA);
  const say = (cents: number) => money(cents, room.currency);
  await log(
    db,
    who,
    `Set the villa’s rates: off-peak ${say(offPeak)}, peak ${say(peak)}, cleaning ${say(cleaning)}, at least ${minNights} nights, ${noticeDays} days ahead`,
  );
  return yes("Saved. The website shows the new prices.");
}

export async function markRate(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const fields = Object.fromEntries(form);
  const period = Period.safeParse(fields);
  if (!period.success) return no("Choose the first and the last night on the calendar.");
  const minNights = Nights.safeParse(fields.minNights);
  if (!minNights.success) return no("Please check the shortest stay.");

  const base = { ...period.data, minNights: minNights.data };
  const db = getDb();
  let label: string;
  if (fields.rate === "own") {
    const price = Price.safeParse(fields.price);
    if (!price.success) return no("Please enter the price for these nights.");
    await markNights(db, VILLA, { ...base, rate: "own", nightlyCents: price.data });
    const { room } = await readRoomType(db, VILLA);
    label = money(price.data, room.currency);
  } else if (fields.rate === "peak" || fields.rate === "off-peak") {
    await markNights(db, VILLA, { ...base, rate: fields.rate });
    label = fields.rate;
  } else {
    return no("Choose Peak, Off-peak or an own price.");
  }
  const dates = describeStay({ startsOn: base.start, endsOn: base.end });
  await log(db, who, `Marked ${dates} as ${label}`);
  return yes(`Marked as ${label}.`);
}

export async function saveTerms(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("manager");
  const terms = String(form.get("terms") ?? "").trim();
  const bookable = form.get("bookable") === "on";
  if (terms.length > 2000) return no("Please keep the terms under 2,000 characters.");
  if (bookable && !terms) return no("Guests must agree to cancellation terms, so write them first.");
  const db = getDb();
  await saveRoomType(db, VILLA, { terms, bookable });
  await log(db, who, `Saved the terms, with bookings on the website turned ${bookable ? "on" : "off"}`);
  return yes("Saved.");
}

// ---------------------------------------------------------------- blocked dates

export async function blockDates(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff();
  const period = Period.safeParse(Object.fromEntries(form));
  if (!period.success) return no("Please choose the first and the last night.");
  const { start, end } = period.data;
  const db = getDb();
  const [sold] = await db
    .select({ reference: bookings.reference })
    .from(bookings)
    .where(
      and(
        eq(bookings.roomTypeId, VILLA),
        inArray(bookings.status, ["held", "confirmed"]),
        lt(bookings.startsOn, end),
        gt(bookings.endsOn, start),
      ),
    );
  if (sold) return no(`Booking ${sold.reference} is on some of those nights.`);
  await db.insert(calendarBlocks).values({ feedId: OWN_FEED, startsOn: start, endsOn: end });
  await log(db, who, `Blocked ${describeStay({ startsOn: start, endsOn: end })}`);
  return yes("Blocked. Airbnb picks it up within about three hours.");
}

export async function unblockDates(form: FormData): Promise<void> {
  const who = await requireStaff();
  const db = getDb();
  const [freed] = await db
    .delete(calendarBlocks)
    .where(and(eq(calendarBlocks.id, Id.parse(form.get("id"))), eq(calendarBlocks.feedId, OWN_FEED)))
    .returning();
  if (freed) await log(db, who, `Unblocked ${describeStay(freed)}`);
  refresh();
}

export async function readAirbnbNow(): Promise<void> {
  await requireStaff();
  await syncVillaCalendar(getDb(), process.env.AIRBNB_ICAL_URL, new Date(), 10_000);
  refresh();
}

// ---------------------------------------------------------------- logins

export type LoginResult = Result | { ok: true; message: string; username: string; password: string };

export async function newLogin(_: LoginResult, form: FormData): Promise<LoginResult> {
  const who = await requireStaff("manager");
  const input = z
    .object({
      name: z.string().trim().min(1).max(80),
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9._-]{2,40}$/),
      role: z.enum(["manager", "staff"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Use only letters, numbers, dots and dashes in the username.");
  const db = getDb();
  const password = await addStaff(db, input.data);
  if (!password) return no("That username is already in use.");
  const { name, username, role } = input.data;
  await log(db, who, `Made a ${role} login for ${name} (${username})`);
  refresh();
  return { ok: true, message: `Give these to ${name}.`, username, password };
}

export async function newPassword(_: LoginResult, form: FormData): Promise<LoginResult> {
  const who = await requireStaff("manager");
  const db = getDb();
  const password = await resetPassword(db, Id.parse(form.get("id")));
  if (!password) return no("That login can’t be changed here.");
  const username = String(form.get("username") ?? "");
  await log(db, who, `Made a new password for ${username}`);
  return { ok: true, message: "The old password no longer works.", username, password };
}

export async function removeLogin(form: FormData): Promise<void> {
  const who = await requireStaff("manager");
  const db = getDb();
  const id = Id.parse(form.get("id"));
  if (id === who.id) return;
  await removeStaff(db, id);
  await log(db, who, `Removed the login ${String(form.get("username") ?? "")}`);
  refresh();
}
