import "server-only";
import { site } from "@/content/site";
import { isFirst } from "./place";

export type EmailSettings = {
  key: string;
  /** The sender. Resend only accepts a domain that was verified there. */
  from: string;
  /** Who hears about new bookings. */
  us: string[];
};

/** Null until Resend's key is set. The other two have a usual value. */
export function emailSettings(): EmailSettings | null {
  if (!isFirst()) return null;
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return null;
  const us = (process.env.BOOKING_EMAILS_TO ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  return {
    key,
    from: process.env.EMAIL_FROM?.trim() || `${site.name} <reservations@bayagima.com>`,
    us: us.length > 0 ? us : [site.email],
  };
}

export type Email = {
  to: string[];
  replyTo: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
};

/**
 * Sends one email with Resend. Returns null when it is on its way, or else what went wrong.
 * Resend sends an email once, however often it gets the same `onceKey` within a day.
 */
export async function sendEmail(
  { key, from }: EmailSettings,
  email: Email,
  onceKey: string,
): Promise<string | null> {
  try {
    const answer = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": onceKey,
      },
      body: JSON.stringify({
        from,
        to: email.to,
        reply_to: email.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: email.headers,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (answer.ok) return null;
    const { name, message } = (await answer.json().catch(() => ({}))) as {
      name?: string;
      message?: string;
    };
    // The same email went out before with other words, for example from another address.
    if (name === "invalid_idempotent_request") return null;
    return `${message ?? "No reason given"} (${answer.status})`.slice(0, 300);
  } catch {
    return "Resend could not be reached";
  }
}
