"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, Nights, no, Period, Price, yes, type Result } from "./forms";
import { rememberLanguage, rememberPlace, requireOwner, requireStaff, SESSION_COOKIE, signOutAnywhere } from "./session";
import { getDb, getMainDb } from "@/db";
import { bookings, calendarBlocks } from "@/db/schema";
import { OWN_FEED, syncVillaCalendar, VILLA } from "@/lib/availability";
import { cancelBooking, describeStay, nameOf, readBooking } from "@/lib/bookings";
import { formatDay } from "@/lib/dates";
import { readFee } from "@/lib/guest-cancel";
import {
  HostToolsError,
  isHostOn,
  tellHostTools,
  turnHostToolsOff,
  turnHostToolsOn,
} from "@/lib/host-tools";
import { withinLimit } from "@/lib/limits";
import { getServices } from "@/lib/offer";
import { FIRST, place } from "@/lib/place";
import { isUsernameTaken, readSpares, signInAnywhere } from "@/lib/properties";
import { siteUrl } from "@/lib/site-url";
import { choicesFor } from "@/components/staff/menu";
import { complete } from "@/lib/permissions";
import { markNights, priceNights, readRoomType, savePlace, saveRoomType, typesLike } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { readRefundState } from "@/lib/refunds";
import {
  addStaff,
  log,
  LONGEST_PASSWORD,
  removeGroup,
  removeStaff,
  LARGEST_CODE,
  mayManage,
  readGroups,
  readStaffMember,
  moveToGroup,
  OWNER_ID,
  resetPassword,
  SESSION_SECONDS,
  SHORTEST_PASSWORD,
  writeGroup,
  type StaffMember,
} from "@/lib/staff";
import { forgetApp } from "@/lib/two-step";
import { isSoldOnAirbnb, setOwnNights } from "@/lib/villa";

// ---------------------------------------------------------------- signing in

export async function enter(_: Result, form: FormData): Promise<Result> {
  const { SIGN_IN_LIMIT } = getCloudflareContext().env;
  if (!(await withinLimit(SIGN_IN_LIMIT))) {
    return no("That was a lot of tries. Please wait a minute.");
  }
  const found = await signInAnywhere(
    getMainDb(),
    readSpares(),
    String(form.get("username") ?? ""),
    String(form.get("password") ?? "").trim(),
  );
  if (!found) return no("That username or password is not right.");
  const { token } = found;
  await rememberPlace(found.place);
  await rememberLanguage("en", false);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/staff",
    maxAge: SESSION_SECONDS,
  });
  const forScreen = form.get("for") === "screen";
  if (found.needsCode) redirect(`/staff/two-step${forScreen ? "?for=screen" : ""}`);
  redirect(forScreen ? "/staff/clock-in?for=screen" : "/staff/today");
}

export async function leave(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await signOutAnywhere(token);
  jar.delete({ name: SESSION_COOKIE, path: "/staff" });
  await rememberPlace(FIRST);
  redirect("/staff/sign-in");
}

// ---------------------------------------------------------------- bookings

export async function cancel(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-refunds", "villa-refunds");
  const input = z
    .object({
      id: z.uuid(),
      refund: z.union([z.literal("").transform(() => null), Money]),
      everything: z.literal("on").optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter the amount to refund, or 0.");

  const db = getDb();
  const { id } = input.data;
  const before = await readBooking(db, id);
  const needs = before?.roomTypeId === VILLA ? "villa-refunds" : "hotel-refunds";
  if (!before || !who.can.includes(needs)) return no("Your login can’t cancel this booking.");
  let done: { byHand: number } | null;
  try {
    const stripe = getServices(db)?.stripe ?? null;
    let refund = input.data.refund;
    if (input.data.everything) refund = before.paidCents;
    else if (before.cancelDays !== null && before.stripePayment && refund !== 0) {
      // These guests agreed that Stripe's fee is not refunded.
      const fee = stripe && (await readFee({ db, stripe }, before));
      if (!fee) return no("Stripe hasn’t told us its fee yet, so nothing was cancelled. Try again in an hour.");
      const most = Math.max(before.paidCents - fee.feeCents, 0);
      refund ??= most;
      if (refund > most) {
        const [kept, left] = [fee.feeCents, most].map((cents) => money(cents, before.currency));
        return no(`Stripe keeps ${kept} of this payment, so the most is ${left}. If it is our fault, tick the box to refund everything.`);
      }
    }
    if (refund === null) return no("Please enter the amount to refund, or 0.");
    done = await cancelBooking({ db, stripe }, id, refund, { who: who.name, method: "card machine" });
    if (!done) {
      return no(
        "That didn’t work. The refund can’t be more than the guest paid, and a guest who has checked in checks out instead.",
      );
    }
  } catch (error) {
    console.error("Refund failed:", nameOf(error));
    return no("Stripe didn’t accept the refund, so the booking still stands. Check it in Stripe.");
  }
  const booking = (await readBooking(db, id))!;
  const refunded = money(booking.refundedCents, booking.currency);
  await log(db, who, `Cancelled ${booking.reference} and refunded ${refunded}`);
  const services = getServices(db);
  const state = services && (await readRefundState(services, booking).catch(() => null));
  const held =
    state === "waiting"
      ? " Stripe is holding the card refund, usually because your balance there is too low. Add money to the balance in Stripe, or the refund fails after 45 days."
      : "";
  if (done.byHand === 0) return yes(`Cancelled. Refund: ${refunded}.${held}`);
  const byHand = money(done.byHand, booking.currency);
  return yes(`Cancelled. Please give ${byHand} back to the guest on the card machine.${held}`);
}

// ---------------------------------------------------------------- rates

/** The room type that a rates form is about, if this person may change its rates. */
async function roomOf(form: FormData, who: StaffMember) {
  const found = await readRoomType(getDb(), String(form.get("room") ?? "")).catch(() => null);
  if (!found) return null;
  return who.can.includes(found.room.id === VILLA ? "villa-rates" : "hotel-rates") ? found : null;
}

export async function saveRates(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates", "villa-rates");
  const found = await roomOf(form, who);
  if (!found) return no("That room type can’t be changed with your login.");
  const input = z
    .object({
      offPeak: Price,
      peak: Price,
      cleaning: Money,
      minNights: Nights,
      noticeDays: z.coerce.number().int().min(0).max(365),
      longStayNights: z.coerce.number().int().min(0).max(90).default(0),
      longStayPercent: z.coerce.number().int().min(0).max(90).default(0),
      lastMinuteDays: z.coerce.number().int().min(0).max(30).optional(),
      lastMinutePercent: z.coerce.number().int().min(0).max(90).optional(),
      feeIncluded: z.literal("on").optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the numbers.");
  const { offPeak, peak, cleaning, minNights, noticeDays, longStayNights, longStayPercent } =
    input.data;
  const { lastMinuteDays, lastMinutePercent, feeIncluded } = input.data;
  const db = getDb();
  const { room } = found;
  await saveRoomType(db, room.id, {
    offPeakCents: offPeak,
    peakCents: peak,
    cleaningCents: cleaning,
    minNights,
    noticeDays,
    longStayNights,
    longStayPercent,
    lastMinuteDays,
    lastMinutePercent,
  });
  // The villa's prices include the staff's share. Its old fee on top ends when someone says they do.
  const endsFee = room.id === VILLA && feeIncluded === "on";
  if (endsFee) await savePlace(db, room.propertyId, { servicePercent: 0 });
  const say = (cents: number) => money(cents, room.currency);
  await log(
    db,
    who,
    `Set the rates of ${room.name}: off-peak ${say(offPeak)}, peak ${say(peak)}, cleaning ${say(cleaning)}, at least ${minNights} nights, ${noticeDays} days ahead${longStayPercent > 0 ? `, ${longStayPercent}% off from ${longStayNights} nights` : ""}${lastMinutePercent ? `, ${lastMinutePercent}% off up to ${lastMinuteDays} days before arrival` : ""}${endsFee ? ", with the staff’s share in the price and no service fee on top" : ""}`,
  );
  return yes("Saved. The website shows the new prices.");
}

export async function saveSeason(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates", "villa-rates");
  const found = await roomOf(form, who);
  if (!found) return no("That room type can’t be changed with your login.");
  // 2028 is a leap year, so 29 February is fine.
  const read = (name: string) =>
    z.iso.date().safeParse(`2028-${form.get(`${name}-month`)}-${form.get(`${name}-day`)}`);
  const [from, until] = [read("from"), read("until")];
  if (!from.success || !until.success) return no("Please choose two real dates.");
  const { room } = found;
  await savePlace(getDb(), room.propertyId, {
    offPeakFrom: from.data.slice(5),
    offPeakUntil: until.data.slice(5),
  });
  const say = (day: string) => formatDay(day, { day: "numeric", month: "long" });
  const place = room.id === VILLA ? "villa" : "hotel";
  const season = `${say(from.data)} to ${say(until.data)}`;
  await log(getDb(), who, `Set the ${place}’s off-peak season to ${season}`);
  return yes(`Saved. Off-peak is now ${season}, every year.`);
}

export async function markRate(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates", "villa-rates");
  const found = await roomOf(form, who);
  if (!found) return no("That room type can’t be changed with your login.");
  const { room } = found;
  const fields = Object.fromEntries(form);
  const period = Period.safeParse(fields);
  if (!period.success) return no("Choose the first and the last night on the calendar.");
  const minNights = Nights.safeParse(fields.minNights);
  if (!minNights.success) return no("Please check the shortest stay.");

  const base = { ...period.data, minNights: minNights.data };
  const db = getDb();
  const types = fields.all === "on" ? await typesLike(db, room) : [room.id];
  let label: string;
  if (fields.rate === "own") {
    const price = Price.safeParse(fields.price);
    if (!price.success) return no("Please enter the price for these nights.");
    // A price of its own is only ever for the room type on the page.
    await markNights(db, room.id, { ...base, rate: "own", nightlyCents: price.data });
    label = money(price.data, room.currency);
  } else if (fields.rate === "peak" || fields.rate === "off-peak" || fields.rate === "season") {
    for (const type of types) await markNights(db, type, { ...base, rate: fields.rate });
    label = fields.rate === "season" ? "the usual season" : fields.rate;
  } else {
    return no("Choose Peak, Off-peak, an own price or the usual season.");
  }
  const dates = describeStay({ startsOn: base.start, endsOn: base.end });
  const which = fields.rate !== "own" && types.length > 1 ? "every hotel room" : room.name;
  await log(db, who, `Marked ${dates} as ${label} for ${which}`);
  return yes(`Marked as ${label}.`);
}

export async function saveTerms(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates", "villa-rates");
  const found = await roomOf(form, who);
  if (!found) return no("That room type can’t be changed with your login.");
  const terms = String(form.get("terms") ?? "").trim();
  const bookable = form.get("bookable") === "on";
  const days = z
    .union([z.literal("").transform(() => null), z.coerce.number().int().min(1).max(365)])
    .safeParse(String(form.get("cancelDays") ?? "").trim());
  if (!days.success) return no("Please enter between 1 and 365 days, or leave the days empty.");
  const cancelDays = days.data;
  if (terms.length > 2000) return no("Please keep the terms under 2,000 characters.");
  if (bookable && !terms) return no("Guests must agree to cancellation terms, so write them first.");
  const db = getDb();
  const { room } = found;
  for (const type of await typesLike(db, room)) await saveRoomType(db, type, { terms, bookable, cancelDays });
  const place = room.id === VILLA ? "villa" : "hotel";
  await log(db, who, `Saved the ${place}’s terms, with bookings on the website turned ${bookable ? "on" : "off"}`);
  return yes("Saved.");
}

// ---------------------------------------------------------------- blocked dates

export async function blockDates(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("villa-dates");
  const period = Period.safeParse(Object.fromEntries(form));
  if (!period.success) return no("Please choose the first and the last night.");
  const { start, end } = period.data;
  const db = getDb();
  const open = form.get("do") === "open";
  if (!open) {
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
    if (await isSoldOnAirbnb(db, period.data)) {
      return no("A guest has booked some of those nights on Airbnb.");
    }
  }
  await setOwnNights(db, period.data, !open);
  await tellHostTools(db);
  const done = open ? "Unblocked" : "Blocked";
  await log(db, who, `${done} ${describeStay({ startsOn: start, endsOn: end })}`);
  return yes(
    (await isHostOn(db))
      ? `${done}. Airbnb should show it in a minute or two.`
      : `${done}. Airbnb picks it up within about three hours.`,
  );
}

/** The calendar on Villa dates sends its chosen nights here, whichever button was pressed. */
export async function changeNights(previous: Result, form: FormData): Promise<Result> {
  const what = form.get("do");
  if (what !== "price" && what !== "usual") return blockDates(previous, form);
  const who = await requireStaff("villa-rates");
  const period = Period.safeParse(Object.fromEntries(form));
  if (!period.success) return no("Please choose the first and the last night.");
  const { start, end } = period.data;
  const dates = describeStay({ startsOn: start, endsOn: end });
  const db = getDb();
  const { room } = await readRoomType(db, VILLA);
  if (what === "usual") {
    await markNights(db, VILLA, { ...period.data, rate: "season", minNights: room.minNights });
    await log(db, who, `Marked ${dates} as the usual season for ${room.name}`);
    return yes("Back to the usual price on our website.");
  }
  const price = Price.safeParse(form.get("price"));
  if (!price.success) return no("Please enter the price for one night.");
  await priceNights(db, VILLA, period.data, price.data);
  const label = money(price.data, room.currency);
  await log(db, who, `Marked ${dates} as ${label} for ${room.name}`);
  return yes(`Now ${label} a night on our website. Airbnb keeps its own price.`);
}

export async function unblockDates(form: FormData): Promise<void> {
  const who = await requireStaff("villa-dates");
  const db = getDb();
  const [freed] = await db
    .delete(calendarBlocks)
    .where(and(eq(calendarBlocks.id, Id.parse(form.get("id"))), eq(calendarBlocks.feedId, OWN_FEED)))
    .returning();
  if (freed) {
    await tellHostTools(db);
    await log(db, who, `Unblocked ${describeStay(freed)}`);
  }
  refresh();
}

export async function readAirbnbNow(): Promise<void> {
  await requireStaff("villa-dates");
  await syncVillaCalendar(getDb(), process.env.AIRBNB_ICAL_URL, new Date(), 10_000);
  await tellHostTools(getDb());
  refresh();
}

// ---------------------------------------------------------------- the link to Host Tools

const whyNot = (error: unknown) => {
  if (error instanceof HostToolsError) return no(error.message);
  console.error("Host Tools:", nameOf(error));
  return no("Host Tools didn’t answer. Try again in a minute.");
};

export async function linkHostTools(_: Result, form: FormData): Promise<Result> {
  const who = await requireOwner();
  const input = z
    .object({
      listing: z.string().regex(/^[\w-]+$/),
      ready: z.literal("on"),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Choose the listing and tick the box.");
  const db = getDb();
  try {
    const { copied } = await turnHostToolsOn(
      db,
      input.data.listing,
      await siteUrl(),
      process.env.AIRBNB_ICAL_URL,
    );
    await log(db, who, "Turned on the fast link to Airbnb");
    const kept =
      copied > 0
        ? ` Nights that were closed only on Airbnb are now under “Blocked by us” (${copied}). Unblock any you want to sell.`
        : "";
    return yes(`The link is on.${kept}`);
  } catch (error) {
    return whyNot(error);
  }
}

export async function unlinkHostTools(): Promise<Result> {
  const who = await requireOwner();
  const db = getDb();
  try {
    await turnHostToolsOff(db);
  } catch (error) {
    return whyNot(error);
  }
  await log(db, who, "Turned off the fast link to Airbnb");
  return yes("The link is off. Now add our calendar link on Airbnb again, or it won’t hear about new bookings.");
}

// ---------------------------------------------------------------- logins

export type LoginResult = Result | { ok: true; message: string; username: string; password: string };

/** A password the manager typed. Empty means we make one up. */
const Typed = z
  .string()
  .trim()
  .refine((p) => !p || (p.length >= SHORTEST_PASSWORD && p.length <= LONGEST_PASSWORD));
const BAD_LENGTH = `Use at least ${SHORTEST_PASSWORD} characters for the password, or leave it empty.`;

const TOO_MUCH = "Only the owner can do that, because that group can do more than yours.";

/** The group, if this person may put someone in it. Nobody can hand out more than they have. */
async function groupFor(who: StaffMember, id: number) {
  const group = (await readGroups(getDb())).find((g) => g.id === id);
  return group && mayManage(who, group) ? group : null;
}

/** The person a form is about, if they can do no more than the one who is asking. */
async function personFor(who: StaffMember, form: FormData) {
  const id = Id.safeParse(form.get("id"));
  const person = id.success ? await readStaffMember(getDb(), id.data) : null;
  return person && !person.visits && mayManage(who, person) ? person : null;
}

export async function newLogin(_: LoginResult, form: FormData): Promise<LoginResult> {
  const who = await requireStaff("logins");
  const input = z
    .object({
      name: z.string().trim().min(1).max(80),
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9._-]{2,40}$/),
      groupId: Id,
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Use only letters, numbers, dots and dashes in the username.");
  const typed = Typed.safeParse(form.get("password") ?? "");
  if (!typed.success) return no(BAD_LENGTH);
  const db = getDb();
  const group = await groupFor(who, input.data.groupId);
  if (!group) return no(TOO_MUCH);
  if (await isUsernameTaken(getMainDb(), readSpares(), input.data.username, place().slot)) {
    return no("That username is already in use at another property.");
  }
  const password = await addStaff(db, input.data, typed.data);
  if (!password) return no("That username is already in use.");
  const { name, username } = input.data;
  await log(db, who, `Made a login for ${name} (${username}), in the group ${group.name}`);
  refresh();
  return { ok: true, message: `Give these to ${name}.`, username, password };
}

export async function newPassword(_: LoginResult, form: FormData): Promise<LoginResult> {
  const who = await requireStaff("logins");
  const typed = Typed.safeParse(form.get("password") ?? "");
  if (!typed.success) return no(BAD_LENGTH);
  const db = getDb();
  const person = await personFor(who, form);
  if (!person) return no(TOO_MUCH);
  const { name, username } = person;
  const password = await resetPassword(db, person.id, typed.data);
  if (!password) return no("That login can’t be changed here.");
  await log(db, who, `Changed the password of ${name} (${username})`);
  return { ok: true, message: "The old password no longer works.", username, password };
}

/** For someone who lost their phone and their backup codes. The owner does it in Cloudflare. */
export async function resetApp(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("logins");
  const db = getDb();
  const person = await personFor(who, form);
  if (!person || person.id === OWNER_ID) return no(TOO_MUCH);
  // With only a stolen password or an open browser, nobody gets around their own app like this.
  if (person.id === who.id) return no("You can change your own app under Authenticator app.");
  await forgetApp(db, person.id);
  await log(db, who, `Reset the authenticator app of ${person.name} (${person.username})`);
  return yes(`Done. ${person.name} sets up a new app the next time they sign in.`);
}

export async function removeLogin(form: FormData): Promise<void> {
  const who = await requireStaff("logins");
  const db = getDb();
  const person = await personFor(who, form);
  if (!person || person.id === who.id) return;
  await removeStaff(db, person.id);
  await log(db, who, `Removed the login ${person.name} (${person.username})`);
  refresh();
}

/** Moves someone to another group. It counts from the next page they open. */
export async function changeGroup(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("logins");
  const person = await personFor(who, form);
  const groupId = Id.safeParse(form.get("groupId"));
  const group = groupId.success ? await groupFor(who, groupId.data) : null;
  if (!person || !group) return no(TOO_MUCH);
  if (person.id === who.id) return no("You can’t change your own group.");
  const db = getDb();
  await moveToGroup(db, person.id, group.id);
  await log(db, who, `Moved ${person.name} (${person.username}) to the group ${group.name}`);
  return yes(`${person.name} is now in ${group.name}.`);
}

// ---------------------------------------------------------------- groups

export async function saveGroup(_: Result, form: FormData): Promise<Result> {
  const who = await requireOwner();
  const name = z.string().trim().min(2).max(40).safeParse(form.get("name"));
  if (!name.success) return no("Please give the group a name.");
  const can = complete(form.getAll("can").map(String));
  if (can.length === 0) return no("Please tick at least one thing this group can do.");
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  const simple = form.get("simple") === "on";
  const limit = z
    .literal("")
    .or(z.coerce.number().int().min(1).max(LARGEST_CODE))
    .safeParse(form.get("codeLimit") ?? "");
  if (!limit.success) return no(`The largest discount code is 1% to ${LARGEST_CODE}%, or empty.`);
  const codeLimit = limit.data === "" ? null : limit.data;
  const choices = choicesFor(can, simple).map((page) => page.href);
  const shown = form.getAll("shown").map(String);
  const own = form.get("menu") === "own";
  if (own && !choices.some((href) => shown.includes(href))) {
    return no(`Please leave at least one ${simple ? "button on their first screen" : "page in their menu"}.`);
  }
  const tucked = own ? choices.filter((href) => !shown.includes(href)) : null;
  const twoStep = form.get("twoStep") === "on";
  const group = { name: name.data, can, simple, codeLimit, tucked, twoStep };
  const saved = await writeGroup(db, id.success ? id.data : null, group);
  if (!saved) return no("There is another group with that name.");
  await log(db, who, `${id.success ? "Changed" : "Made"} the group ${name.data}${simple ? ", in simple mode" : ""}${twoStep ? ", with an authenticator app" : ""}${codeLimit ? `, codes up to ${codeLimit}%` : ""}: ${can.join(", ")}`);
  if (!id.success) redirect(`/staff/groups?group=${saved}`);
  return yes("Saved. It counts from the next page they open.");
}

export async function deleteGroup(_: Result, form: FormData): Promise<Result> {
  const who = await requireOwner();
  const db = getDb();
  const name = await removeGroup(db, Id.parse(form.get("id")));
  if (!name) return no("Someone is still in this group. Move them to another one first.");
  await log(db, who, `Deleted the group ${name}`);
  redirect("/staff/groups");
}
