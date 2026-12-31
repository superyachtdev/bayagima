"use server";

import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { runClock } from "@/lib/clock";
import { todayInSriLanka } from "@/lib/dates";
import { sampleEmails } from "@/lib/booking-emails";
import { emailSettings, sendEmail } from "@/lib/email";
import { GuestFilter } from "@/lib/guest-filter";
import { HOTEL } from "@/lib/hotel";
import { HotelSettings, readSettings, saveSettings } from "@/lib/hotel-settings";
import { newsEmail, startMailing, stopMailing } from "@/lib/news";
import { LARGEST_CODE, mayGiveCode } from "@/lib/staff";
import { cleanCode, readOffer, saveOffer, stopOffer } from "@/lib/offers";
import { siteUrl } from "@/lib/site-url";
import { log } from "@/lib/staff";

/** The hotel's emails around a stay and its news, and the discount codes. Only for managers. */

const text = (max: number) => z.string().trim().max(max).default("");
const ticked = z
  .literal("on")
  .optional()
  .transform((value) => value === "on");
const NO_RESEND = "Resend isn’t set up yet, so no emails can go out.";
const NO_OFFER = "There is no such offer, or it has ended.";

export async function saveStayEmails(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("emails");
  const input = z
    .object({
      mailBefore: ticked,
      beforeDays: z.coerce.number(),
      beforeText: text(3000),
      mailAfter: ticked,
      afterText: text(3000),
      afterOffer: text(40).transform(cleanCode),
      newsPerDay: z.coerce.number(),
      testTo: z.literal("").or(z.email()).default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the numbers and the address.");
  const { testTo, ...changes } = input.data;
  const settings = HotelSettings.partial().safeParse(changes);
  if (!settings.success) return no("Please check the numbers.");
  const db = getDb();
  if (changes.afterOffer && !(await readOffer(db, HOTEL, changes.afterOffer, todayInSriLanka()))) {
    return no(NO_OFFER);
  }
  const url = await siteUrl();
  if (form.get("do") === "test") {
    const resend = emailSettings();
    if (!resend) return no(NO_RESEND);
    if (!testTo) return no("Please enter the address for the test.");
    const samples = await sampleEmails(db, { ...(await readSettings(db)), ...settings.data }, url, testTo);
    for (const email of samples) {
      const error = await sendEmail(resend, email, `sample-${crypto.randomUUID()}`);
      if (error) return no(`Resend said: ${error}`);
    }
    return yes("Both emails are on their way to you. Nothing was saved or sent to guests.");
  }
  await saveSettings(db, { ...settings.data, url });
  await log(
    db,
    who,
    `Saved the emails around a stay: before ${changes.mailBefore ? "on" : "off"}, after ${changes.mailAfter ? "on" : "off"}`,
  );
  return yes("Saved.");
}

/** The emails that go by themselves, and what guests can say after a stay. */
export async function saveOwnMailings(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("emails");
  const input = z
    .object({
      mailBirthday: ticked,
      birthdayText: text(3000),
      birthdayOffer: text(40).transform(cleanCode),
      mailMissed: ticked,
      missedMonths: z.coerce.number().int().min(3).max(36),
      missedText: text(3000),
      missedOffer: text(40).transform(cleanCode),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the number of months, from 3 to 36.");
  const s = input.data;
  if ((s.mailBirthday && !s.birthdayText) || (s.mailMissed && !s.missedText)) {
    return no("Please write a text for each email that you turn on.");
  }
  const db = getDb();
  for (const code of [s.birthdayOffer, s.missedOffer]) {
    if (code && !(await readOffer(db, HOTEL, code, todayInSriLanka()))) return no(NO_OFFER);
  }
  await saveSettings(db, s);
  await log(
    db,
    who,
    `Saved the emails that go by themselves: birthday ${s.mailBirthday ? "on" : "off"}, after a long time ${s.mailMissed ? "on" : "off"}`,
  );
  return yes("Saved.");
}

export async function changeOffer(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("discounts");
  const input = z
    .object({
      place: z.enum([VILLA, HOTEL]).default(HOTEL),
      code: text(40).transform(cleanCode).pipe(z.string().min(3).max(20)),
      percent: z.coerce.number().int().min(1).max(LARGEST_CODE),
      until: z.literal("").or(z.iso.date()).default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("A code has 3 to 20 letters or digits, and takes off 1% to 90%.");
  const { place, code, percent, until } = input.data;
  const where = place === VILLA ? "villa" : "hotel";
  const db = getDb();
  if (form.get("do") === "stop") {
    await stopOffer(db, place, code);
    await log(db, who, `Stopped the ${where} discount code ${code}`);
    return yes("Stopped. Stays booked with it keep their price.");
  }
  if (!mayGiveCode(who, percent)) {
    return no(`Your group can make codes of up to ${who.codeLimit}%. Ask the owner for a larger one.`);
  }
  if (until && until < todayInSriLanka()) return no("That day has passed.");
  await saveOffer(db, place, { code, percent, until: until || null });
  await log(db, who, `Saved the ${where} discount code ${code}: ${percent}% off${until ? `, until ${until}` : ""}`);
  return yes(`Guests can use ${code} for the ${where} now.`);
}

export async function sendMailing(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("emails");
  const input = z
    .object({
      audience: z.enum(["agreed", "returning", "opening", "chosen"]),
      subject: text(150).pipe(z.string().min(3)),
      body: text(5000).pipe(z.string().min(10)),
      offerCode: text(40).transform(cleanCode),
      testTo: z.literal("").or(z.email()).default(""),
      sure: ticked,
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write a subject and a text.");
  const { testTo, sure, ...mailing } = input.data;
  const resend = emailSettings();
  if (!resend) return no(NO_RESEND);
  const db = getDb();
  const offer = mailing.offerCode
    ? await readOffer(db, HOTEL, mailing.offerCode, todayInSriLanka())
    : null;
  if (mailing.offerCode && !offer) return no(NO_OFFER);
  const url = await siteUrl();
  if (form.get("do") === "test") {
    if (!testTo) return no("Please enter the address for the test.");
    const error = await sendEmail(
      resend,
      newsEmail(mailing, offer, testTo, url, "example"),
      `sample-${crypto.randomUUID()}`,
    );
    return error ? no(`Resend said: ${error}`) : yes("The test is on its way. Nobody else got it.");
  }
  if (!sure) return no("Please tick the box first. Emails can’t be called back.");
  await saveSettings(db, { url });
  const filter = GuestFilter.parse(Object.fromEntries(new URLSearchParams(String(form.get("filter") ?? ""))));
  const people = await startMailing(db, { ...mailing, who: who.name }, new Date(), filter);
  await log(db, who, `Sent “${mailing.subject}” to ${people} people`);
  await runClock(db, url);
  return yes(
    people === 0
      ? "Nobody is on that list yet, so nothing went out."
      : `On its way to ${people} ${people === 1 ? "person" : "people"}, a few at a time.`,
  );
}

export async function haltMailing(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("emails");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("That didn’t work. Please try again.");
  const db = getDb();
  await stopMailing(db, id.data);
  await log(db, who, "Stopped a mailing");
  return yes("Stopped. Nobody else will get it.");
}
