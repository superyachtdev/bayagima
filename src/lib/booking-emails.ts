import "server-only";
import { and, asc, eq, gt, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Db } from "@/db";
import { bookingEmails, bookings, roomTypes } from "@/db/schema";
import { site, villa } from "@/content/site";
import { VILLA } from "./availability";
import { owedOf } from "./bills";
import { cancelUntil, longDay } from "./cancel-days";
import { addDays, formatDay, nightsBetween, todayInSriLanka, type Day } from "./dates";
import { emailSettings, sendEmail, type Email, type EmailSettings } from "./email";
import { HOTEL } from "./hotel";
import { readSettings, type HotelSettings } from "./hotel-settings";
import { oneLine, testMark, write, type Letter } from "./letter";
import { activeKeys } from "./news";
import { readOffer, type Offer } from "./offers";
import { countNights, money } from "./rates";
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

/** News of a cancellation is for cancelled bookings, and everything else for the ones that stand. */
const stillTrue = sql`${bookings.status} =
  case when ${bookingEmails.kind} in ('cancelled', 'cancelled-us') then 'cancelled' else 'confirmed' end`;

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
        or(ne(bookingEmails.kind, "before"), isNull(bookings.arrivedAt)),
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
    let email: Email;
    if (kind === "us") email = forUs(booking, room, url, settings.us);
    else if (kind === "guest") email = forGuest(booking, room, url);
    else if (kind === "cancelled") email = cancelledForGuest(booking, url);
    else if (kind === "cancelled-us") email = cancelledForUs(booking, room, url, settings.us);
    else if (kind === "before") email = beforeStay(booking, room, url, hotel!.beforeText);
    else {
      // An offer is advertising, so it only goes to people who agreed to that.
      const key = (await activeKeys(db, [booking.email])).get(booking.email);
      const offer = key ? await readOffer(db, HOTEL, hotel!.afterOffer, todayInSriLanka(now)) : null;
      email = afterStay(booking, url, hotel!.afterText, key && offer ? { offer, key } : null);
    }
    const error = await sendEmail(settings, email, `booking-${booking.id}-${kind}`);
    await db
      .update(bookingEmails)
      .set(error ? { error } : { sentAt: now, error: null })
      .where(row);
    // The reason can quote an address, so it is only shown to staff.
    if (error) console.error("A booking email was not sent");
  }
}

/**
 * Notes down the emails for hotel guests who arrive in the next days, and for those who have just
 * left. Each booking gets each of them once. Both are off until a manager turns them on.
 */
export async function planStayEmails(db: Db, now = new Date()): Promise<void> {
  const { mailBefore, beforeDays, mailAfter } = await readSettings(db);
  const today = todayInSriLanka(now);
  const add = (kind: "before" | "after", when: SQL) =>
    db
      .insert(bookingEmails)
      .select(
        sql`select ${bookings.id}, ${kind}, ${now.getTime()}, null, null, null from ${bookings}
          where ${bookings.status} = 'confirmed' and ${bookings.email} <> '' and ${when}
          and ${bookings.roomTypeId} in (select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`,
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

function stayFacts(b: Booking, isVilla: boolean): [string, string][] {
  return [
    ["Arrive", longDay(b.startsOn)],
    ["Leave", longDay(b.endsOn)],
    ["Stay", countNights(nightsBetween(b.startsOn, b.endsOn))],
    ...(isVilla ? [] : ([["Guests", String(b.adults + b.children)]] as [string, string][])),
  ];
}

export function forGuest(b: Booking, room: string, url: string): Email {
  const isVilla = b.roomTypeId === VILLA;
  const until = cancelUntil(b, todayInSriLanka(b.createdAt));
  const letter: Letter = {
    title: "Your stay is booked",
    intro: `Thank you, ${oneLine(b.name)}. ${isVilla ? "The whole villa is yours for these dates." : `Your ${room} is booked.`}`,
    facts: [
      ["Booking reference", b.reference],
      ...stayFacts(b, isVilla),
      ...b.priceLines.map((l): [string, string] => [l.what, money(l.cents, b.currency)]),
      ["Paid", money(b.paidCents, b.currency)],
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

const AIRBNB_CALENDAR: [string, string] = ["Open the Airbnb calendar", villa.airbnbCalendar];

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
    alsoLink: isVilla ? AIRBNB_CALENDAR : undefined,
    end: isVilla
      ? "Please block these nights on Airbnb now. Until you do, someone can still book them there, because Airbnb only reads our calendar about every three hours. You can block them by hand, or open Availability, Connect to another website, this site’s calendar, Refresh. Reply to this email to write to the guest."
      : "Reply to this email to write to the guest.",
  };
  return {
    to,
    replyTo: b.email,
    subject: `${testMark()}New booking: ${room}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write(letter),
  };
}

export function cancelledForGuest(b: Booking, url: string): Email {
  return {
    to: [b.email],
    replyTo: site.email,
    subject: `${testMark()}Cancelled: your stay at ${site.name}, ${short(b.startsOn)} to ${short(b.endsOn)}`,
    ...write({
      title: "Your booking is cancelled",
      intro: `${oneLine(b.name)}, you cancelled this stay. Your refund goes to the card you paid with. It can take a week or two to show there, and your booking page says when it has been sent.`,
      facts: [
        ["Booking reference", b.reference],
        ...stayFacts(b, b.roomTypeId === VILLA),
        ...moneyBack(b),
      ],
      link: ["See my booking", `${url}/reserve/booking/${b.id}`],
      end: `Didn’t cancel this, or have a question? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}

export function cancelledForUs(b: Booking, room: string, url: string, to: string[]): Email {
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
        ...stayFacts(b, isVilla),
        ...moneyBack(b),
        ["Email", b.email],
        ["Phone", b.phone],
      ],
      link: ["Open in the backend", isVilla ? `${url}/staff` : `${url}/staff/bookings/${b.id}`],
      alsoLink: isVilla ? AIRBNB_CALENDAR : undefined,
      end: isVilla
        ? "If you blocked these nights on Airbnb by hand, open them again there. Otherwise Airbnb opens these nights when it next reads our calendar, in about three hours. Reply to this email to write to the guest."
        : "Reply to this email to write to the guest.",
    }),
  };
}

const moneyBack = (b: Booking): [string, string][] => [
  ["Paid", money(b.paidCents, b.currency)],
  ["Card payment fee", money(b.paidCents - b.refundedCents, b.currency)],
  ["Refund", money(b.refundedCents, b.currency)],
];

/** A few days before a hotel guest arrives. `words` is what the manager wrote. */
export function beforeStay(b: Booking, room: string, url: string, words: string): Email {
  const owed = owedOf(b);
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
        ["Room", room],
        ...stayFacts(b, false),
        ...(owed > 0
          ? ([["Still to pay", money(owed, b.currency)]] as [string, string][])
          : []),
        ["Address", site.address],
      ],
      link: ["Tell us when you arrive", `${url}/reserve/booking/${b.id}`],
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
): Email {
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
      link: gift ? ["Book another stay", `${url}/reserve/hotel?offer=${gift.offer.code}`] : undefined,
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
    status: "confirmed",
    startsOn: addDays(today, hotel.beforeDays),
    endsOn: addDays(today, hotel.beforeDays + 3),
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
  };
  const offer = await readOffer(db, HOTEL, hotel.afterOffer, today);
  return [
    beforeStay(booking, "example room", url, hotel.beforeText),
    afterStay(booking, url, hotel.afterText, offer && { offer, key: "example" }),
  ];
}
