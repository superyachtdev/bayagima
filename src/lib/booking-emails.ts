import "server-only";
import { and, asc, eq, gt, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Db } from "@/db";
import { bookingEmails, bookings, roomTypes, sentEmails } from "@/db/schema";
import { site } from "@/content/site";
import { VILLA } from "./availability";
import { isOwing, owedOf } from "./bills";
import { cancelUntil, lastDayToCancel, longDay } from "./cancel-days";
import { addDays, formatDay, todayInSriLanka, type Day, leavesOn } from "./dates";
import { emailSettings, sendEmail, type Email, type EmailSettings } from "./email";
import { HOTEL } from "./hotel";
import { readSettings, type HotelSettings } from "./hotel-settings";
import { oneLine, testMark, write, type Letter } from "./letter";
import { activeKeys } from "./news";
import { readOffer, type Offer } from "./offers";
import { money, PAY_DAYS, stayLength } from "./rates";
import { siteUrl } from "./site-url";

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

/** The same for a guest who cancels online. This also goes before the change of status. */
export const cancelledRows = (db: Db, id: string, now: Date) =>
  db
    .insert(bookingEmails)
    .select(
      sql`select ${bookings.id}, kinds.value, ${now.getTime()}, null, null, null
        from ${bookings}, json_each('["cancelled","cancelled-us"]') as kinds
        where ${bookings.id} = ${id} and ${bookings.status} = 'confirmed'`,
    )
    .onConflictDoNothing();

/** The same when the second half of a villa stay could not be charged. */
export const unpaidRows = (db: Db, id: string, when: SQL, now: Date) =>
  db
    .insert(bookingEmails)
    .select(
      sql`select ${bookings.id}, kinds.value, ${now.getTime()}, null, null, null
        from ${bookings}, json_each('["unpaid","unpaid-us"]') as kinds
        where ${bookings.id} = ${id} and ${bookings.status} = 'confirmed' and ${when}`,
    )
    .onConflictDoNothing();

/** The same when we cancel a booking because its second half was not paid. */
export const endedRows = (db: Db, id: string, now: Date) =>
  db
    .insert(bookingEmails)
    .select(
      sql`select ${bookings.id}, kinds.value, ${now.getTime()}, null, null, null
        from ${bookings}, json_each('["ended","ended-us"]') as kinds
        where ${bookings.id} = ${id} and ${bookings.status} = 'confirmed'`,
    )
    .onConflictDoNothing();

const payBy = (toldAt: Date): Day => addDays(todayInSriLanka(toldAt), PAY_DAYS);

/**
 * The last day to pay a second half that the card was refused for, or null if it never was. The
 * days count from our email, so nobody loses a booking without having heard (`told`).
 */
export async function readPayBy(db: Db, id: string): Promise<{ day: Day; told: boolean } | null> {
  const [row] = await db
    .select()
    .from(bookingEmails)
    .where(and(eq(bookingEmails.bookingId, id), eq(bookingEmails.kind, "unpaid")));
  return row ? { day: payBy(row.sentAt ?? new Date()), told: row.sentAt !== null } : null;
}

/**
 * News of a cancellation is for cancelled bookings, and everything else for the ones that stand.
 * Nobody hears that something is unpaid once it is paid.
 */
const stillTrue = sql`(${bookings.status} =
  case when ${bookingEmails.kind} in ('cancelled', 'cancelled-us', 'ended', 'ended-us') then 'cancelled' else 'confirmed' end
  and (${bookingEmails.kind} not in ('unpaid', 'unpaid-us')
    or ${bookings.totalCents} + ${bookings.extrasCents} > ${bookings.paidCents}))`;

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
    .where(
      and(
        canTry,
        stillTrue,
        // Nobody wants to read "see you soon" once they are here.
        or(notInArray(bookingEmails.kind, ["before", "balance"]), isNull(bookings.arrivedAt)),
      ),
    )
    .orderBy(asc(bookingEmails.createdAt))
    .limit(4);
  const aroundStay = waiting.some((w) => w.kind === "before" || w.kind === "after");
  const hotel = aroundStay ? await readSettings(db) : null;

  for (const { kind, booking, room } of waiting) {
    const row = and(eq(bookingEmails.bookingId, booking.id), eq(bookingEmails.kind, kind));
    // Stripe's message and the guest's own page often get here together. Only one goes on.
    const mine = await db
      .update(bookingEmails)
      .set({ triedAt: now })
      .where(and(row, canTry))
      .returning({ kind: bookingEmails.kind });
    if (mine.length === 0) continue;
    const rooms = await roomsOf(db, booking, room);
    let email: Email;
    if (kind === "balance") {
      email = booking.roomTypeId === VILLA ? soonCharged(booking, rooms, url) : payTheRest(booking, rooms, url);
    } else if (kind === "unpaid") email = unpaidForGuest(booking, rooms, url, payBy(now));
    else if (kind === "unpaid-us") email = unpaidForUs(booking, rooms, url, settings.us, payBy(now));
    else if (kind === "ended") email = endedForGuest(booking, rooms, url);
    else if (kind === "ended-us") email = endedForUs(booking, rooms, url, settings.us);
    else if (kind === "us") email = forUs(booking, rooms, url, settings.us);
    else if (kind === "guest") email = forGuest(booking, rooms, url);
    else if (kind === "cancelled") email = cancelledForGuest(booking, url, rooms);
    else if (kind === "cancelled-us") email = cancelledForUs(booking, rooms, url, settings.us);
    else if (kind === "before") email = beforeStay(booking, rooms, url, hotel!.beforeText);
    else {
      // An offer is advertising, so it only goes to people who agreed to that.
      const key = (await activeKeys(db, [booking.email])).get(booking.email);
      const offer = key ? await readOffer(db, HOTEL, hotel!.afterOffer, todayInSriLanka(now)) : null;
      email = afterStay(booking, url, hotel!.afterText, key && offer ? { offer, key } : null, hotel!.askReview);
    }
    const error = await sendEmail(settings, email, `booking-${booking.id}-${kind}`);
    await db
      .update(bookingEmails)
      .set(error ? { error } : { sentAt: now, error: null })
      .where(row);
    if (!error && !kind.endsWith("us")) {
      await keepSent(db, { bookingId: booking.id, kind, at: now }, email);
    }
    // The reason can quote an address, so it is only shown to staff.
    if (error) console.error("A booking email was not sent");
  }
}

/** Keeps what we wrote to a guest, for "Guest comms" on the booking. */
export const keepSent = (
  db: Db,
  about: Pick<typeof sentEmails.$inferInsert, "bookingId" | "kind" | "at" | "who">,
  { to, subject, text }: Email,
) => db.insert(sentEmails).values({ ...about, address: to.join(", "), subject, text });

/** How long before the rest is due we ask for it. */
const REMIND_DAYS = 3;
/** Of rooms that were booked together, only one gets these emails. */
const isFirstOfGroup = sql`not exists (select 1 from bookings as other
  where other.group_id = ${bookings.groupId} and other.status = 'confirmed' and other.id < ${bookings.id})`;
const owedByGroup = sql`(select sum(other.total_cents + other.extras_cents - other.paid_cents)
  from bookings as other where other.status = 'confirmed'
  and (other.id = ${bookings.id} or other.group_id = ${bookings.groupId}))`;

/** One room, with what it is called. */
export type NamedRoom = { booking: Booking; room: string };

/** The rooms that an email is about, with this one first. */
async function roomsOf(db: Db, booking: Booking, room: string): Promise<NamedRoom[]> {
  if (!booking.groupId) return [{ booking, room }];
  const all = await db
    .select({ booking: bookings, room: roomTypes.name })
    .from(bookings)
    .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
    .where(and(eq(bookings.groupId, booking.groupId), eq(bookings.status, booking.status)));
  return [{ booking, room }, ...all.filter((o) => o.booking.id !== booking.id)];
}

/**
 * Notes down the emails for hotel guests who arrive in the next days, and for those who have just
 * left. Each booking gets each of them once. Both are off until a manager turns them on.
 */
export async function planStayEmails(db: Db, now = new Date()): Promise<void> {
  const { mailBefore, beforeDays, mailAfter } = await readSettings(db);
  const today = todayInSriLanka(now);
  const add = (kind: "before" | "after" | "balance", when: SQL) =>
    db
      .insert(bookingEmails)
      .select(
        sql`select ${bookings.id}, ${kind}, ${now.getTime()}, null, null, null from ${bookings}
          where ${bookings.status} = 'confirmed' and ${bookings.email} <> '' and ${when}
          and ${bookings.roomTypeId} in (select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})
          and ${isFirstOfGroup}`,
      )
      .onConflictDoNothing();
  // Someone who paid a deposit agreed to pay the rest by a day, so this one is always on.
  await add(
    "balance",
    sql`${bookings.arrivedAt} is null and ${bookings.balanceOn} is not null
      and ${bookings.balanceOn} <= ${addDays(today, REMIND_DAYS)} and ${bookings.startsOn} >= ${today}
      and ${owedByGroup} > 0`,
  );
  // Villa guests hear a few days ahead that we charge the second half. Someone who booked in the
  // last few days has just read it.
  await db
    .insert(bookingEmails)
    .select(
      sql`select ${bookings.id}, 'balance', ${now.getTime()}, null, null, null from ${bookings}
        where ${bookings.status} = 'confirmed' and ${bookings.roomTypeId} = ${VILLA}
        and ${bookings.balanceOn} > ${today} and ${bookings.balanceOn} <= ${addDays(today, REMIND_DAYS)}
        and ${bookings.createdAt} < ${now.getTime() - REMIND_DAYS * 24 * 60 * MINUTE}
        and ${isOwing}`,
    )
    .onConflictDoNothing();
  if (mailBefore) {
    await add(
      "before",
      sql`${bookings.arrivedAt} is null and ${bookings.startsOn} >= ${today}
        and ${bookings.startsOn} <= ${addDays(today, beforeDays)}`,
    );
  }
  if (mailAfter) {
    // Not in the first hours, because staff can still undo a check-out.
    await add(
      "after",
      sql`${bookings.leftAt} < ${now.getTime() - 3 * 60 * MINUTE}
        and ${bookings.leftAt} > ${now.getTime() - GIVE_UP_AFTER}`,
    );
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
        stillTrue,
        or(
          gt(bookings.endsOn, todayInSriLanka(now)),
          and(
            eq(bookingEmails.kind, "after"),
            gt(bookingEmails.createdAt, new Date(now.getTime() - GIVE_UP_AFTER)),
          ),
        ),
      ),
    )
    .orderBy(asc(bookingEmails.createdAt))
    .limit(10);

// ---------------------------------------------------------------- what they say

const short = (day: Day) => formatDay(day, { day: "numeric", month: "short", year: "numeric" });

const total = (rooms: NamedRoom[], of: (b: Booking) => number) =>
  rooms.reduce((sum, r) => sum + of(r.booking), 0);
const namesOf = (rooms: NamedRoom[]) => rooms.map((r) => r.room).join(", ");

/** What it cost, room by room when there are several. */
const priceFacts = (rooms: NamedRoom[]): [string, string][] =>
  rooms.flatMap(({ booking: b, room }) => [
    ...(rooms.length > 1 ? ([[room, `Reference ${b.reference}`]] as [string, string][]) : []),
    ...(b.planName ? ([["Rate", b.planName]] as [string, string][]) : []),
    ...[...b.priceLines, ...b.chosenExtras].map((l): [string, string] => [
      l.what,
      money(l.cents, b.currency),
    ]),
  ]);

/** What is paid, and when the rest is due. */
function paidFacts(rooms: NamedRoom[]): [string, string][] {
  const { currency, balanceOn } = rooms[0].booking;
  const owed = total(rooms, owedOf);
  const paid = money(total(rooms, (b) => b.paidCents), currency);
  if (owed <= 0) return [["Paid", paid]];
  if (rooms[0].booking.roomTypeId === VILLA && balanceOn) {
    return [
      ["Paid", paid],
      ["Second half", `${money(owed, currency)}, charged to the same card on ${longDay(balanceOn)}`],
    ];
  }
  const when = balanceOn ? `Please pay it by ${longDay(balanceOn)}` : "You can pay it at the hotel";
  return [
    ["Paid", paid],
    ["Still to pay", `${money(owed, currency)}. ${when}`],
  ];
}

function stayFacts(rooms: NamedRoom[], isVilla: boolean): [string, string][] {
  const [{ booking: b }] = rooms;
  return [
    ["Arrive", longDay(b.startsOn)],
    ["Leave", longDay(leavesOn(b))],
    ["Stay", stayLength(b)],
    ...(isVilla ? [] : ([["Guests", String(total(rooms, (r) => r.adults + r.children))]] as [string, string][])),
  ];
}

export function forGuest(b: Booking, rooms: NamedRoom[], url: string): Email {
  const isVilla = b.roomTypeId === VILLA;
  const until = cancelUntil(b, todayInSriLanka(b.createdAt));
  const letter: Letter = {
    title: "Your stay is booked",
    intro: `Thank you, ${oneLine(b.name)}. ${isVilla ? "The whole villa is yours for these dates." : `Your ${namesOf(rooms)} ${rooms.length > 1 ? "are" : "is"} booked.`}`,
    facts: [
      ["Booking reference", b.reference],
      ...stayFacts(rooms, isVilla),
      ...priceFacts(rooms),
      ...paidFacts(rooms),
      ...(isVilla ? ([["Address", site.address]] as [string, string][]) : []),
      ...(b.terms ? ([["Cancellation", b.terms]] as [string, string][]) : []),
      ...(until ? ([["Cancel online", until]] as [string, string][]) : []),
    ],
    link: ["See my booking", `${url}/reserve/booking/${b.id}`],
    end: `Questions, or something to change? Reply to this email or call ${site.phone.label}.`,
  };
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Your stay at ${site.name}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write(letter),
  };
}

export function forUs(b: Booking, rooms: NamedRoom[], url: string, to: string[]): Email {
  const room = namesOf(rooms);
  const isVilla = b.roomTypeId === VILLA;
  const letter: Letter = {
    title: "New booking",
    intro: `${oneLine(b.name)} booked ${room} and has paid${total(rooms, owedOf) > 0 ? (isVilla ? " half" : " a deposit") : ""}.`,
    facts: [
      ["Booking reference", b.reference],
      ...stayFacts(rooms, isVilla),
      ...(isVilla ? [] : priceFacts(rooms)),
      ...paidFacts(rooms),
      ["Email", b.email],
      ["Phone", b.phone],
      ...(b.note ? ([["Note", b.note]] as [string, string][]) : []),
    ],
    link: ["Open in the backend", isVilla ? `${url}/staff` : `${url}/staff/bookings/${b.id}`],
    end: isVilla
      ? "Airbnb closes these nights when it next hears from us. Villa dates in the backend shows when. Reply to this email to write to the guest."
      : "Reply to this email to write to the guest.",
  };
  return {
    to,
    replyTo: b.email,
    subject: `${testMark()}New booking: ${room}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write(letter),
  };
}

export function cancelledForGuest(b: Booking, url: string, rooms: NamedRoom[]): Email {
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Cancelled: your stay at ${site.name}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "Your booking is cancelled",
      intro: `${oneLine(b.name)}, you cancelled this stay. Your refund goes to the card you paid with. It can take a week or two to show there, and your booking page says when it has been sent.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, b.roomTypeId === VILLA),
        ...moneyBack(rooms),
      ],
      link: ["See my booking", `${url}/reserve/booking/${b.id}`],
      end: `Didn’t cancel this, or have a question? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

export function cancelledForUs(b: Booking, rooms: NamedRoom[], url: string, to: string[]): Email {
  const room = namesOf(rooms);
  const isVilla = b.roomTypeId === VILLA;
  return {
    to,
    replyTo: b.email,
    subject: `${testMark()}Cancelled: ${room}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "A guest cancelled",
      intro: `${oneLine(b.name)} cancelled ${room} on the website. The dates are open again. Stripe takes the refund from your balance there. If that is too low, the refund waits, and the backend tells you.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, isVilla),
        ...moneyBack(rooms),
        ["Email", b.email],
        ["Phone", b.phone],
      ],
      link: ["Open in the backend", isVilla ? `${url}/staff` : `${url}/staff/bookings/${b.id}`],
      end: isVilla
        ? "Airbnb opens these nights when it next hears from us. Villa dates in the backend shows when. Reply to this email to write to the guest."
        : "Reply to this email to write to the guest.",
    }),
  };
}

function moneyBack(rooms: NamedRoom[]): [string, string][] {
  const { currency } = rooms[0].booking;
  // Once a booking is cancelled, what was paid stays on it and the refund is next to it.
  const paid = total(rooms, (b) => b.paidCents);
  const back = total(rooms, (b) => b.refundedCents);
  return [
    ["Paid", money(paid, currency)],
    ["Processing fee", money(paid - back, currency)],
    ["Refund", money(back, currency)],
  ];
}

/** A few days before the rest is due, for guests who paid a deposit. */
export function payTheRest(b: Booking, rooms: NamedRoom[], url: string): Email {
  const owed = money(total(rooms, owedOf), b.currency);
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}The rest of your stay at ${site.name}`,
    ...write({
      title: "The rest of your stay",
      intro: `Dear ${oneLine(b.name)}, you paid a deposit when you booked. Please pay the rest by ${longDay(b.balanceOn!)}. If you have just done that, there is nothing left to do.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, false),
        ["Still to pay", owed],
      ],
      link: ["Pay on my booking page", `${url}/reserve/booking/${b.groupId ?? b.id}`],
      end: `Questions? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

/** A few days before we charge the second half of a villa stay. */
export function soonCharged(b: Booking, rooms: NamedRoom[], url: string): Email {
  const until = lastDayToCancel(b);
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}The second half of your stay at ${site.name}`,
    ...write({
      title: "The second half of your stay",
      intro: `Dear ${oneLine(b.name)}, on ${longDay(b.balanceOn!)} we charge the second half to the card you booked with. There is nothing you need to do.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, true),
        ["Second half", money(total(rooms, owedOf), b.currency)],
        ...(until ? ([["Last day to cancel online", longDay(until)]] as [string, string][]) : []),
      ],
      link: ["See my booking", `${url}/reserve/booking/${b.id}`],
      end: `Questions? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

/** The card was refused for the second half of a villa stay. */
export function unpaidForGuest(b: Booking, rooms: NamedRoom[], url: string, by: Day): Email {
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Please pay the second half of your stay at ${site.name}`,
    ...write({
      title: "Your payment didn’t go through",
      intro: `Dear ${oneLine(b.name)}, we tried to charge the second half of your stay, but your bank didn’t accept it. Please pay it on your booking page by ${longDay(by)}, with the same card or another one. If it is still unpaid after that day, we cancel your booking and keep the first half.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, true),
        ["To pay", money(total(rooms, owedOf), b.currency)],
      ],
      link: ["Pay the second half", `${url}/reserve/booking/${b.id}`],
      end: `Questions? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

export function unpaidForUs(b: Booking, rooms: NamedRoom[], url: string, to: string[], by: Day): Email {
  return {
    to,
    replyTo: b.email,
    subject: `${testMark()}Second half not paid: ${b.reference}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "The second half is not paid",
      intro: `The card of ${oneLine(b.name)} was refused. We sent them a link to pay, and we try the card again on the next two days. If it is not paid by the end of ${longDay(by)}, the booking is cancelled by itself and the dates open again.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, true),
        ["Not paid", money(total(rooms, owedOf), b.currency)],
        ["Email", b.email],
        ["Phone", b.phone],
      ],
      link: ["Open in the backend", `${url}/staff`],
      end: "Reply to this email to write to the guest.",
    }),
  };
}

/** We cancelled a villa stay, because its second half was not paid in time. */
export function endedForGuest(b: Booking, rooms: NamedRoom[], url: string): Email {
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Cancelled: your stay at ${site.name}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "Your booking is cancelled",
      intro: `Dear ${oneLine(b.name)}, the second half of your stay was not paid in time, so we cancelled your booking. As in the terms you agreed to, the first half is not refunded.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, true),
        ["Paid, not refunded", money(b.paidCents - b.refundedCents, b.currency)],
      ],
      link: ["See my booking", `${url}/reserve/booking/${b.id}`],
      end: `Still want to come, or think this is wrong? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

export function endedForUs(b: Booking, rooms: NamedRoom[], url: string, to: string[]): Email {
  return {
    to,
    replyTo: b.email,
    subject: `${testMark()}Cancelled, not paid: ${b.reference}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "A booking was cancelled, because it was not paid",
      intro: `${oneLine(b.name)} did not pay the second half in time. The dates are open again here, and on Airbnb when it next hears from us. We kept the first half.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(rooms, true),
        ["Kept", money(b.paidCents - b.refundedCents, b.currency)],
        ["Email", b.email],
        ["Phone", b.phone],
      ],
      link: ["Open in the backend", `${url}/staff`],
      end: "Reply to this email to write to the guest.",
    }),
  };
}

/** A few days before a hotel guest arrives. `words` is what the manager wrote. */
export function beforeStay(b: Booking, rooms: NamedRoom[], url: string, words: string): Email {
  const owed = total(rooms, owedOf);
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Your stay at ${site.name} starts ${short(b.startsOn)}`,
    ...write({
      title: "See you soon",
      intro: `Dear ${oneLine(b.name)},`,
      more: words,
      facts: [
        ["Booking reference", b.reference],
        [rooms.length > 1 ? "Rooms" : "Room", namesOf(rooms)],
        ...stayFacts(rooms, false),
        ...(owed > 0
          ? ([["Still to pay", money(owed, b.currency)]] as [string, string][])
          : []),
        ["Address", site.address],
      ],
      link: ["Tell us when you arrive", `${url}/reserve/booking/${b.groupId ?? b.id}`],
      end: `Questions? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

/** The day a hotel guest leaves. */
export function afterStay(
  b: Booking,
  url: string,
  words: string,
  gift: { offer: Offer; key: string } | null,
  /** Ask how it was, on their booking page. */
  asks = false,
): Email {
  const page = `${url}/reserve/booking/${b.groupId ?? b.id}`;
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Thank you for staying at ${site.name}`,
    ...write({
      title: "Thank you for staying with us",
      intro: `Dear ${oneLine(b.name)},`,
      more: gift
        ? `${words}\n\nWhen you come back, the code ${gift.offer.code} takes ${gift.offer.percent}% off your room${gift.offer.until ? `, if you book by ${longDay(gift.offer.until)}` : ""}.`
        : words,
      facts: [],
      link: asks
        ? ["Tell us how it was", `${page}#review`]
        : gift
          ? ["Book another stay", `${url}/reserve/hotel?offer=${gift.offer.code}`]
          : undefined,
      end: `${site.name}, ${site.address}`,
      stop: gift ? `${url}/news/${gift.key}` : undefined,
    }),
  };
}

/** Both emails around a stay as a guest would get them, with a made-up booking. */
export async function sampleEmails(
  db: Db,
  hotel: HotelSettings,
  url: string,
  to: string,
): Promise<Email[]> {
  const today = todayInSriLanka();
  const now = new Date();
  const booking: Booking = {
    id: "example",
    reference: "EXAMPL",
    roomTypeId: "example",
    guestId: null,
    source: "website",
    fromAd: false,
    status: "confirmed",
    startsOn: addDays(today, hotel.beforeDays),
    endsOn: addDays(today, hotel.beforeDays + 3),
    sameDay: false,
    adults: 2,
    children: 0,
    name: "Example Guest",
    email: to,
    phone: "",
    note: "",
    currency: "usd",
    totalCents: 60_000,
    extrasCents: 0,
    paidCents: 60_000,
    refundedCents: 0,
    terms: "",
    cancelDays: null,
    stripeSession: null,
    stripePayment: null,
    heldUntil: now,
    arrivedAt: null,
    leftAt: null,
    createdAt: now,
    arrivalTime: "",
    offerCode: "",
    priceLines: [],
    wantsNews: false,
    groupId: null,
    planId: null,
    planName: "",
    chosenExtras: [],
    depositCents: null,
    balanceOn: null,
    cameFrom: "",
    partnerId: null,
    commissionPercent: 0,
    commissionPaidOn: null,
    roomGroupId: null,
    noShowAt: null,
    doorCode: "",
    siteRef: "",
  };
  const offer = await readOffer(db, HOTEL, hotel.afterOffer, today);
  return [
    beforeStay(booking, [{ booking, room: "example room" }], url, hotel.beforeText),
    afterStay(booking, url, hotel.afterText, offer && { offer, key: "example" }, hotel.askReview),
  ];
}
