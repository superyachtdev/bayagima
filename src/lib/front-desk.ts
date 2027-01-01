import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { bookingEmails, bookingNights, bookings, guests, photos, rooms, roomTypes, stayGuests } from "@/db/schema";
import { isOwing, isUnlocked, owedOf } from "./bills";
import { newReference, readBooking, saveBooking, type Booking } from "./bookings";
import { addDays, formatDay, nightsBetween, type Block, type Day, leavesOn } from "./dates";
import { linkGuests } from "./guests";
import type { PriceLine } from "./rates";
import { HOTEL, nightAlreadySold, sellNights, type Room } from "./hotel";

/** What staff do with hotel bookings. The villa is always let whole, so it is not in here. */

export type NewStay = {
  roomTypeId: string;
  /** Any free room of the type when left out. */
  unit?: number;
  stay: Block;
  /** They leave on the day they arrive, and `stay` is that one night. */
  sameDay?: boolean;
  adults: number;
  children: number;
  name: string;
  email: string;
  phone: string;
  note: string;
  currency: string;
  totalCents: number;
  terms: string;
  planId?: number;
  planName?: string;
  /** How the price was made up. Empty when it was agreed. */
  priceLines?: PriceLine[];
  /** Sends the guest an email that the stay is booked. */
  confirm?: boolean;
  /** Someone who has a profile already. */
  guestId?: string;
  cameFrom?: string;
  partnerId?: number;
  commissionPercent?: number;
  /** The number that a booking site gave it. */
  siteRef?: string;
  /** The room was kept for them, and this booking takes the place of that hold. */
  hold?: string;
};

/** How many days back staff can still enter a stay, after a time without internet. */
export const ENTER_LATE = 3;

/** Books a guest who called, wrote or walked in. Returns the booking, or null if no room is free. */
export async function addStay(db: Db, s: NewStay, now = new Date()): Promise<string | null> {
  const id = crypto.randomUUID();
  // Without an email there is nothing to match, so this is a new person.
  const newGuest = !s.guestId && !s.email ? crypto.randomUUID() : null;
  if (newGuest) await db.insert(guests).values({ id: newGuest, name: s.name, phone: s.phone });
  const saved = await saveBooking(
    db,
    {
      id,
      reference: newReference(),
      source: "staff",
      status: "confirmed",
      roomTypeId: s.roomTypeId,
      startsOn: s.stay.start,
      endsOn: s.stay.end,
      sameDay: s.sameDay,
      adults: s.adults,
      children: s.children,
      name: s.name,
      email: s.email,
      phone: s.phone,
      note: s.note,
      currency: s.currency,
      totalCents: s.totalCents,
      terms: s.terms,
      planId: s.planId,
      planName: s.planName,
      priceLines: s.priceLines,
      cameFrom: s.cameFrom,
      partnerId: s.partnerId,
      commissionPercent: s.commissionPercent,
      siteRef: s.siteRef,
      guestId: s.guestId ?? newGuest,
      heldUntil: now,
      createdAt: now,
    },
    s.unit === undefined ? undefined : [s.unit],
    s.hold,
  );
  if (!saved) {
    if (newGuest) await db.delete(guests).where(eq(guests.id, newGuest));
    return null;
  }
  if (s.confirm && s.email) {
    await db.insert(bookingEmails).values({ bookingId: id, kind: "guest", createdAt: now });
  }
  await linkGuests(db);
  return id;
}

/** Keeps a room empty, for repairs or our own use. False if someone is booked into it. */
export function closeRoom(
  db: Db,
  room: Pick<Room, "roomTypeId" | "unit">,
  stay: Block,
  why: string,
  now = new Date(),
): Promise<boolean> {
  return saveBooking(
    db,
    {
      id: crypto.randomUUID(),
      reference: newReference(),
      source: "staff",
      status: "closed",
      roomTypeId: room.roomTypeId,
      startsOn: stay.start,
      endsOn: stay.end,
      adults: 0,
      children: 0,
      name: "",
      email: "",
      phone: "",
      note: why,
      currency: "usd",
      totalCents: 0,
      terms: "",
      heldUntil: now,
      createdAt: now,
    },
    [room.unit],
  );
}

export async function reopenRoom(db: Db, id: string): Promise<boolean> {
  const gone = await db
    .delete(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.status, "closed")))
    .returning({ id: bookings.id });
  return gone.length > 0;
}

/**
 * Moves a booking to another room, other dates or both. The price stays unless a new one is given.
 * Once the guest has checked in, nights before `today` stay as they were, and the room they leave
 * needs cleaning. Returns false, and changes nothing, if the room is taken on any of the nights.
 */
export async function moveStay(
  db: Db,
  id: string,
  to: { room: Pick<Room, "roomTypeId" | "unit">; stay: Block; sameDay?: boolean; totalCents?: number },
  today: Day,
): Promise<boolean> {
  const before = await readBooking(db, id);
  if (!before || before.leftAt) return false;
  if (before.arrivedAt && (to.stay.start !== before.startsOn || to.stay.end < today)) return false;
  const from = before.arrivedAt && today > to.stay.start ? today : to.stay.start;
  const isMine = eq(bookingNights.bookingId, id);
  try {
    const [moved] = await db.batch([
      db
        .update(bookings)
        .set({
          roomTypeId: to.room.roomTypeId,
          startsOn: to.stay.start,
          endsOn: to.stay.end,
          sameDay: to.sameDay ?? false,
          // The rest of the price is due just as long before the new arrival.
          balanceOn: sql`date(${bookings.balanceOn}, ${`${nightsBetween(before.startsOn, to.stay.start)} days`})`,
          ...(to.totalCents === undefined ? {} : { totalCents: to.totalCents }),
        })
        .where(
          and(
            eq(bookings.id, id),
            inArray(bookings.status, ["confirmed", "closed", "on-hold"]),
            before.arrivedAt ? isNotNull(bookings.arrivedAt) : isNull(bookings.arrivedAt),
            isNull(bookings.leftAt),
            isHotel(bookings.roomTypeId),
            inUse(to.room),
            // The room is on bill 1, and an invoice locks that.
            to.totalCents === undefined
              ? undefined
              : or(eq(bookings.totalCents, to.totalCents), isUnlocked(id, 1)),
          ),
        )
        .returning({ id: bookings.id }),
      // The rest only happens to a booking that has just taken on the new dates.
      db
        .update(rooms)
        .set({ cleaning: "dirty" })
        .where(
          and(
            sql`${before.arrivedAt ? 1 : 0} = 1`,
            hasMoved(id, to),
            sql`not (${rooms.roomTypeId} = ${to.room.roomTypeId} and ${rooms.unit} = ${to.room.unit})`,
            justUsed(id, today),
          ),
        ),
      db
        .delete(bookingNights)
        .where(
          and(
            isMine,
            before.arrivedAt ? gte(bookingNights.night, from) : undefined,
            hasMoved(id, to),
          ),
        ),
      sellNights(
        db,
        id,
        to.room.roomTypeId,
        to.room.unit,
        { start: from, end: to.stay.end },
        hasMoved(id, to),
      ),
    ]);
    return moved.length > 0;
  } catch (error) {
    if (nightAlreadySold(error)) return false;
    throw error;
  }
}

/** Rooms that a guest slept in last, or could have used today. */
const justUsed = (id: string, today: Day) =>
  sql`exists (select 1 from ${bookingNights} inner join ${bookings} on ${bookings.id} = ${bookingNights.bookingId}
    where ${bookings.id} = ${id} and ${bookingNights.night} <= ${today}
    and ${bookingNights.night} >= min(${addDays(today, -1)}, date(${bookings.endsOn}, '-1 day'))
    and ${bookingNights.roomTypeId} = ${rooms.roomTypeId} and ${bookingNights.unit} = ${rooms.unit})`;

const isHotel = (roomTypeId: typeof bookings.roomTypeId | typeof rooms.roomTypeId) =>
  sql`${roomTypeId} in (select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL})`;

/** True for a hotel room that we use. */
const inUse = (room: Pick<Room, "roomTypeId" | "unit">) =>
  sql`exists (select 1 from ${rooms} where ${rooms.roomTypeId} = ${room.roomTypeId}
    and ${rooms.unit} = ${room.unit} and ${rooms.active} = 1 and ${isHotel(rooms.roomTypeId)})`;

// ---------------------------------------------------------------- arriving and leaving

export type Person = Omit<typeof stayGuests.$inferInsert, "id" | "bookingId">;

const MOST_PEOPLE = 12;
/** Who the booking is for, and how it reached us. A new email also means another profile. */
export async function saveContact(
  db: Db,
  id: string,
  to: Pick<Booking, "name" | "email" | "phone" | "cameFrom" | "partnerId" | "commissionPercent">,
): Promise<boolean> {
  const saved = await db
    .update(bookings)
    .set({
      ...to,
      guestId: to.email
        ? sql`case when ${bookings.email} = ${to.email} then ${bookings.guestId} end`
        : sql`${bookings.guestId}`,
    })
    .where(and(eq(bookings.id, id), eq(bookings.status, "confirmed"), isHotel(bookings.roomTypeId)))
    .returning({ id: bookings.id });
  await linkGuests(db);
  return saved.length > 0;
}

/**
 * Plans another room from a night on, for a guest who can't have one room for the whole stay. The
 * booking then belongs to the type of the last room. False if that room is taken.
 */
export async function planRoomChange(
  db: Db,
  id: string,
  room: Pick<Room, "roomTypeId" | "unit">,
  from: Day,
  today: Day,
): Promise<boolean> {
  const booking = await readBooking(db, id);
  if (!booking || from <= booking.startsOn || from >= booking.endsOn || from <= today) return false;
  const stands = sql`${inUse(room)} and exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} = 'confirmed' and ${bookings.leftAt} is null
    and ${bookings.startsOn} = ${booking.startsOn} and ${bookings.endsOn} = ${booking.endsOn})`;
  try {
    const [, , moved] = await db.batch([
      db
        .delete(bookingNights)
        .where(and(eq(bookingNights.bookingId, id), gte(bookingNights.night, from), stands)),
      sellNights(db, id, room.roomTypeId, room.unit, { start: from, end: booking.endsOn }, stands),
      db
        .update(bookings)
        .set({ roomTypeId: room.roomTypeId })
        .where(and(eq(bookings.id, id), stands))
        .returning({ id: bookings.id }),
    ]);
    return moved.length > 0;
  } catch (error) {
    if (nightAlreadySold(error)) return false;
    throw error;
  }
}

/** The room a guest left today because of such a plan needs cleaning. Running it again is harmless. */
export const cleanAfterChange = (db: Db, today: Day) =>
  db
    .update(rooms)
    .set({ cleaning: "dirty" })
    .where(
      and(
        sql`coalesce(${rooms.cleanedOn}, '') < ${today}`,
        sql`exists (select 1 from booking_nights as last
          inner join booking_nights as next on next.booking_id = last.booking_id and next.night = ${today}
          inner join bookings as b on b.id = last.booking_id
          where last.night = ${addDays(today, -1)} and b.arrived_at is not null and b.left_at is null
          and last.room_type_id = ${rooms.roomTypeId} and last.unit = ${rooms.unit}
          and not (next.room_type_id = last.room_type_id and next.unit = last.unit))`,
      ),
    );

const typed = (max: number) => z.string().trim().max(max).default("");
const PersonForm = z.object({
  name: typed(120),
  nationality: typed(80),
  passport: typed(40),
  bornOn: z.literal("").or(z.iso.date()).default(""),
  address: typed(300),
});

/** The people in a form with fields like "name-0". Null if something in it can’t be right. */
export function readPeopleForm(form: FormData, before = ""): Person[] | null {
  const people: Person[] = [];
  for (let i = 0; i < MOST_PEOPLE; i++) {
    const fields = Object.keys(PersonForm.shape).map((name) => [
      name,
      form.get(`${before}${name}-${i}`) ?? undefined,
    ]);
    const person = PersonForm.safeParse(Object.fromEntries(fields));
    if (!person.success) return null;
    if (person.data.name) people.push(person.data);
  }
  return people;
}

const personRow = (db: Db, id: string, p: Person, when: SQL) =>
  db.insert(stayGuests).select(
    sql`select null, ${id}, ${p.name}, ${p.nationality}, ${p.passport}, ${p.bornOn}, ${p.address}
      where ${when}`,
  );

/**
 * Checks a guest in, or saves who stays in the room once they are in. False if it is not their
 * time. The morning they leave still counts, for a night when the internet was down.
 */
export async function checkIn(
  db: Db,
  id: string,
  people: Person[],
  today: Day,
  now = new Date(),
): Promise<boolean> {
  const isIn = sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.arrivedAt} is not null and ${bookings.status} = 'confirmed')`;
  const [, [arrived]] = await db.batch([
    db
      .update(bookings)
      .set({ arrivedAt: now })
      .where(
        and(
          eq(bookings.id, id),
          eq(bookings.status, "confirmed"),
          isHotel(bookings.roomTypeId),
          isNull(bookings.arrivedAt),
          lte(bookings.startsOn, today),
          gte(bookings.endsOn, today),
        ),
      ),
    db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.id, id), isIn)),
    db.delete(stayGuests).where(and(eq(stayGuests.bookingId, id), isIn)),
    ...people.map((p) => personRow(db, id, p, isIn)),
  ]);
  return !!arrived;
}

/**
 * Guests write down who is coming before they arrive, and the desk then only checks it against the
 * passports. False once they are here, or when there is no such booking.
 */
export async function savePeopleAhead(db: Db, id: string, people: Person[]): Promise<boolean> {
  const isComing = sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} = 'confirmed' and ${bookings.arrivedAt} is null and ${isHotel(bookings.roomTypeId)})`;
  const [saved] = await db.batch([
    db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.id, id), isComing)),
    db.delete(stayGuests).where(and(eq(stayGuests.bookingId, id), isComing)),
    ...people.map((p) => personRow(db, id, p, isComing)),
  ]);
  return saved.length > 0;
}

export const readPeople = (db: Db, id: string) =>
  db.select().from(stayGuests).where(eq(stayGuests.bookingId, id)).orderBy(asc(stayGuests.id));

/**
 * Checks a guest out. The room needs cleaning, and nights they no longer need go back on sale.
 * With `letOwe` they can leave before everything is paid, for example when a company pays later.
 */
export async function checkOut(
  db: Db,
  id: string,
  today: Day,
  letOwe = false,
  now = new Date(),
): Promise<boolean> {
  const canLeave = sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} = 'confirmed' and ${bookings.arrivedAt} is not null
    and ${bookings.leftAt} is null and (${letOwe ? 1 : 0} = 1 or not ${isOwing}))`;
  const [, , left] = await db.batch([
    db
      .update(rooms)
      .set({ cleaning: "dirty" })
      .where(
        and(
          canLeave,
          justUsed(id, today),
        ),
      ),
    db
      .delete(bookingNights)
      .where(
        and(
          eq(bookingNights.bookingId, id),
          gte(bookingNights.night, today),
          sql`exists (select 1 from ${bookings} where ${bookings.id} = ${id} and ${bookings.startsOn} < ${today})`,
          canLeave,
        ),
      ),
    db
      .update(bookings)
      .set({
        leftAt: now,
        endsOn: sql`case when ${bookings.startsOn} < ${today} then min(${bookings.endsOn}, ${today})
          else ${bookings.endsOn} end`,
      })
      .where(and(eq(bookings.id, id), canLeave))
      .returning({ id: bookings.id }),
  ]);
  return left.length > 0;
}

/** Undoes the last step, if someone pressed the wrong button. Freed nights stay free. */
export async function undoDesk(db: Db, id: string, today: Day): Promise<"in" | "out" | null> {
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));
  if (booking?.leftAt) {
    const undone = await db
      .update(bookings)
      .set({ leftAt: null })
      .where(and(eq(bookings.id, id), isNotNull(bookings.leftAt), gte(bookings.endsOn, today)))
      .returning({ id: bookings.id });
    return undone.length > 0 ? "out" : null;
  }
  const undone = await db
    .update(bookings)
    .set({ arrivedAt: null })
    .where(
      and(
        eq(bookings.id, id),
        isNotNull(bookings.arrivedAt),
        isNull(bookings.leftAt),
        eq(bookings.startsOn, today),
      ),
    )
    .returning({ id: bookings.id });
  return undone.length > 0 ? "in" : null;
}

/** Deletes passport details once they are no longer needed. 0 days keeps them. */
export async function forgetPassports(db: Db, keepDays: number, today: Day): Promise<void> {
  if (keepDays <= 0) return;
  // Papers of a booking are mostly passports too.
  await db.delete(photos).where(
    and(
      eq(photos.kind, "booking"),
      sql`${photos.ref} in (select ${bookings.id} from ${bookings}
        where ${bookings.endsOn} < ${addDays(today, -keepDays)})`,
    ),
  );
  await db
    .update(stayGuests)
    .set({ passport: "", bornOn: "", address: "" })
    .where(
      and(
        ne(sql`${stayGuests.passport} || ${stayGuests.bornOn} || ${stayGuests.address}`, ""),
        sql`${stayGuests.bookingId} in (select ${bookings.id} from ${bookings}
          where ${bookings.endsOn} < ${addDays(today, -keepDays)})`,
      ),
    );
}

// ---------------------------------------------------------------- reading

const withRoom = {
  booking: bookings,
  room: rooms,
  type: roomTypes.name,
  allergies: guests.allergies,
  likes: guests.preferences,
  birthday: guests.birthday,
  anniversary: guests.anniversary,
  /** Stays that ended before this one. */
  staysBefore: sql<number>`(select count(*) from bookings as earlier
    where earlier.guest_id = ${bookings.guestId} and earlier.left_at is not null
    and earlier.id <> ${bookings.id})`,
  /** The part of the stay in this room, for guests who changed rooms on the way. */
  from: sql<Day>`min(${bookingNights.night})`,
  until: sql<Day>`date(max(${bookingNights.night}), '+1 day')`,
};
export type StayInRoom = {
  booking: Booking;
  room: Room;
  type: string;
  allergies: string | null;
  likes: string | null;
  birthday: string | null;
  anniversary: string | null;
  staysBefore: number;
  from: Day;
  until: Day;
};

/** "Birthday on 12 March", for special days that fall in the stay, the day of leaving included. */
export function specialDays(s: Pick<StayInRoom, "birthday" | "anniversary" | "booking">): string[] {
  const { startsOn, endsOn } = s.booking;
  const during = (monthDay: string | null) => {
    if (!monthDay) return null;
    // A stay over New Year touches two years.
    const day = [startsOn, endsOn].map((d) => `${d.slice(0, 4)}-${monthDay}`)
      .find((d) => startsOn <= d && d <= endsOn);
    // Named in a leap year, so that 29 February keeps its name.
    return day ? formatDay(`2028-${monthDay}`, { day: "numeric", month: "long" }) : null;
  };
  const birthday = during(s.birthday);
  const anniversary = during(s.anniversary);
  return [
    ...(birthday ? [`Birthday on ${birthday}`] : []),
    ...(anniversary ? [`Anniversary on ${anniversary}`] : []),
  ];
}

/** What a guest told us about the time they arrive. Only until they are here. */
export async function saveArrivalTime(db: Db, id: string, arrivalTime: string): Promise<boolean> {
  const saved = await db
    .update(bookings)
    .set({ arrivalTime })
    .where(
      and(
        eq(bookings.id, id),
        eq(bookings.status, "confirmed"),
        isHotel(bookings.roomTypeId),
        isNull(bookings.arrivedAt),
      ),
    )
    .returning({ id: bookings.id });
  return saved.length > 0;
}

/** Everyone written down at check-in, for the lists that the authorities ask for. */
export const readRegister = (db: Db, { start, end }: Block) =>
  db
    .select({ person: stayGuests, booking: bookings })
    .from(stayGuests)
    .innerJoin(bookings, eq(bookings.id, stayGuests.bookingId))
    .where(
      and(
        eq(bookings.status, "confirmed"),
        isNotNull(bookings.arrivedAt),
        lt(bookings.startsOn, end),
        gte(bookings.endsOn, start),
      ),
    )
    .orderBy(asc(bookings.startsOn), asc(stayGuests.id));

function readStays(db: Db) {
  return db
    .select(withRoom)
    .from(bookings)
    .innerJoin(bookingNights, eq(bookingNights.bookingId, bookings.id))
    .innerJoin(
      rooms,
      and(eq(rooms.roomTypeId, bookingNights.roomTypeId), eq(rooms.unit, bookingNights.unit)),
    )
    .innerJoin(roomTypes, and(eq(roomTypes.id, rooms.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .leftJoin(guests, eq(guests.id, bookings.guestId))
    .groupBy(bookings.id, rooms.id)
    .$dynamic();
}

/** Every booking and closed room with a night from `start` up to `end`. */
export const staysBetween = (db: Db, { start, end }: Block): Promise<StayInRoom[]> =>
  readStays(db)
    .where(and(lt(bookings.startsOn, end), gt(bookings.endsOn, start)))
    .orderBy(asc(bookings.startsOn));

/** Guests who arrive, leave or stay on one day, and everyone whose bill is not settled. */
export async function readDay(db: Db, day: Day) {
  const all = await readStays(db)
    .where(
      and(
        eq(bookings.status, "confirmed"),
        or(
          and(lte(bookings.startsOn, day), gte(bookings.endsOn, day)),
          isOwing,
          // Still in the house after their last day.
          and(isNotNull(bookings.arrivedAt), isNull(bookings.leftAt)),
        ),
      ),
    )
    .orderBy(asc(bookings.startsOn), asc(rooms.id));
  // Someone who changed rooms is there once for each room.
  const last = all.filter((s) => s.until === s.booking.endsOn);
  return {
    arriving: all.filter((s) => s.booking.startsOn === day && s.from === day),
    /** Did not come on their first day, and still could. */
    missing: all.filter(
      (s) =>
        !s.booking.arrivedAt && s.booking.startsOn < day && s.from <= day && day < s.until,
    ),
    leaving: last.filter((s) => leavesOn(s.booking) === day),
    overdue: last.filter((s) => s.booking.arrivedAt && !s.booking.leftAt && leavesOn(s.booking) < day),
    staying: all.filter(
      (s) => s.booking.arrivedAt && s.booking.startsOn < day && s.from <= day && day < s.until,
    ),
    owing: last.filter((s) => owedOf(s.booking) !== 0),
  };
}

/** Guests who have checked in and not out, each in the room they are in now. */
export async function guestsInHouse(db: Db, today: Day): Promise<StayInRoom[]> {
  const all = await readStays(db)
    .where(
      and(
        eq(bookings.status, "confirmed"),
        isNotNull(bookings.arrivedAt),
        isNull(bookings.leftAt),
      ),
    )
    .orderBy(asc(rooms.id));
  return all.filter(
    (s) => s.from <= today && (today < s.until || s.until === s.booking.endsOn),
  );
}

/** One hotel booking with its room, or without one if it has ended. */
export async function readStay(db: Db, id: string) {
  const [inRooms, booking] = await Promise.all([
    readStays(db)
      .where(eq(bookings.id, id))
      .orderBy(asc(sql`min(${bookingNights.night})`)),
    readBooking(db, id),
  ]);
  if (!booking) return null;
  const [type] = await db.select().from(roomTypes).where(eq(roomTypes.id, booking.roomTypeId));
  if (type?.propertyId !== HOTEL || booking.status === "walk-in") return null;
  return {
    booking,
    type,
    room: inRooms.at(-1)?.room ?? null,
    /** Their names, in the order the guest sleeps in them. */
    rooms: inRooms.map((r) => r.room.name),
  };
}

/** True once the booking has the dates and room type of the move. */
function hasMoved(id: string, to: { room: Pick<Room, "roomTypeId" | "unit">; stay: Block }) {
  return sql`${inUse(to.room)} and exists (select 1 from ${bookings} where ${bookings.id} = ${id}
    and ${bookings.status} in ('confirmed', 'closed', 'on-hold')
    and ${bookings.roomTypeId} = ${to.room.roomTypeId}
    and ${bookings.startsOn} = ${to.stay.start} and ${bookings.endsOn} = ${to.stay.end})`;
}

// ---------------------------------------------------------------- lists

/** Ways to look at the list of bookings. */
export const SHOWS = ["all", "coming", "in", "out", "held", "on-hold", "cancelled"] as const;
export type Show = (typeof SHOWS)[number];
export const PER_PAGE = 50;

/** Empty once a booking has ended without a stay. */
const roomNames = sql<string>`coalesce((select group_concat(distinct r.name) from rooms as r
  inner join booking_nights as n on n.room_type_id = r.room_type_id and n.unit = r.unit
  where n.booking_id = ${bookings.id}), '')`;

/** Bookings with these letters in the name, email, phone number or reference. */
function matches(search: string) {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return undefined;
  return or(
    ...[bookings.name, bookings.email, bookings.phone, bookings.reference].map(
      (column) => sql`instr(lower(${column}), ${wanted}) > 0`,
    ),
  );
}

/** What the calendar can show for a search: stays from today on first, then the nearest past ones. */
export const findOnCalendar = (db: Db, search: string, today: Day, limit = 8) =>
  db
    .select({ booking: bookings, room: roomNames })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .where(and(inArray(bookings.status, ["confirmed", "held", "on-hold"]), matches(search)))
    .orderBy(
      sql`${bookings.endsOn} < ${today}`,
      sql`abs(julianday(${bookings.startsOn}) - julianday(${today}))`,
      asc(bookings.id),
    )
    .limit(limit);

/** Hotel bookings, the latest first, or the next to arrive first. One more than fits on a page. */
export function findBookings(
  db: Db,
  {
    search = "",
    show = "all",
    page = 1,
    limit = PER_PAGE + 1,
  }: { search?: string; show?: Show; page?: number; limit?: number },
) {
  const confirmed = eq(bookings.status, "confirmed");
  const shown = {
    all: notInArray(bookings.status, ["closed", "walk-in"]),
    coming: and(confirmed, isNull(bookings.arrivedAt)),
    in: and(confirmed, isNotNull(bookings.arrivedAt), isNull(bookings.leftAt)),
    out: and(confirmed, isNotNull(bookings.leftAt)),
    held: eq(bookings.status, "held"),
    "on-hold": eq(bookings.status, "on-hold"),
    cancelled: eq(bookings.status, "cancelled"),
  }[show];
  return db
    .select({
      booking: bookings,
      type: roomTypes.name,
      room: roomNames,
    })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .where(
      and(
        shown,
        matches(search),
      ),
    )
    .orderBy(show === "coming" ? asc(bookings.startsOn) : desc(bookings.createdAt), asc(bookings.id))
    .limit(limit)
    .offset((page - 1) * PER_PAGE);
}

/** How many hotel rooms are sold, and how many closed, on each night from `start` up to `end`. */
export const countNightsSold = (db: Db, { start, end }: Block) =>
  db
    .select({
      night: bookingNights.night,
      sold: sql<number>`sum(${bookings.status} = 'confirmed')`,
      closed: sql<number>`sum(${bookings.status} = 'closed')`,
    })
    .from(bookingNights)
    .innerJoin(bookings, eq(bookings.id, bookingNights.bookingId))
    .where(
      and(
        isHotel(bookings.roomTypeId),
        gte(bookingNights.night, start),
        lt(bookingNights.night, end),
      ),
    )
    .groupBy(bookingNights.night);
