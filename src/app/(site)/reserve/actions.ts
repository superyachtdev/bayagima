"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { letGo, nameOf, readBooking, readGroup, startBooking, Stay, type Booking } from "@/lib/bookings";
import { getDb, type Db } from "@/db";
import { makeNotice, sendNotice } from "@/lib/chat-notices";
import { checkOut, readPeopleForm, saveArrivalTime, savePeopleAhead } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { LONGEST, readFromPage, writeFromPage } from "@/lib/inbox";
import { askFor } from "@/lib/jobs";
import { startLaterPayment } from "@/lib/later-payments";
import { leavesOn, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { agree } from "@/lib/news";
import { guestCancels } from "@/lib/guest-cancel";
import { sendBookingEmails } from "@/lib/booking-emails";
import { getServices } from "@/lib/offer";
import { readOffer } from "@/lib/offers";
import { withinLimit } from "@/lib/limits";
import { siteUrl } from "@/lib/site-url";
import { tellPhones } from "@/lib/push";
import { publishableKey } from "@/lib/stripe";
import { VILLA } from "@/lib/availability";
import { writeReview } from "@/lib/reviews";

export type BookState = {
  problem?: "form" | "closed" | "dates" | "taken" | "price" | "unsure" | "half" | "failed" | "busy";
  /** What the guest typed, so nothing is lost when something goes wrong. */
  typed: Record<"name" | "email" | "phone" | "note", string>;
};

/** Remembers this browser's unpaid booking, so choosing again does not collide with it. */
const HOLD = "hold";

const pageOf = (id: string) => `/reserve/booking/${id}`;

export async function book(_: BookState, form: FormData): Promise<BookState> {
  const field = (name: string) => String(form.get(name) ?? "");
  const typed = {
    name: field("name"),
    email: field("email"),
    phone: field("phone"),
    note: field("note"),
  };
  // People never see this field. Bots fill it in.
  if (field("website")) return { problem: "failed", typed };

  const stay = Stay.safeParse(Object.fromEntries(form));
  if (!stay.success || !field("agree")) return { problem: "form", typed };

  let next: string;
  try {
    const { BOOKING_LIMIT } = getCloudflareContext().env;
    if (!(await withinLimit(BOOKING_LIMIT))) return { problem: "busy", typed };
    const services = getServices();
    if (!services || !publishableKey()) return { problem: "closed", typed };

    const jar = await cookies();
    const earlier = jar.get(HOLD)?.value;
    if (earlier) {
      await letGo(services, earlier);
      jar.delete(HOLD);
    }
    const started = await startBooking(services, stay.data, await siteUrl());
    if (!started.ok) return { problem: started.reason, typed };
    jar.set(HOLD, started.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/reserve",
      maxAge: 60 * 60,
    });
    next = started.payUrl;
  } catch (error) {
    console.error("Booking failed:", nameOf(error));
    return { problem: "failed", typed };
  }
  redirect(next);
}

export type CodeCheck = { code: string; percent: number } | "wrong" | "busy";

/** Whether a discount code is good for the villa today. The booking checks it once more. */
export async function checkVillaCode(typed: string): Promise<CodeCheck> {
  if (!(await withinLimit(getCloudflareContext().env.CODE_LIMIT))) return "busy";
  const offer = await readOffer(getDb(), VILLA, String(typed).slice(0, 40), todayInSriLanka());
  return offer ? { code: offer.code, percent: offer.percent } : "wrong";
}

/** Puts what went wrong in the guest's browser in Cloudflare's log. */
export async function notePaymentProblem(reason: string): Promise<void> {
  if (!(await withinLimit(getCloudflareContext().env.CODE_LIMIT))) return;
  console.error("Payment problem on the page:", JSON.stringify(String(reason).slice(0, 400)));
}

/** Opens the card form for what is still owed. */
export async function payRest(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  let pay: string | null = "failed";
  try {
    const services = getServices();
    if (services && (await withinLimit(getCloudflareContext().env.BOOKING_LIMIT))) {
      pay = await startLaterPayment(services, id, await siteUrl());
    }
  } catch (error) {
    console.error("Could not start a later payment:", nameOf(error));
  }
  redirect(pay ? `${pageOf(id)}?pay=${pay}` : pageOf(id));
}

/** Who is coming, for each room of a booking. The desk checks it against the passports. */
export async function checkInOnline(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const db = getDb();
  const { checkInDays } = await readSettings(db);
  let saved = false;
  if (checkInDays > 0 && (await withinLimit(getCloudflareContext().env.BOOKING_LIMIT))) {
    for (const b of await readGroup(db, id)) {
      if (nightsBetween(todayInSriLanka(), b.startsOn) > checkInDays) continue;
      const people = readPeopleForm(form, `${b.id}-`);
      if (people && people.length > 0) saved = (await savePeopleAhead(db, b.id, people)) || saved;
    }
  }
  redirect(`${pageOf(id)}?saved=${saved ? 1 : 0}#check-in`);
}

/** What a hotel guest tells us before they come, on their booking page. */
export async function tellUs(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const db = getDb();
  const { BOOKING_LIMIT } = getCloudflareContext().env;
  if (await withinLimit(BOOKING_LIMIT)) {
    const when = String(form.get("arrivalTime") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    // Only works for a hotel booking that is confirmed and has not started.
    const saved = await saveArrivalTime(db, id, when);
    const booking = saved && form.get("news") ? await readBooking(db, id) : null;
    if (booking?.email) await agree(db, booking.email, "Ticked the box on the booking page");
  }
  redirect(pageOf(id));
}

/** The second step of cancelling, after the page has shown the refund. */
export async function cancelStay(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const back = (why: string) => redirect(`${pageOf(id)}?cancel=${why}#cancel`);
  if (!(await withinLimit(getCloudflareContext().env.BOOKING_LIMIT))) back("busy");
  const services = getServices();
  if (!services) back("failed");
  let result: Awaited<ReturnType<typeof guestCancels>> | "failed";
  try {
    result = await guestCancels(services!, id, Number(form.get("refund") || NaN));
    if (result === "done") await sendBookingEmails(services!.db);
  } catch (error) {
    console.error("A guest could not cancel:", nameOf(error));
    result = "failed";
  }
  if (result === "changed" || result === "failed") back(result);
  redirect(pageOf(id));
}

export async function chooseOtherDates(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const services = getServices();
  let next = "/reserve";
  if (services) {
    await letGo(services, id);
    const booking = await readBooking(services.db, id);
    // They may have paid in another tab. Then the booking stands.
    if (booking?.status === "confirmed") redirect(pageOf(id));
    if (booking && booking.roomTypeId !== VILLA) next = "/reserve/hotel";
  }
  redirect(next);
}

/** A guest in the house asks for something. Staff see it on their list. */
export async function askStaff(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const db = getDb();
  let asked = false;
  if (await withinLimit(getCloudflareContext().env.BOOKING_LIMIT)) {
    const { askFor: choices } = await readSettings(db);
    const own = String(form.get("other") ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const what = choices.find((c) => c === form.get("what")) ?? own;
    // Of rooms that were booked together, the guest says which one it is for.
    const room = (await readGroup(db, id)).find((b) => b.id === form.get("room"))?.id ?? id;
    if (what && choices.length > 0) asked = await askFor(db, room, what, todayInSriLanka());
    if (asked) await tellPhones(db, "bookings");
  }
  redirect(`${pageOf(id)}?asked=${asked ? 1 : 0}#stay`);
}

/** Checking out without the desk, on the last day and with nothing left to pay. */
export async function leaveOnline(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const db = getDb();
  const today = todayInSriLanka();
  const [settings, group] = await Promise.all([readSettings(db), readGroup(db, id)]);
  let done = false;
  if (settings.leaveOnline && (await withinLimit(getCloudflareContext().env.BOOKING_LIMIT))) {
    for (const b of group) {
      // A room with something left to pay stays open, and they are sent to the desk.
      if (b.arrivedAt && !b.leftAt && leavesOn(b) <= today) done = await checkOut(db, b.id, today);
    }
  }
  redirect(`${pageOf(id)}?left=${done ? 1 : 0}#stay`);
}

/** How the stay was, from a guest who has left. */
export async function sayHowItWas(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const db = getDb();
  const stars = Number(form.get("stars"));
  let done = false;
  if ((await withinLimit(getCloudflareContext().env.BOOKING_LIMIT)) && [1, 2, 3, 4, 5].includes(stars)) {
    const text = String(form.get("text") ?? "").trim().slice(0, 3000);
    const { askReview } = await readSettings(db);
    done = askReview && (await writeReview(db, id, { stars, text }));
  }
  redirect(`${pageOf(id)}?said=${done ? 1 : 0}#review`);
}

/** The booking page has the chat when that is on, and whenever they already wrote with us. */
const showsChat = async (db: Db, { id, roomTypeId }: Booking) =>
  (roomTypeId !== VILLA && (await readSettings(db)).guestChat) ||
  (await readFromPage(db, id)).length > 0;

/** A message from the booking page. Staff answer it under Inbox, Guest messages. */
export async function writeToUs(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const text = String(form.get("text") ?? "").trim().slice(0, LONGEST);
  const db = getDb();
  const booking = await readBooking(db, id);
  let done = false;
  if (booking && text && (await withinLimit(getCloudflareContext().env.BOOKING_LIMIT))) {
    done = (await showsChat(db, booking)) && (await writeFromPage(db, id, text));
    if (done) {
      const notice = await makeNotice(db, "page", id, await siteUrl());
      after(() => sendNotice(notice));
    }
  }
  redirect(`${pageOf(booking?.groupId ?? id)}?wrote=${done ? 1 : 0}#messages`);
}
