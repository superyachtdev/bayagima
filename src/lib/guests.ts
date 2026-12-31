import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  billNames,
  jobs,
  photos,
  bookings,
  charges,
  guestEmails,
  guests,
  hotelSignups,
  invoices,
  mailingEmails,
  newsList,
  orders,
  payments,
  reviews,
  roomTypes,
  sentEmails,
  stayGuests,
} from "@/db/schema";
import { owedOf } from "./bills";
import type { Day } from "./dates";
import { forgetMessages, readMessagesOf } from "./inbox";
import { matches, type GuestFilter } from "./guest-filter";
import { HOTEL } from "./hotel";

export type Guest = typeof guests.$inferSelect;

const hotelTypes = sql`(select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`;

/**
 * Gives every confirmed hotel booking a guest profile, matched by email. Running it again changes
 * nothing, so it can also pick up bookings that were missed. The villa keeps no profiles.
 */
export async function linkGuests(db: Db): Promise<void> {
  const waiting = and(
    eq(bookings.status, "confirmed"),
    isNull(bookings.guestId),
    ne(bookings.email, ""),
    sql`${bookings.roomTypeId} in ${hotelTypes}`,
  );
  await db.batch([
    db
      .insert(guests)
      .select(
        sql`select lower(hex(randomblob(16))), ${bookings.name}, ${bookings.email}, ${bookings.phone},
          '', '', '', '', unixepoch() * 1000, '', '', '[]'
          from ${bookings} where ${waiting}
          and ${bookings.email} not in (select ${guestEmails.email} from ${guestEmails})`,
      )
      .onConflictDoNothing(),
    // Whoever ticked the box for news, once their booking is real.
    db
      .insert(newsList)
      .select(
        sql`select ${bookings.email}, lower(hex(randomblob(16))), max(${bookings.createdAt}),
          'Ticked the box while booking', null
          from ${bookings} where ${waiting} and ${bookings.wantsNews} = 1 group by ${bookings.email}`,
      )
      .onConflictDoUpdate({
        target: newsList.email,
        set: { agreedAt: sql`excluded.agreed_at`, how: sql`excluded.how`, stoppedAt: null },
      }),
    db
      .update(bookings)
      .set({
        guestId: sql`coalesce(
          (select ${guests.id} from ${guests} where ${guests.email} = ${bookings.email}),
          (select ${guestEmails.guestId} from ${guestEmails} where ${guestEmails.email} = ${bookings.email}))`,
      })
      .where(waiting),
  ]);
}

export async function readGuest(db: Db, id: string) {
  const [[guest], stays] = await db.batch([
    db.select().from(guests).where(eq(guests.id, id)),
    db
      .select({ booking: bookings, room: roomTypes.name })
      .from(bookings)
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .where(eq(bookings.guestId, id))
      .orderBy(desc(bookings.startsOn)),
  ]);
  return guest && { guest, stays };
}

/** Finds guests by part of a name, email or phone number. */
export function findGuests(db: Db, search: string, filter: GuestFilter = {}) {
  const has = (column: typeof guests.name | typeof guests.email | typeof guests.phone) =>
    sql`instr(lower(${column}), ${search.trim().toLowerCase()}) > 0`;
  return db
    .select({
      id: guests.id,
      name: guests.name,
      email: guests.email,
      phone: guests.phone,
      allergies: guests.allergies,
      stays: sql<number>`count(${bookings.id})`,
      last: sql<string | null>`max(${bookings.startsOn})`,
    })
    .from(guests)
    .leftJoin(
      bookings,
      and(eq(bookings.guestId, guests.id), eq(bookings.status, "confirmed"), isNotNull(bookings.guestId)),
    )
    .where(
      and(
        search.trim() ? or(has(guests.name), has(guests.email), has(guests.phone)) : undefined,
        matches(filter),
      ),
    )
    .groupBy(guests.id)
    .orderBy(desc(sql`max(${bookings.startsOn})`))
    .limit(50);
}

export type GuestDetails = Omit<Guest, "id" | "createdAt">;

/** Returns false when another guest already has this email. */
export async function saveGuest(db: Db, id: string, details: GuestDetails): Promise<boolean> {
  if (details.email) {
    const [other] = await db
      .select({ id: guests.id })
      .from(guests)
      .where(and(eq(guests.email, details.email), ne(guests.id, id)));
    if (other) return false;
  }
  await db.update(guests).set(details).where(eq(guests.id, id));
  return true;
}

// ---------------------------------------------------------------- one person, one profile

/** Digits only, without a leading 0 or country code getting in the way. */
const phoneEnd = (phone: string) => phone.replace(/\D/g, "").slice(-8);
const digits = sql`replace(replace(replace(replace(replace(replace(${guests.phone}, ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), '/', '')`;

/** Other profiles that look like the same person: the same name, or the same phone number. */
export async function findTwins(db: Db, guest: Guest): Promise<Guest[]> {
  const phone = phoneEnd(guest.phone);
  return db
    .select()
    .from(guests)
    .where(
      and(
        ne(guests.id, guest.id),
        or(
          sql`lower(trim(${guests.name})) = ${guest.name.trim().toLowerCase()}`,
          phone.length === 8 ? sql`substr(${digits}, -8) = ${phone}` : undefined,
        ),
      ),
    )
    .limit(10);
}

const both = (a: string, b: string, between: string) =>
  !b || a.toLowerCase().includes(b.toLowerCase()) ? a : a ? `${a}${between}${b}` : b;

/**
 * Makes one profile out of two. Nothing written down is lost: the stays and the notes move to the
 * profile we keep, and so does the other email, so that their next booking finds it.
 */
export async function mergeGuests(db: Db, keepId: string, otherId: string): Promise<boolean> {
  if (keepId === otherId) return false;
  const found = await db
    .select()
    .from(guests)
    .where(or(eq(guests.id, keepId), eq(guests.id, otherId)));
  const keep = found.find((g) => g.id === keepId);
  const other = found.find((g) => g.id === otherId);
  if (!keep || !other) return false;
  const email = keep.email ?? other.email;
  await db.batch([
    db.update(bookings).set({ guestId: keepId }).where(eq(bookings.guestId, otherId)),
    db.update(guestEmails).set({ guestId: keepId }).where(eq(guestEmails.guestId, otherId)),
    // First, because two profiles can't have the same email.
    db.delete(guests).where(eq(guests.id, otherId)),
    db
      .update(guests)
      .set({
        email,
        phone: keep.phone || other.phone,
        country: keep.country || other.country,
        allergies: both(keep.allergies, other.allergies, "; "),
        preferences: both(keep.preferences, other.preferences, "\n"),
        notes: both(
          both(keep.notes, other.notes, "\n"),
          keep.phone && other.phone && phoneEnd(keep.phone) !== phoneEnd(other.phone)
            ? `Also: ${other.phone}`
            : "",
          "\n",
        ),
        birthday: keep.birthday || other.birthday,
        anniversary: keep.anniversary || other.anniversary,
        tags: [...new Set([...keep.tags, ...other.tags])].sort(),
      })
      .where(eq(guests.id, keepId)),
    ...(other.email && other.email !== email
      ? [
          db
            .insert(guestEmails)
            .values({ email: other.email, guestId: keepId })
            .onConflictDoUpdate({ target: guestEmails.email, set: { guestId: keepId } }),
        ]
      : []),
  ]);
  return true;
}

export const readOtherEmails = (db: Db, id: string) =>
  db.select({ email: guestEmails.email }).from(guestEmails).where(eq(guestEmails.guestId, id));

/** All emails of a guest: on the profile, from merged profiles, and on their bookings. */
async function emailsOf(db: Db, guest: Guest): Promise<string[]> {
  const [others, booked] = await Promise.all([
    readOtherEmails(db, guest.id),
    db.selectDistinct({ email: bookings.email }).from(bookings).where(eq(bookings.guestId, guest.id)),
  ]);
  const all = [guest.email ?? "", ...others.map((o) => o.email), ...booked.map((b) => b.email)];
  return [...new Set(all.filter(Boolean))];
}

/** Everything we keep about a guest, for when they ask to see it. */
export async function exportGuest(db: Db, id: string) {
  const found = await readGuest(db, id);
  if (!found) return null;
  const { guest, stays } = found;
  const emails = await emailsOf(db, guest);
  const ids = stays.map((s) => s.booking.id);
  const [people, bills, paid, papers, news, signups, food, asked, said, talk, letters] = await Promise.all([
    ids.length ? db.select().from(stayGuests).where(inArray(stayGuests.bookingId, ids)) : [],
    ids.length ? db.select().from(charges).where(inArray(charges.bookingId, ids)) : [],
    ids.length ? db.select().from(payments).where(inArray(payments.bookingId, ids)) : [],
    ids.length ? db.select().from(invoices).where(inArray(invoices.bookingId, ids)) : [],
    emails.length ? db.select().from(newsList).where(inArray(newsList.email, emails)) : [],
    emails.length ? db.select().from(hotelSignups).where(inArray(hotelSignups.email, emails)) : [],
    ids.length ? db.select().from(orders).where(inArray(orders.bookingId, ids)) : [],
    ids.length ? db.select().from(jobs).where(inArray(jobs.bookingId, ids)) : [],
    ids.length ? db.select().from(reviews).where(inArray(reviews.bookingId, ids)) : [],
    readMessagesOf(db, ids),
    ids.length ? db.select().from(sentEmails).where(inArray(sentEmails.bookingId, ids)) : [],
  ]);
  return {
    profile: guest,
    emails,
    stays: stays.map((s) => ({ ...s.booking, room: s.room })),
    peopleInTheRoom: people,
    extras: bills,
    orders: food,
    requests: asked,
    reviews: said,
    messages: talk,
    emailsToThem: letters,
    payments: paid,
    invoices: papers,
    news: news.map(({ email, agreedAt, how, stoppedAt }) => ({ email, agreedAt, how, stoppedAt })),
    openingList: signups,
  };
}

/**
 * Deletes what we know about a guest. The stays stay, without a name, so the income of past months
 * is still right, and so do invoices, because the law wants those kept. Returns why not, or null.
 */
export async function forgetGuest(
  db: Db,
  id: string,
  today: Day,
): Promise<"unknown" | "coming" | "owing" | null> {
  const found = await readGuest(db, id);
  if (!found) return "unknown";
  const { guest, stays } = found;
  const real = stays.map((s) => s.booking).filter((b) => b.status === "confirmed");
  if (real.some((b) => (b.arrivedAt ? !b.leftAt : b.endsOn > today))) return "coming";
  if (real.some((b) => owedOf(b) !== 0)) return "owing";
  const emails = await emailsOf(db, guest);
  const theirs = sql`(select ${bookings.id} from ${bookings} where ${bookings.guestId} = ${id})`;
  await db.batch([
    forgetMessages(db, stays.map((s) => s.booking.id), emails),
    db.delete(stayGuests).where(sql`${stayGuests.bookingId} in ${theirs}`),
    db.delete(sentEmails).where(sql`${sentEmails.bookingId} in ${theirs}`),
    db.delete(billNames).where(sql`${billNames.bookingId} in ${theirs}`),
    db.update(reviews).set({ name: "Forgotten guest" }).where(sql`${reviews.bookingId} in ${theirs}`),
    db.delete(jobs).where(sql`${jobs.bookingId} in ${theirs}`),
    db.delete(photos).where(and(eq(photos.kind, "booking"), sql`${photos.ref} in ${theirs}`)),
    db.update(orders).set({ note: "" }).where(sql`${orders.bookingId} in ${theirs}`),
    ...(emails.length > 0
      ? [
          db.delete(newsList).where(inArray(newsList.email, emails)),
          db.delete(hotelSignups).where(inArray(hotelSignups.email, emails)),
          db.delete(mailingEmails).where(inArray(mailingEmails.email, emails)),
        ]
      : []),
    db
      .update(bookings)
      .set({ name: "Forgotten guest", email: "", phone: "", note: "", arrivalTime: "", doorCode: "", guestId: null })
      .where(eq(bookings.guestId, id)),
    db.delete(guests).where(eq(guests.id, id)),
  ]);
  return null;
}
