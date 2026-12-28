import "server-only";
import { and, asc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Db } from "@/db";
import { bookingEmails, bookings, roomTypes } from "@/db/schema";
import { site } from "@/content/site";
import { VILLA } from "./availability";
import { formatDay, nightsBetween, type Day } from "./dates";
import { emailSettings, sendEmail, type Email, type EmailSettings } from "./email";
import { countNights, money } from "./rates";
import { siteUrl } from "./site-url";
import { inTestMode } from "./stripe";

const MINUTE = 60_000;
const TRY_AGAIN_AFTER = 10 * MINUTE;
/** After this, the news is too old to send by itself. */
const GIVE_UP_AFTER = 3 * 24 * 60 * MINUTE;

type Booking = typeof bookings.$inferSelect;

/**
 * Notes down the two emails for a booking that is about to be confirmed. It goes in the same
 * batch, before the change of status, so it happens once for each booking.
 */
export const emailRows = (db: Db, id: string, now: Date) =>
  db.insert(bookingEmails).select(
    sql`select ${bookings.id}, kinds.value, ${now.getTime()}, null, null, null
      from ${bookings}, json_each('["guest","us"]') as kinds
      where ${bookings.id} = ${id} and ${bookings.status} = 'held'`,
  );

/** Sends what is waiting once the page is out, so nobody waits for it. */
export async function sendBookingEmails(db: Db = getDb()): Promise<void> {
  const settings = emailSettings();
  if (!settings) return;
  const url = await siteUrl();
  after(() =>
    sendWaiting(db, settings, url).catch(() => console.error("Could not send booking emails")),
  );
}

export async function sendWaiting(
  db: Db,
  settings: EmailSettings,
  url: string,
  now = new Date(),
): Promise<void> {
  const canTry = and(
    isNull(bookingEmails.sentAt),
    gt(bookingEmails.createdAt, new Date(now.getTime() - GIVE_UP_AFTER)),
    or(
      isNull(bookingEmails.triedAt),
      lt(bookingEmails.triedAt, new Date(now.getTime() - TRY_AGAIN_AFTER)),
    ),
  );
  const waiting = await db
    .select({ kind: bookingEmails.kind, booking: bookings, room: roomTypes.name })
    .from(bookingEmails)
    .innerJoin(bookings, eq(bookings.id, bookingEmails.bookingId))
    .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
    .where(and(canTry, eq(bookings.status, "confirmed")))
    .orderBy(asc(bookingEmails.createdAt))
    .limit(4);

  for (const { kind, booking, room } of waiting) {
    const row = and(eq(bookingEmails.bookingId, booking.id), eq(bookingEmails.kind, kind));
    // Stripe's message and the guest's own page often get here together. Only one goes on.
    const mine = await db
      .update(bookingEmails)
      .set({ triedAt: now })
      .where(and(row, canTry))
      .returning({ kind: bookingEmails.kind });
    if (mine.length === 0) continue;
    const email =
      kind === "guest" ? forGuest(booking, room, url) : forUs(booking, room, url, settings.us);
    const error = await sendEmail(settings, email, `booking-${booking.id}-${kind}`);
    await db
      .update(bookingEmails)
      .set(error ? { error } : { sentAt: now, error: null })
      .where(row);
    // The reason can quote an address, so it is only shown to staff.
    if (error) console.error("A booking email was not sent");
  }
}

/** Emails that failed and are still not out, for staff to see. */
export const readUnsent = (db: Db, now = new Date()) =>
  db
    .select({
      kind: bookingEmails.kind,
      error: bookingEmails.error,
      reference: bookings.reference,
      email: bookings.email,
    })
    .from(bookingEmails)
    .innerJoin(bookings, eq(bookings.id, bookingEmails.bookingId))
    .where(
      and(
        isNull(bookingEmails.sentAt),
        sql`${bookingEmails.error} is not null`,
        eq(bookings.status, "confirmed"),
        gt(bookings.endsOn, now.toISOString().slice(0, 10)),
      ),
    )
    .orderBy(asc(bookingEmails.createdAt))
    .limit(10);

// ---------------------------------------------------------------- what they say

type Letter = { title: string; intro: string; facts: [string, string][]; link: [string, string]; end: string };

const long = (day: Day) =>
  formatDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const short = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });
/** Names are typed by guests, and a subject has to stay on one line. */
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

function stayFacts(b: Booking, isVilla: boolean): [string, string][] {
  return [
    ["Arrive", long(b.startsOn)],
    ["Leave", long(b.endsOn)],
    ["Stay", countNights(nightsBetween(b.startsOn, b.endsOn))],
    ...(isVilla ? [] : ([["Guests", String(b.adults + b.children)]] as [string, string][])),
  ];
}

export function forGuest(b: Booking, room: string, url: string): Email {
  const isVilla = b.roomTypeId === VILLA;
  const letter: Letter = {
    title: "Your stay is booked",
    intro: `Thank you, ${oneLine(b.name)}. ${isVilla ? "The whole villa is yours for these dates." : `Your ${room} is booked.`}`,
    facts: [
      ["Booking reference", b.reference],
      ...stayFacts(b, isVilla),
      ["Paid", money(b.paidCents, b.currency)],
      ...(isVilla ? ([["Address", site.address]] as [string, string][]) : []),
      ...(b.terms ? ([["Cancellation", b.terms]] as [string, string][]) : []),
    ],
    link: ["See your booking", `${url}/reserve/booking/${b.id}`],
    end: `Questions, or something to change? Reply to this email or call ${site.phone.label}.`,
  };
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${test()}Your stay at ${site.name}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write(letter),
  };
}

export function forUs(b: Booking, room: string, url: string, to: string[]): Email {
  const isVilla = b.roomTypeId === VILLA;
  const letter: Letter = {
    title: "New booking",
    intro: `${oneLine(b.name)} booked ${room} and has paid.`,
    facts: [
      ["Booking reference", b.reference],
      ...stayFacts(b, isVilla),
      ["Paid", money(b.paidCents, b.currency)],
      ["Email", b.email],
      ["Phone", b.phone],
      ...(b.note ? ([["Note", b.note]] as [string, string][]) : []),
    ],
    link: ["Open in the backend", isVilla ? `${url}/staff` : `${url}/staff/bookings/${b.id}`],
    end: isVilla
      ? "Airbnb closes these nights when it next reads our calendar, in about three hours. Reply to this email to write to the guest."
      : "Reply to this email to write to the guest.",
  };
  return {
    to,
    replyTo: b.email,
    subject: `${test()}New booking: ${room}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write(letter),
  };
}

const test = () => (inTestMode() ? "TEST: " : "");

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\r?\n/g, "<br>");

/** The same letter as a web page and as plain text. Mail programs only understand simple styles. */
function write({ title, intro, facts, link: [label, href], end }: Letter) {
  const cell = "padding:10px 0;border-top:1px solid #dfe3dd;vertical-align:top;";
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:#f4f5f2;">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;border-collapse:collapse;background:#ffffff;"><tr><td style="padding:36px 32px;font:16px/1.6 Helvetica,Arial,sans-serif;color:#141a17;">
<p style="margin:0 0 28px;font:22px Georgia,serif;letter-spacing:3px;color:#2b5145;">${site.name}</p>
<h1 style="margin:0 0 12px;font:normal 30px/1.2 Georgia,serif;">${escape(title)}</h1>
<p style="margin:0 0 24px;">${escape(intro)}</p>
<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px;line-height:1.5;">
${facts.map(([name, value]) => `<tr><td style="${cell}width:36%;color:#56605b;">${escape(name)}</td><td style="${cell}">${escape(value)}</td></tr>`).join("\n")}
</table>
<p style="margin:28px 0;"><a href="${escape(href)}" style="display:inline-block;padding:13px 26px;border-radius:30px;background:#2b5145;color:#ffffff;text-decoration:none;">${escape(label)}</a></p>
<p style="margin:0;color:#56605b;">${escape(end)}</p>
</td></tr></table>
</body>
</html>`;
  const text = [
    title,
    intro,
    facts.map(([name, value]) => `${name}: ${value}`).join("\n"),
    `${label}: ${href}`,
    end,
    site.name,
  ].join("\n\n");
  return { html, text };
}
