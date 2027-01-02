"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, no, yes, type Result } from "./forms";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { draftAnswer, intoEnglish } from "@/lib/ai-text";
import { describeStay, readBooking } from "@/lib/bookings";
import { readSettings, saveSettings } from "@/lib/hotel-settings";
import { LONGEST, readConversation, reply, setWaiting } from "@/lib/inbox";
import { siteUrl } from "@/lib/site-url";
import { log } from "@/lib/staff";

/** What staff do with messages from guests. The log never quotes them. */

export async function answerGuest(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("messages");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return no("Please open this page again.");
  const db = getDb();
  if (form.get("do") === "done") {
    await setWaiting(db, id.data, false);
    redirect("/staff/guests/messages");
  }
  const text = z.string().trim().min(1).max(LONGEST).safeParse(form.get("text"));
  if (!text.success) return no("Please write an answer first.");
  const problem = await reply(db, id.data, { text: text.data, who: who.name, url: await siteUrl() });
  if (problem) return no(problem);
  await log(db, who, "Answered a guest’s message");
  return yes("Sent.");
}

export type Draft = { text: string } | { problem: string };
const NO_AI = { problem: "The AI can’t help right now. Please try again in a minute." };

/** What the AI would answer. It only fills the box, and staff send it. */
export async function suggestAnswer(id: number): Promise<Draft> {
  await requireStaff("messages");
  const db = getDb();
  const [found, settings] = await Promise.all([readConversation(db, id), readSettings(db)]);
  if (!found || !settings.aiHelp) return { problem: "AI help is off. Turn it on in the setup." };
  const booking = found.conversation.bookingId
    ? await readBooking(db, found.conversation.bookingId)
    : undefined;
  // Only what an answer needs. Never their email, phone or passport.
  const stay = booking
    ? `${describeStay(booking)}, ${booking.adults} adults, ${booking.children} children${booking.arrivedAt ? ", in the house" : ""}`
    : "";
  try {
    return { text: await draftAnswer(found.list, settings.houseFacts, stay) };
  } catch (error) {
    console.error("No draft:", error instanceof Error ? error.name : "unknown");
    return NO_AI;
  }
}

export async function translateMessage(id: number, messageId: number): Promise<Draft> {
  await requireStaff("messages");
  const db = getDb();
  const [found, settings] = await Promise.all([readConversation(db, id), readSettings(db)]);
  const message = found?.list.find((m) => m.id === messageId);
  if (!message || !settings.aiHelp) return NO_AI;
  try {
    return { text: await intoEnglish(message.text) };
  } catch {
    return NO_AI;
  }
}

export async function saveInbox(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const facts = z.string().trim().max(6000).safeParse(form.get("houseFacts") ?? "");
  if (!facts.success) return no("That is too long.");
  const emails = z
    .array(z.email())
    .max(5)
    .safeParse(
      String(form.get("chatEmails") ?? "")
        .split(/[\s,;]+/)
        .filter(Boolean),
    );
  if (!emails.success) return no("Please check the email addresses. There can be five at most.");
  await saveSettings(getDb(), {
    chatEmails: emails.data,
    guestChat: form.get("guestChat") === "on",
    aiHelp: form.get("aiHelp") === "on",
    houseFacts: facts.data,
  });
  await log(getDb(), who, "Changed how guests can write to us");
  return yes("Saved.");
}
