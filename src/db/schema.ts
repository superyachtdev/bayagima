import type { Choices, Wanted } from "../lib/dish";
import { sql } from "drizzle-orm";
import {
  blob,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import type { AdMonth } from "@/lib/ads";
import type { ChosenExtra, PriceLine } from "@/lib/rates";

const time = () => integer({ mode: "timestamp_ms" });

/** An outside calendar we copy from, and how the last copy went. */
export const calendarFeeds = sqliteTable("calendar_feeds", {
  id: text().primaryKey(),
  lastAttemptAt: time(),
  lastSuccessAt: time(),
  lastError: text(),
});

/**
 * Nights that cannot be booked, as dates like 2027-01-31. `endsOn` is the morning
 * the guests leave, so that night is free again. Only dates are kept, never guest details.
 */
export const calendarBlocks = sqliteTable(
  "calendar_blocks",
  {
    id: integer().primaryKey(),
    feedId: text()
      .notNull()
      .references(() => calendarFeeds.id, { onDelete: "cascade" }),
    startsOn: text().notNull(),
    endsOn: text().notNull(),
    /** A guest's reservation on Airbnb, not just nights closed there. */
    reserved: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("calendar_blocks_feed_end").on(t.feedId, t.endsOn),
    check("calendar_blocks_dates", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

/** A place with its own rooms: the villa now, the hotel later. */
export const properties = sqliteTable("properties", {
  id: text().primaryKey(),
  name: text().notNull(),
  /** The first night guests can stay. Empty when it is open already, as the villa is. */
  opensOn: text(),
  /** The first and the last off-peak night of every year, as "05-01". The rest of the year is peak. */
  offPeakFrom: text().notNull().default("05-01"),
  offPeakUntil: text().notNull().default("11-16"),
  /**
   * The staff service fee that is added to the price of the nights, as a percentage. The hotel uses
   * the service charge from its settings instead, because its invoices show the same one. The
   * villa's prices include the staff's share, so this goes to 0 there under Rates and stays there.
   */
  servicePercent: integer().notNull().default(0),
});

/**
 * What a guest can book, with its usual rate. The villa is one room type with one unit.
 * Money is in cents, so 103900 is $1,039.
 */
export const roomTypes = sqliteTable("room_types", {
  id: text().primaryKey(),
  propertyId: text()
    .notNull()
    .references(() => properties.id),
  name: text().notNull(),
  /** Shown to guests, such as "One king bed". */
  beds: text().notNull().default(""),
  about: text().notNull().default(""),
  maxGuests: integer().notNull(),
  currency: text().notNull().default("usd"),
  offPeakCents: integer().notNull(),
  peakCents: integer().notNull(),
  cleaningCents: integer().notNull().default(0),
  minNights: integer().notNull().default(1),
  /** A percentage off every night of a stay this long or longer. No offer while either is 0. */
  longStayNights: integer().notNull().default(0),
  longStayPercent: integer().notNull().default(0),
  /** A percentage off when a guest books this many days before arrival or fewer. Villa only. */
  lastMinuteDays: integer().notNull().default(4),
  lastMinutePercent: integer().notNull().default(0),
  /** How many days ahead a guest must book. */
  noticeDays: integer().notNull().default(1),
  /** The cancellation terms a guest agrees to. */
  terms: text().notNull().default(""),
  /**
   * Guests can cancel online until this many days before check-in, and get back what they paid
   * less Stripe's fee. Empty while the terms say something else.
   */
  cancelDays: integer(),
  /** Guests that the price of a night covers. 0 means as many as the room sleeps. Hotel only. */
  includedGuests: integer().notNull().default(0),
  /** What each guest above that adds to every night. */
  extraAdultCents: integer().notNull().default(0),
  extraChildCents: integer().notNull().default(0),
  /** Whether guests can book and pay on this site. */
  bookable: integer({ mode: "boolean" }).notNull().default(false),
});

/**
 * Other ways to book the same hotel room, such as with breakfast or for less without a refund. They
 * count for every hotel room type, next to the usual price. One that is switched off stays here,
 * because bookings refer to it.
 */
export const ratePlans = sqliteTable("rate_plans", {
  id: integer().primaryKey(),
  name: text().notNull(),
  /** One line for the guest about what is different. */
  about: text().notNull().default(""),
  /** A percentage off the usual price of each night. */
  percentOff: integer().notNull().default(0),
  /** Added for each guest and night, such as breakfast. */
  guestCents: integer().notNull().default(0),
  /** Its own cancellation terms. Empty for the usual ones, and then `cancelDays` does not count. */
  terms: text().notNull().default(""),
  cancelDays: integer(),
  /** The whole price is paid when booking, even if the hotel takes deposits. */
  payInFull: integer({ mode: "boolean" }).notNull().default(false),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/** The rooms of each type. `unit` counts from 1 and never changes, because sold nights refer to it. */
export const rooms = sqliteTable(
  "rooms",
  {
    id: integer().primaryKey(),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes.id),
    unit: integer().notNull(),
    name: text().notNull(),
    /** False once we stop using the room. */
    active: integer({ mode: "boolean" }).notNull().default(true),
    /** `checked` means that someone looked at the room after it was cleaned. */
    cleaning: text({ enum: ["dirty", "clean", "checked"] }).notNull().default("checked"),
    /** The day it was last cleaned. A room with a guest in it needs cleaning again the next day. */
    cleanedOn: text(),
    /** Who should clean it. */
    cleanerId: integer().references(() => staff.id, { onDelete: "set null" }),
  },
  (t) => [unique("rooms_type_unit").on(t.roomTypeId, t.unit)],
);

/** One profile for each person, across all their stays. Emails are stored in lower case. */
export const guests = sqliteTable("guests", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().unique(),
  phone: text().notNull().default(""),
  country: text().notNull().default(""),
  allergies: text().notNull().default(""),
  preferences: text().notNull().default(""),
  notes: text().notNull().default(""),
  createdAt: time()
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  /** Like "03-12", because guests seldom tell us the year. */
  birthday: text().notNull().default(""),
  anniversary: text().notNull().default(""),
  /** Short words that staff sort guests by, such as "Surfer". In the order of the alphabet. */
  tags: text({ mode: "json" }).$type<string[]>().notNull().default([]),
});

/** Other emails of the same person, left over from profiles that were merged into one. */
export const guestEmails = sqliteTable("guest_emails", {
  email: text().primaryKey(),
  guestId: text()
    .notNull()
    .references(() => guests.id, { onDelete: "cascade" }),
});

/**
 * Nights that staff marked by hand, as peak, as off-peak or with a price of their own. All others
 * follow the season in `properties`. The periods of a room type never overlap. Like a stay, `endsOn` is the morning after the last night.
 */
export const ratePeriods = sqliteTable(
  "rate_periods",
  {
    id: integer().primaryKey(),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes.id, { onDelete: "cascade" }),
    startsOn: text().notNull(),
    endsOn: text().notNull(),
    rate: text({ enum: ["peak", "off-peak", "own"] }).notNull(),
    /** Only for a price of its own. */
    nightlyCents: integer(),
    minNights: integer().notNull().default(1),
  },
  (t) => [
    check("rate_periods_dates", sql`${t.endsOn} > ${t.startsOn}`),
    check("rate_periods_price", sql`(${t.rate} = 'own') = (${t.nightlyCents} is not null)`),
  ],
);

/** Travel agents who send guests, and companies whose people stay here. */
export const partners = sqliteTable("partners", {
  id: integer().primaryKey(),
  /** A "site" is a booking site such as Booking.com, see `src/lib/channels.ts`. */
  kind: text({ enum: ["agent", "company", "site"] }).notNull(),
  name: text().notNull(),
  contact: text().notNull().default(""),
  email: text().notNull().default(""),
  phone: text().notNull().default(""),
  /** For the bills of a company. */
  address: text().notNull().default(""),
  taxNumber: text().notNull().default(""),
  /** What an agent gets of the room price. */
  commissionPercent: integer().notNull().default(0),
  /** A percentage off the usual price of a room, for everyone they send. */
  percentOff: integer().notNull().default(0),
  notes: text().notNull().default(""),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/**
 * A wedding or another group that keeps several rooms. A room whose booking has the organiser's
 * name still waits for its guest.
 */
export const roomGroups = sqliteTable("room_groups", {
  id: text().primaryKey(),
  name: text().notNull(),
  /** Who we talk to. */
  organiser: text().notNull(),
  email: text().notNull().default(""),
  phone: text().notNull().default(""),
  /** Taken off the usual price of its rooms, in percent. */
  percentOff: integer().notNull().default(0),
  /** From this day on, rooms without a guest's name should go back on sale. */
  releaseOn: text(),
  notes: text().notNull().default(""),
  createdAt: time().notNull(),
});

/**
 * `held` waits for the payment. `confirmed` is paid, or was taken by staff, who may collect the
 * money later. `closed` is not a guest: we keep the room empty, and `note` says why. It is here so
 * that it uses the same lock on nights. The others no longer hold any nights:
 * `walk-in` is a bill for people at a table who don't stay here, or for what the villa's guests order: it has no room and no nights.
 * `expired` was never paid, `clashed` lost its dates to Airbnb and was not charged, and
 * `cancelled` was called off by the guest or by us. The price and the terms stay as the guest agreed to them.
 */
export const bookings = sqliteTable(
  "bookings",
  {
    id: text().primaryKey(),
    reference: text().notNull().unique(),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes.id),
    /** Empty until the booking is confirmed, so people who never paid get no profile. */
    guestId: text().references(() => guests.id, { onDelete: "set null" }),
    source: text({ enum: ["website", "staff"] }).notNull().default("website"),
    /**
     * `held` waits for a payment, and Stripe says how it ends. `on-hold` is a room that staff keep for
     * someone without one until `heldUntil`, and `released` is what becomes of it if nobody books.
     */
    status: text({
      enum: ["held", "confirmed", "closed", "expired", "clashed", "cancelled", "walk-in", "on-hold", "released"],
    }).notNull(),
    startsOn: text().notNull(),
    endsOn: text().notNull(),
    /**
     * The guest leaves on the day they arrive. The booking still holds and pays for that one
     * night, so `endsOn` is the next morning. Use `leavesOn` for the day they go.
     */
    sameDay: integer({ mode: "boolean" }).notNull().default(false),
    adults: integer().notNull(),
    children: integer().notNull(),
    name: text().notNull(),
    email: text().notNull(),
    phone: text().notNull(),
    note: text().notNull(),
    currency: text().notNull(),
    /** The price of the room for the whole stay. */
    totalCents: integer().notNull(),
    /** Extras, which are the sum of `charges`. */
    extrasCents: integer().notNull().default(0),
    /** For the hotel, this is the sum of `payments` until the booking is cancelled. */
    paidCents: integer().notNull().default(0),
    refundedCents: integer().notNull().default(0),
    terms: text().notNull(),
    /** From the room type when they booked. Empty for bookings under other terms. */
    cancelDays: integer(),
    /** How the total was made up when a guest booked it here. Empty for bookings that staff add. */
    priceLines: text({ mode: "json" }).$type<PriceLine[]>().notNull().default([]),
    stripeSession: text(),
    stripePayment: text(),
    heldUntil: time().notNull(),
    /** When the guest checked in and out. Only for the hotel. */
    arrivedAt: time(),
    leftAt: time(),
    createdAt: time().notNull(),
    /** What the guest told us about when they arrive, such as "about 15:00". */
    arrivalTime: text().notNull().default(""),
    /** The offer that lowered the price. */
    offerCode: text().notNull().default(""),
    /** They ticked that they want news and offers. */
    wantsNews: integer({ mode: "boolean" }).notNull().default(false),
    /**
     * Rooms that were booked together share this. It is the id of the first of them, which also
     * holds the payment page. Empty for a room on its own.
     */
    groupId: text(),
    /** The rate plan and its name then. Empty for the usual price. */
    planId: integer().references(() => ratePlans.id),
    planName: text().notNull().default(""),
    /** Extras the guest chose while booking. They go on the bill once the booking is paid. */
    chosenExtras: text({ mode: "json" }).$type<ChosenExtra[]>().notNull().default([]),
    /** The deposit, when the guest pays less than everything to book. */
    depositCents: integer(),
    /** The day the rest is due. Empty when it is paid at the hotel, or was all paid at once. */
    balanceOn: text(),
    /** They came to the website through a Google ad. False too for bookings from before this was noted. */
    fromAd: integer({ mode: "boolean" }).notNull().default(false),
    /** How a booking that staff added reached us, from `src/lib/sources.ts`. Empty if nobody said. */
    cameFrom: text().notNull().default(""),
    /** The travel agent who sent the guest, or the company they come for. */
    partnerId: integer().references(() => partners.id),
    /** What the agent gets of the room price, as agreed when the booking was made. */
    commissionPercent: integer().notNull().default(0),
    /** The day we paid the agent. */
    commissionPaidOn: text(),
    /**
     * The wedding or other group it is part of. The rooms that the organiser pays for also share a
     * `groupId`, and a guest who pays for their own room has none.
     */
    roomGroupId: text().references(() => roomGroups.id),
    /** Set on a cancelled booking when the guest simply did not come. */
    noShowAt: time(),
    /** Opens the door of the room. The guest sees it on their page from the day they arrive. */
    doorCode: text().notNull().default(""),
    /** The number that a booking site gave it. Empty for all others. */
    siteRef: text().notNull().default(""),
  },
  (t) => [
    index("bookings_status_end").on(t.status, t.endsOn),
    index("bookings_group").on(t.groupId),
    index("bookings_partner").on(t.partnerId),
    index("bookings_room_group").on(t.roomGroupId),
    check("bookings_dates", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

/**
 * Emails about a booking. `guest` and `us` tell that it was just paid, and are saved together with
 * the payment. `cancelled` and `cancelled-us` tell that the guest called it off online. `before`
 * and `after` go to hotel guests around their stay, and `balance` is about the rest after a deposit. `unpaid` and
 * `unpaid-us` say that the second half of a villa stay could not be charged, and
 * `ended` and `ended-us` that the booking was cancelled because of it. An email that could not
 * be sent waits here and is tried again.
 */
export const bookingEmails = sqliteTable(
  "booking_emails",
  {
    bookingId: text()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    kind: text({
      enum: ["guest", "us", "before", "after", "cancelled", "cancelled-us", "balance", "unpaid", "unpaid-us", "ended", "ended-us"],
    }).notNull(),
    createdAt: time().notNull(),
    triedAt: time(),
    sentAt: time(),
    /** Why the last try failed. */
    error: text(),
  },
  (t) => [
    primaryKey({ columns: [t.bookingId, t.kind] }),
    index("booking_emails_waiting").on(t.sentAt, t.createdAt),
  ],
);

/** What an email to a guest said, word for word, so staff can read it back. Kept from the day this was added. */
export const sentEmails = sqliteTable(
  "sent_emails",
  {
    id: integer().primaryKey(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    /** One of the kinds in `bookingEmails`, or "invoice". */
    kind: text().notNull(),
    at: time().notNull(),
    /** Which of us sent it. Empty when the system did. */
    who: text().notNull().default(""),
    address: text().notNull(),
    subject: text().notNull(),
    text: text().notNull(),
  },
  (t) => [index("sent_emails_booking").on(t.bookingId)],
);

/** One row for each room and night that is not free. The key makes a double booking impossible. */
export const bookingNights = sqliteTable(
  "booking_nights",
  {
    roomTypeId: text().notNull(),
    unit: integer().notNull(),
    night: text().notNull(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.roomTypeId, t.unit, t.night] }),
    index("booking_nights_booking").on(t.bookingId),
  ],
);

/**
 * What each group of staff can do, as names from `src/lib/permissions.ts`. Four come ready-made in
 * migration 0011, and the owner can change them and add more.
 */
export const staffGroups = sqliteTable("staff_groups", {
  id: integer().primaryKey(),
  name: text().notNull().unique(),
  can: text({ mode: "json" }).$type<string[]>().notNull(),
  /** Shows the big, step-by-step screens under /staff/simple. */
  simple: integer({ mode: "boolean" }).notNull().default(false),
  /** The largest discount code they can make, in percent. Null means no limit of their own. */
  codeLimit: integer(),
  /** Addresses of pages kept under More in their menu, or under Other jobs in simple mode. Null means as we suggest. */
  tucked: text({ mode: "json" }).$type<string[]>(),
  /** They also type a code from an authenticator app when they sign in, see `src/lib/two-step.ts`. */
  twoStep: integer({ mode: "boolean" }).notNull().default(false),
});

/**
 * People who can sign in to the backend. The first one, `owner`, can do everything and is in no
 * group. It has no hash here: its password is the OWNER_PASSWORD secret.
 */
export const staff = sqliteTable("staff", {
  id: integer().primaryKey(),
  name: text().notNull(),
  username: text().notNull().unique(),
  groupId: integer().references(() => staffGroups.id, { onDelete: "set null" }),
  passwordHash: text(),
  active: integer({ mode: "boolean" }).notNull().default(true),
  /**
   * A copy of a login of the first property, made when that person opened this one. They sign in
   * there, and only come in here for as long as they may open other properties.
   */
  visits: integer({ mode: "boolean" }).notNull().default(false),
});

/**
 * The properties after the first one, only in the first one's database. Each has a database of its
 * own, see `src/lib/place.ts`.
 */
export const places = sqliteTable("places", {
  /** Which database: "2" is `DB_2` in wrangler.jsonc. */
  slot: text().primaryKey(),
  name: text().notNull(),
  town: text().notNull(),
  country: text().notNull(),
  timeZone: text().notNull(),
  currency: text().notNull(),
  /** False while its database is being emptied. */
  ready: integer({ mode: "boolean" }).notNull().default(false),
  createdAt: time().notNull(),
});

/**
 * The people who work here, as they appear when clocking in. They share the logins above. Someone
 * who left stays here, switched off, because their shifts do.
 */
export const team = sqliteTable("team", {
  id: integer().primaryKey(),
  name: text().notNull(),
  position: text().notNull(),
  /** They use an iPad, so they are in the list there. For others the roster counts as their hours. */
  clocksIn: integer({ mode: "boolean" }).notNull().default(true),
  /** The one they chose for simple mode, see `src/lib/language.ts`. */
  language: text({ enum: ["en", "si", "ta"] }),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/** From clocking in until clocking out. `endedAt` stays empty when someone forgot to clock out. */
export const shifts = sqliteTable(
  "shifts",
  {
    id: integer().primaryKey(),
    personId: integer()
      .notNull()
      .references(() => team.id),
    startedAt: time().notNull(),
    endedAt: time(),
  },
  (t) => [index("shifts_person").on(t.personId, t.startedAt)],
);

/** The plan: who works when, as times in Sri Lanka. One row for each person and day. */
export const roster = sqliteTable(
  "roster",
  {
    personId: integer()
      .notNull()
      .references(() => team.id),
    day: text().notNull(),
    /** Like "07:00". When `until` is not later than `from`, the shift ends the next morning. */
    from: text().notNull(),
    until: text().notNull(),
    /** They can't come. The row stays, so that everyone sees who was meant to work. */
    sick: integer({ mode: "boolean" }).notNull().default(false),
    /** The sick person whose shift this was. */
    coversId: integer().references(() => team.id),
  },
  (t) => [primaryKey({ columns: [t.day, t.personId] })],
);

/**
 * What someone earns in a month, in rupee cents, from a day on until the next row. A new salary is
 * a new row, so earlier months stay as they were. 0 means that they stopped working here.
 */
export const salaries = sqliteTable(
  "salaries",
  {
    personId: integer()
      .notNull()
      .references(() => team.id),
    fromDay: text().notNull(),
    lkr: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.fromDay] })],
);

/** Browsers that are signed in. Only a hash of what the browser holds is kept. */
export const staffSessions = sqliteTable("staff_sessions", {
  id: text().primaryKey(),
  staffId: integer()
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  expiresAt: time().notNull(),
  /** Who is using it now. Only for groups in simple mode. */
  shiftId: integer().references(() => shifts.id, { onDelete: "set null" }),
  /** When they typed a code from their app. Until then it opens nothing for those who need one. */
  twoStepAt: time(),
  /** The secret of an app that is being set up in this browser, locked. */
  setup: text(),
});

/** The authenticator app of each login that has one. */
export const staffTwoStep = sqliteTable("staff_two_step", {
  staffId: integer()
    .primaryKey()
    .references(() => staff.id, { onDelete: "cascade" }),
  /** What the app makes its codes from, locked with a key that is not in the database. */
  locked: text().notNull(),
  /** The half minute of the last code they used, so that each works once. */
  lastStep: integer().notNull(),
  /** Hashes of the backup codes that are left. */
  backup: text({ mode: "json" }).$type<string[]>().notNull(),
  /** Codes typed since the last right one. */
  tries: integer().notNull().default(0),
  triedAt: time().notNull(),
});

/** What staff did in the backend, and when. Rows are only ever added. */
export const staffLog = sqliteTable("staff_log", {
  id: integer().primaryKey(),
  at: time().notNull(),
  who: text().notNull(),
  what: text().notNull(),
});

/** People who asked to hear when the hotel opens. Emails are stored in lower case. */
export const hotelSignups = sqliteTable("hotel_signups", {
  id: integer().primaryKey(),
  email: text().notNull().unique(),
  createdAt: time()
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

// ---------------------------------------------------------------- the hotel's front desk

/** What the hotel charges tax on and how its invoices look, as one row of settings. */
export const hotelSettings = sqliteTable("hotel_settings", {
  id: text().primaryKey(),
  value: text({ mode: "json" }).notNull(),
});

/** Who stays in a room, as written down at check-in. */
export const stayGuests = sqliteTable(
  "stay_guests",
  {
    id: integer().primaryKey(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    name: text().notNull(),
    nationality: text().notNull(),
    /** Emptied when the time to keep it is over. */
    passport: text().notNull(),
    bornOn: text().notNull(),
    address: text().notNull(),
  },
  (t) => [index("stay_guests_booking").on(t.bookingId)],
);

/** Things that staff often add to a bill, with their usual price. */
export const extras = sqliteTable("extras", {
  id: integer().primaryKey(),
  name: text().notNull(),
  kind: text({ enum: ["food", "drinks", "tours", "transport", "laundry", "other"] }).notNull(),
  cents: integer().notNull(),
  active: integer({ mode: "boolean" }).notNull().default(true),
  /** Guests can add it themselves while they book. */
  online: integer({ mode: "boolean" }).notNull().default(false),
  /** What the price is for when they do. */
  per: text({ enum: ["stay", "night", "guest", "guest-night"] }).notNull().default("stay"),
});

/**
 * Lines on a guest's bill, apart from the room. Rows are never changed: a mistake is taken off
 * with a second line that points at the first. `share` moves an amount between the bills of one
 * booking, in two lines that add up to nothing. `day` is the business day, see `day_closes`.
 */
export const charges = sqliteTable(
  "charges",
  {
    id: integer().primaryKey(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    bill: integer().notNull(),
    day: text().notNull(),
    at: time().notNull(),
    who: text().notNull(),
    kind: text({
      enum: ["food", "drinks", "tours", "transport", "laundry", "other", "discount", "share"],
    }).notNull(),
    what: text().notNull(),
    cents: integer().notNull(),
    takesOffId: integer().unique(),
    /** For food and drinks that were ordered: "order:line", see `order_items`. */
    orderLine: text().unique(),
    /** Its price in rupees, in cents, when it came from the menu. The rest is worked out. */
    lkr: integer(),
    /** For a `share` of something that was ordered, such as one of two beers: the line it is part of. */
    partOfId: integer(),
    /** The same on both lines of a `share` made in `src/lib/split.ts`, so that it can be undone. */
    splitId: text(),
  },
  (t) => [index("charges_booking").on(t.bookingId), index("charges_day").on(t.day)],
);

/** Money for hotel bookings. Less than nothing when we gave it back. Rows are never changed. */
export const payments = sqliteTable(
  "payments",
  {
    id: integer().primaryKey(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    bill: integer().notNull(),
    day: text().notNull(),
    at: time().notNull(),
    who: text().notNull(),
    /** "booking site" is money that the guest paid there, and the site passes on to us. */
    method: text({
      enum: ["stripe", "cash", "card machine", "bank transfer", "booking site"],
    }).notNull(),
    cents: integer().notNull(),
    /** Stripe's id of the payment, to compare the two. */
    stripePayment: text(),
    /** The same in rupees, in cents, and the rate of that moment. Empty for payments on the website. */
    lkr: integer(),
    rate: real(),
  },
  (t) => [index("payments_booking").on(t.bookingId), index("payments_day").on(t.day)],
);

/**
 * A payment for a booking that stands, such as the rest after a deposit. The guest makes it on the
 * website, or we charge the second half of a villa stay to the same card (`automatic`).
 * `shares` says how much of it is for which room, because rooms can be booked together.
 */
export const laterPayments = sqliteTable(
  "later_payments",
  {
    id: text().primaryKey(),
    /** The booking whose page the guest pays on. */
    bookingId: text()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    status: text({ enum: ["open", "paid", "ended"] }).notNull(),
    cents: integer().notNull(),
    shares: text({ mode: "json" }).$type<{ bookingId: string; cents: number }[]>().notNull(),
    stripeSession: text(),
    until: time().notNull(),
    createdAt: time().notNull(),
    automatic: integer({ mode: "boolean" }).notNull().default(false),
    /** Stripe's id of it, once it is paid. */
    stripePayment: text(),
    /** Stripe's word for why the card was refused, such as "insufficient_funds". */
    problem: text(),
  },
  (t) => [index("later_payments_booking").on(t.bookingId), index("later_payments_status").on(t.status)],
);

/** The iPad that shows outside guests their bill. There is one, so this table has one row. */
export const customerScreen = sqliteTable("customer_screen", {
  id: integer().primaryKey(),
  /** A hash of what that iPad keeps, so that no other device can see bills. */
  key: text().notNull(),
  at: time().notNull(),
  who: text().notNull(),
  /** The table on it now, and which of its bills. */
  bookingId: text().references(() => bookings.id),
  bill: integer().notNull().default(1),
  shownAt: time(),
});

/** Who has agreed to a bill of a table. Only then can staff take the money. */
export const billAccepts = sqliteTable(
  "bill_accepts",
  {
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    bill: integer().notNull().default(1),
    /** A number that stands for the lines they agreed to. With other lines, both are asked again. */
    lastLine: integer().notNull(),
    guestAt: time(),
    staffAt: time(),
    staffWho: text(),
    /** Set when staff went on without the iPad. */
    skippedAt: time(),
    skippedWho: text(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.bill] })],
);

/** Who a bill is for, when it is not simply the guest. */
export const billNames = sqliteTable(
  "bill_names",
  {
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    bill: integer().notNull(),
    name: text().notNull(),
    address: text().notNull(),
    taxNumber: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.bill] })],
);

/**
 * Invoices and the credit notes that call them off, numbered together without gaps. `content` is
 * everything on the paper, so an old invoice never changes. A bill with an invoice is locked.
 */
export const invoices = sqliteTable(
  "invoices",
  {
    number: integer().primaryKey(),
    /** The number as printed. */
    serial: text().notNull().unique(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    bill: integer().notNull(),
    day: text().notNull(),
    at: time().notNull(),
    who: text().notNull(),
    /** Only for a credit note: the invoice it calls off. */
    creditsNumber: integer().unique(),
    content: text({ mode: "json" }).notNull(),
  },
  (t) => [index("invoices_booking").on(t.bookingId)],
);

/** Faults that staff report. */
export const repairs = sqliteTable(
  "repairs",
  {
    id: integer().primaryKey(),
    /** Empty for a place that is not a room, such as the pool. */
    roomId: integer().references(() => rooms.id),
    what: text().notNull(),
    urgent: integer({ mode: "boolean" }).notNull(),
    at: time().notNull(),
    who: text().notNull(),
    fixedAt: time(),
    fixedBy: text(),
  },
  (t) => [index("repairs_fixed").on(t.fixedAt)],
);

/** Apart from the faults, so that a list of them does not read every photo. */
export const repairPhotos = sqliteTable("repair_photos", {
  repairId: integer()
    .primaryKey()
    .references(() => repairs.id, { onDelete: "cascade" }),
  jpeg: blob({ mode: "buffer" }).notNull(),
});

/**
 * Things to do that are not repairs: what guests ask for on their page, and jobs that staff write
 * down or that come back by themselves.
 */
export const jobs = sqliteTable(
  "jobs",
  {
    id: integer().primaryKey(),
    what: text().notNull(),
    roomId: integer().references(() => rooms.id),
    /** The guest who asked. */
    bookingId: text().references(() => bookings.id, { onDelete: "cascade" }),
    /** Not before this day. */
    day: text().notNull(),
    at: time().notNull(),
    who: text().notNull(),
    doneAt: time(),
    doneBy: text(),
    repeatId: integer().references(() => repeatingJobs.id, { onDelete: "set null" }),
  },
  (t) => [
    index("jobs_done").on(t.doneAt, t.day),
    index("jobs_booking").on(t.bookingId),
    // Two timers at once make one job.
    unique("jobs_repeat").on(t.repeatId, t.day),
  ],
);

/** Jobs that come back, such as cleaning the pool filter. The timer puts them on the list. */
export const repeatingJobs = sqliteTable("repeating_jobs", {
  id: integer().primaryKey(),
  what: text().notNull(),
  roomId: integer().references(() => rooms.id),
  /** Every so many days. */
  every: integer().notNull(),
  /** The next day it is due. */
  next: text().notNull(),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/** A room that was cleaned with the checklist, and what was ticked. Rows are only added. */
export const cleanings = sqliteTable(
  "cleanings",
  {
    id: integer().primaryKey(),
    roomId: integer()
      .notNull()
      .references(() => rooms.id),
    at: time().notNull(),
    who: text().notNull(),
    ticked: text({ mode: "json" }).$type<string[]>().notNull(),
  },
  (t) => [index("cleanings_room").on(t.roomId, t.at)],
);

/** What guests left behind. */
export const foundItems = sqliteTable("found_items", {
  id: integer().primaryKey(),
  what: text().notNull(),
  /** Where it was, such as "Pool" or "Room 4". */
  place: text().notNull(),
  day: text().notNull(),
  who: text().notNull(),
  /** Where we keep it, or who it may belong to. */
  note: text().notNull().default(""),
  status: text({ enum: ["kept", "returned", "gone"] }).notNull().default("kept"),
  doneDay: text(),
  doneBy: text(),
});

/** Photos that belong to something else, apart from it so that lists stay quick. */
export const photos = sqliteTable(
  "photos",
  {
    id: integer().primaryKey(),
    /** A paper of a booking, a cleaned room or something found. `ref` is the id of that. */
    kind: text({ enum: ["booking", "cleaning", "found"] }).notNull(),
    ref: text().notNull(),
    name: text().notNull().default(""),
    at: time().notNull(),
    who: text().notNull(),
    jpeg: blob({ mode: "buffer" }).notNull(),
  },
  (t) => [index("photos_ref").on(t.kind, t.ref)],
);

/**
 * Days whose books are closed, usually one at a time. What is added to a bill afterwards counts
 * for the day after. `report` is how the days ended.
 */
export const dayCloses = sqliteTable("day_closes", {
  /** The last day. */
  day: text().primaryKey(),
  startsOn: text().notNull(),
  at: time().notNull(),
  who: text().notNull(),
  note: text().notNull(),
  report: text({ mode: "json" }).notNull(),
});

/**
 * How much of a booking's room price each close counted as income. The next close counts what is
 * still missing, so the parts add up to the price even when it changes during the stay.
 */
export const roomIncome = sqliteTable(
  "room_income",
  {
    day: text()
      .notNull()
      .references(() => dayCloses.day),
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    cents: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.bookingId] }), index("room_income_booking").on(t.bookingId)],
);

// ---------------------------------------------------------------- food and drinks

/** What guests can order. Prices are in rupees, and include all taxes. */
export const menuItems = sqliteTable("menu_items", {
  id: integer().primaryKey(),
  /** Whose menu it is on. The hotel and the villa each have their own. */
  propertyId: text({ enum: ["hotel", "villa"] })
    .notNull()
    .default("hotel"),
  name: text().notNull(),
  about: text().notNull().default(""),
  /** Food goes to the kitchen, and drinks go to the bar. */
  kind: text({ enum: ["food", "drinks"] }).notNull(),
  /** The button it is under when staff take an order, such as "Cocktails". */
  category: text().notNull().default(""),
  /** The address of the photo that staff uploaded or had made, or empty. */
  photo: text().notNull().default(""),
  /** What a photo made with AI shows. If it is empty, that is the name and the description. */
  photoIdea: text().notNull().default(""),
  /** In cents of a rupee, so 150000 is LKR 1,500. */
  lkr: integer().notNull(),
  soldOut: integer({ mode: "boolean" }).notNull().default(false),
  active: integer({ mode: "boolean" }).notNull().default(true),
  /** Its recipe is an estimate that nobody in the kitchen has checked. Saving the recipe ends that. */
  recipeGuess: integer({ mode: "boolean" }).notNull().default(false),
  /** What guests choose about it, such as the size, see `src/lib/dish.ts`. */
  choices: text({ mode: "json" }).$type<Choices>().notNull().default({ one: [], extra: [] }),
});

/** Photos that staff uploaded, apart from the menu so that reading it stays quick. */
export const menuPhotos = sqliteTable("menu_photos", {
  menuItemId: integer()
    .primaryKey()
    .references(() => menuItems.id, { onDelete: "cascade" }),
  jpeg: blob({ mode: "buffer" }).notNull(),
});

/** An order for a guest in the house or a table. Its lines go on the bill at once. */
export const orders = sqliteTable(
  "orders",
  {
    /** Made up by the form, so sending it twice makes one order. */
    id: text().primaryKey(),
    bookingId: text()
      .notNull()
      .references(() => bookings.id),
    room: text().notNull(),
    /** Where to bring it, such as "Pool, bed 4". */
    place: text().notNull(),
    note: text().notNull(),
    at: time().notNull(),
    who: text().notNull(),
  },
  (t) => [index("orders_booking").on(t.bookingId), index("orders_at").on(t.at)],
);

/** Name and price as they were, because the menu changes. */
export const orderItems = sqliteTable(
  "order_items",
  {
    orderId: text()
      .notNull()
      .references(() => orders.id),
    line: integer().notNull(),
    name: text().notNull(),
    kind: text({ enum: ["food", "drinks"] }).notNull(),
    cents: integer().notNull(),
    count: integer().notNull(),
    status: text({ enum: ["new", "ready", "served", "cancelled"] })
      .notNull()
      .default("new"),
    /** The price of one in rupees. 0 for orders from before the menu was in rupees. */
    lkr: integer().notNull().default(0),
    /** For whoever makes it, such as "No onion". */
    note: text().notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.line] }), index("order_items_status").on(t.status)],
);

/**
 * What happened to a line of an order after it was sent, and when. Rows are only added. Orders from
 * before this table have none, so their times are unknown.
 */
export const orderSteps = sqliteTable(
  "order_steps",
  {
    id: integer().primaryKey(),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    line: integer().notNull(),
    /** What it became. "new" is for a line that was not ready after all. */
    status: text({ enum: ["new", "ready", "served", "cancelled"] }).notNull(),
    at: time().notNull(),
    who: text().notNull(),
  },
  (t) => [index("order_steps_order").on(t.orderId)],
);

// ---------------------------------------------------------------- stock

/**
 * What the kitchen and the bar keep on the shelf. The hotel and the villa each have their own, and
 * nothing moves between them by itself. Every amount of stock is in thousandths of the
 * unit, so 50 ml is 50000 and a quarter of a lime is 250. The unit never changes.
 */
export const ingredients = sqliteTable("ingredients", {
  id: integer().primaryKey(),
  propertyId: text()
    .notNull()
    .references(() => properties.id),
  name: text().notNull(),
  /** Whose shelf it is on. Both can use it. */
  kind: text({ enum: ["food", "drinks"] }).notNull(),
  unit: text({ enum: ["g", "ml", "piece"] }).notNull(),
  /** How it is bought, such as "bottle", and how much is in one. Empty and 0 without a pack. */
  pack: text().notNull().default(""),
  packSize: integer().notNull().default(0),
  /** Below this it is on the shopping list. 0 means never. */
  low: integer().notNull().default(0),
  /** The sum of its `stock_moves`. Less than nothing when more was sold than anyone entered. */
  stock: integer().notNull().default(0),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/** What goes into one of something on the menu, from the stock of the place whose menu it is on. */
export const recipeLines = sqliteTable(
  "recipe_lines",
  {
    menuItemId: integer()
      .notNull()
      .references(() => menuItems.id),
    ingredientId: integer()
      .notNull()
      .references(() => ingredients.id),
    amount: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.menuItemId, t.ingredientId] }),
    check("recipe_lines_amount", sql`${t.amount} > 0`),
  ],
);

/** What one choice adds to a recipe, such as the milk in "Oat milk". By its name on the menu. */
export const optionRecipes = sqliteTable(
  "option_recipes",
  {
    menuItemId: integer()
      .notNull()
      .references(() => menuItems.id),
    option: text().notNull(),
    ingredientId: integer()
      .notNull()
      .references(() => ingredients.id),
    amount: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.menuItemId, t.option, t.ingredientId] }),
    check("option_recipes_amount", sql`${t.amount} > 0`),
  ],
);

/**
 * What guests at a table sent from their phone. Anyone with the link can send one, so nothing is
 * made and nothing is on a bill until staff take it.
 */
export const phoneOrders = sqliteTable(
  "phone_orders",
  {
    /** Made up by the phone, so sending it twice makes one. The order that staff make has it too. */
    id: text().primaryKey(),
    table: text().notNull(),
    lines: text({ mode: "json" }).$type<Wanted[]>().notNull(),
    note: text().notNull(),
    at: time().notNull(),
    /** When staff took it or said no. */
    doneAt: time(),
    doneBy: text(),
  },
  (t) => [index("phone_orders_done").on(t.doneAt)],
);

/** Tickets that came out of the printer in the kitchen or at the bar. */
export const printedTickets = sqliteTable(
  "printed_tickets",
  {
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    kind: text({ enum: ["food", "drinks"] }).notNull(),
    at: time().notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.kind] })],
);

/**
 * Everything that came in and went out. Rows are never changed. An order takes out what its recipes
 * say at that moment. Cancelling it brings that back, and what was made already goes out again as
 * waste. `used` was typed in by villa staff before the villa had orders. A count writes down the difference from what we expected.
 */
export const stockMoves = sqliteTable(
  "stock_moves",
  {
    id: integer().primaryKey(),
    ingredientId: integer()
      .notNull()
      .references(() => ingredients.id),
    at: time().notNull(),
    who: text().notNull(),
    kind: text({ enum: ["order", "back", "used", "delivery", "waste", "count"] }).notNull(),
    amount: integer().notNull(),
    note: text().notNull(),
    /** "order:line", or a number made up by the form. Sending it twice counts once. */
    ref: text().notNull(),
  },
  (t) => [
    unique().on(t.ref, t.kind, t.ingredientId),
    index("stock_moves_ingredient").on(t.ingredientId),
    index("stock_moves_kind_at").on(t.kind, t.at),
  ],
);

// ---------------------------------------------------------------- news and offers

/**
 * Who wants news and offers. Nobody gets any without `agreedAt`, except the people in
 * `hotel_signups`, who asked for news of the opening. `stoppedAt` always has the last word.
 */
export const newsList = sqliteTable("news_list", {
  email: text().primaryKey(),
  /** In the link that stops the emails. */
  key: text().notNull().unique(),
  agreedAt: time(),
  /** How they agreed, in case anyone asks. */
  how: text().notNull(),
  stoppedAt: time(),
});

/** A code that takes a percentage off the nights on the website, at the villa or at the hotel. */
export const offers = sqliteTable(
  "offers",
  {
    propertyId: text().notNull().default("hotel"),
    code: text().notNull(),
    percent: integer().notNull(),
    /** The last day to book with it. */
    until: text(),
    active: integer({ mode: "boolean" }).notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.propertyId, t.code] })],
);

/** News we wrote to many people at once. */
export const mailings = sqliteTable("mailings", {
  id: integer().primaryKey(),
  at: time().notNull(),
  who: text().notNull(),
  audience: text({
    enum: ["agreed", "returning", "opening", "chosen", "birthday", "missed"],
  }).notNull(),
  subject: text().notNull(),
  body: text().notNull(),
  offerCode: text().notNull(),
  /** Set when a manager stopped it halfway. */
  stoppedAt: time(),
  /** For "chosen": which guests, in words, as they were then. */
  about: text().notNull().default(""),
});

/** One row for each person a mailing goes to. They leave in small groups, see `src/lib/news.ts`. */
export const mailingEmails = sqliteTable(
  "mailing_emails",
  {
    mailingId: integer()
      .notNull()
      .references(() => mailings.id, { onDelete: "cascade" }),
    email: text().notNull(),
    triedAt: time(),
    sentAt: time(),
    error: text(),
    /** The first time someone opened the link to our site from it. */
    openedAt: time(),
  },
  (t) => [
    primaryKey({ columns: [t.mailingId, t.email] }),
    index("mailing_emails_tried").on(t.triedAt),
  ],
);

/**
 * What guests think of the hotel, in one place: what they tell us on their booking page after a
 * stay, and what staff copy from other sites.
 */
export const reviews = sqliteTable(
  "reviews",
  {
    id: integer().primaryKey(),
    /** The stay, when the guest wrote it on our site. One for each stay. */
    bookingId: text()
      .unique()
      .references(() => bookings.id, { onDelete: "set null" }),
    /** "Our website", or the site it is on. */
    site: text().notNull(),
    day: text().notNull(),
    name: text().notNull(),
    /** From 1 to 5. */
    stars: integer().notNull(),
    text: text().notNull(),
    /** When someone answered the guest, or decided that it needs no answer. */
    answeredAt: time(),
    answeredBy: text(),
  },
  (t) => [index("reviews_day").on(t.day), check("reviews_stars", sql`${t.stars} between 1 and 5`)],
);

// ---------------------------------------------------------------- messages

/**
 * One guest writing with us in one way: from their booking page, by WhatsApp or by email. `address`
 * is the booking, the number or the email they write from.
 */
export const conversations = sqliteTable(
  "conversations",
  {
    id: integer().primaryKey(),
    /** "visitor" is a question on the website from someone without a booking. */
    channel: text({ enum: ["page", "visitor", "whatsapp", "email"] }).notNull(),
    address: text().notNull(),
    name: text().notNull(),
    /** What a visitor typed, to answer them once they have left the website. Nobody checked it. */
    email: text().notNull().default(""),
    /** Their stay at the hotel, if we know it. */
    bookingId: text().references(() => bookings.id, { onDelete: "set null" }),
    /** When the last message came in or went out. */
    at: time().notNull(),
    /** When the guest last wrote. WhatsApp only lets us answer for a day after that. */
    wroteAt: time(),
    /** True until someone answers, or decides that it needs no answer. */
    waiting: integer({ mode: "boolean" }).notNull(),
  },
  (t) => [unique().on(t.channel, t.address), index("conversations_waiting").on(t.waiting, t.at)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: integer().primaryKey(),
    conversationId: integer()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    /** Who of us wrote it. Empty for the guest. */
    who: text().notNull(),
    text: text().notNull(),
    at: time().notNull(),
    /** What WhatsApp or the mail service calls it, so that the same one is not saved twice. */
    outsideId: text().unique(),
    subject: text().notNull().default(""),
    /** Why one of ours did not go out. */
    error: text(),
  },
  (t) => [index("messages_conversation").on(t.conversationId, t.at)],
);

/** Browsers in which a guest opened the chat of their booking with "Message us" on the website. */
export const chatVisits = sqliteTable("chat_visits", {
  /** A hash of what the browser keeps. */
  id: text().primaryKey(),
  bookingId: text()
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  expiresAt: time().notNull(),
});

/** Wrong tries to open such a chat. */
export const chatTries = sqliteTable("chat_tries", {
  /** A hash of the visitor's network address. */
  visitor: text().primaryKey(),
  tries: integer().notNull(),
  at: time().notNull(),
});

// ---------------------------------------------------------------- outside companies

/**
 * What booking sites tell us, one row for each room of each of their bookings. A row without a
 * booking has to be sorted out by hand, and `problem` says why.
 */
export const siteBookings = sqliteTable(
  "site_bookings",
  {
    /** The booking and the number of the room in it. */
    id: text().primaryKey(),
    /** The site's own number, which the guest knows too. */
    siteRef: text().notNull(),
    site: text().notNull(),
    /** The latest news we have worked in. */
    revision: text().notNull(),
    bookingId: text().references(() => bookings.id, { onDelete: "set null" }),
    /** Who comes and when, in words, for the case that we could not book it. */
    about: text().notNull(),
    problem: text().notNull().default(""),
    at: time().notNull(),
  },
  (t) => [index("site_bookings_booking").on(t.bookingId)],
);

/**
 * How far we are with other companies: what the booking sites have from us, so that we only send
 * changes, and which emails we have read.
 */
export const outsideState = sqliteTable("outside_state", {
  key: text().primaryKey(),
  value: text().notNull(),
  at: time().notNull(),
});

/** Card payments that a guest told their bank to take back. */
export const disputes = sqliteTable("disputes", {
  /** Stripe's id. */
  id: text().primaryKey(),
  bookingId: text().references(() => bookings.id, { onDelete: "set null" }),
  cents: integer().notNull(),
  currency: text().notNull(),
  reason: text().notNull(),
  /** Stripe's word for how it stands. */
  status: text().notNull(),
  /** Until when we can answer. */
  dueBy: time(),
  at: time().notNull(),
});

/**
 * The mailbox that someone connected for themselves. Its emails stay at the mail company: we only
 * keep the way in, locked with a key that is not in the database.
 */
export const ownMailboxes = sqliteTable("own_mailboxes", {
  staffId: integer()
    .primaryKey()
    .references(() => staff.id, { onDelete: "cascade" }),
  address: text().notNull(),
  /** Their name, as people who get their emails see it. */
  name: text().notNull(),
  /** The password, locked. */
  locked: text().notNull(),
  at: time().notNull(),
});

/** Phones and computers of staff that get a note when something needs them. */
export const devices = sqliteTable("devices", {
  /** Where the maker of the phone takes our notes. */
  address: text().primaryKey(),
  staffId: integer()
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  at: time().notNull(),
});

/** The website in other languages. Numbers in `source` are written as #1, #2. */
export const translations = sqliteTable(
  "translations",
  {
    language: text().notNull(),
    source: text().notNull(),
    text: text().notNull(),
    /** A person wrote or corrected it, so the computer leaves it alone. */
    checked: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.language, t.source] })],
);

/** What the Google ads cost and brought in a month. Totals only, see `src/lib/ads.ts`. */
export const adMonths = sqliteTable("ad_months", {
  /** As 2027-01. */
  month: text().primaryKey(),
  value: text({ mode: "json" }).$type<AdMonth>().notNull(),
  at: time().notNull(),
});

/**
 * How many visits to the website got to each step of booking, on each day. Totals only, with nothing
 * about who it was, see `src/lib/checkout.ts`.
 */
export const checkoutCounts = sqliteTable(
  "checkout_counts",
  {
    /** In Sri Lanka. */
    day: text().notNull(),
    stay: text({ enum: ["site", "villa", "hotel"] }).notNull(),
    step: text({ enum: ["opened", "dates", "details"] }).notNull(),
    fromAd: integer({ mode: "boolean" }).notNull(),
    visits: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.stay, t.step, t.fromAd] })],
);
