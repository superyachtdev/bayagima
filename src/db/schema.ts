import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
  units: integer().notNull().default(1),
  maxGuests: integer().notNull(),
  currency: text().notNull().default("usd"),
  offPeakCents: integer().notNull(),
  peakCents: integer().notNull(),
  cleaningCents: integer().notNull().default(0),
  minNights: integer().notNull().default(1),
  /** How many days ahead a guest must book. */
  noticeDays: integer().notNull().default(1),
  /** The cancellation terms a guest agrees to. */
  terms: text().notNull().default(""),
  /** Whether guests can book and pay on this site. */
  bookable: integer({ mode: "boolean" }).notNull().default(false),
});

/**
 * Nights marked as peak, or with a price of their own. All others are off-peak. The periods of a
 * room type never overlap. Like a stay, `endsOn` is the morning after the last night.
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
    rate: text({ enum: ["peak", "own"] }).notNull(),
    /** Only for a price of its own. */
    nightlyCents: integer(),
    minNights: integer().notNull().default(1),
  },
  (t) => [
    check("rate_periods_dates", sql`${t.endsOn} > ${t.startsOn}`),
    check("rate_periods_price", sql`(${t.rate} = 'own') = (${t.nightlyCents} is not null)`),
  ],
);

/**
 * `held` waits for the payment, `confirmed` is paid. The others no longer hold any nights:
 * `expired` was never paid, `clashed` lost its dates to Airbnb and was not charged, and
 * `cancelled` was called off by us. The price and the terms stay as the guest agreed to them.
 */
export const bookings = sqliteTable(
  "bookings",
  {
    id: text().primaryKey(),
    reference: text().notNull().unique(),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes.id),
    status: text({ enum: ["held", "confirmed", "expired", "clashed", "cancelled"] }).notNull(),
    startsOn: text().notNull(),
    endsOn: text().notNull(),
    adults: integer().notNull(),
    children: integer().notNull(),
    name: text().notNull(),
    email: text().notNull(),
    phone: text().notNull(),
    note: text().notNull(),
    currency: text().notNull(),
    totalCents: integer().notNull(),
    refundedCents: integer().notNull().default(0),
    terms: text().notNull(),
    stripeSession: text(),
    stripePayment: text(),
    heldUntil: time().notNull(),
    createdAt: time().notNull(),
  },
  (t) => [
    index("bookings_status_end").on(t.status, t.endsOn),
    check("bookings_dates", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

/** One row for each room and night that is sold. The key makes a double booking impossible. */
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
 * People who can sign in to the backend. Managers can also change rates, refund guests and hand
 * out logins. The first one, `owner`, has no hash here: its password is the OWNER_PASSWORD secret.
 */
export const staff = sqliteTable("staff", {
  id: integer().primaryKey(),
  name: text().notNull(),
  username: text().notNull().unique(),
  role: text({ enum: ["manager", "staff"] }).notNull(),
  passwordHash: text(),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

/** Browsers that are signed in. Only a hash of what the browser holds is kept. */
export const staffSessions = sqliteTable("staff_sessions", {
  id: text().primaryKey(),
  staffId: integer()
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  expiresAt: time().notNull(),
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
