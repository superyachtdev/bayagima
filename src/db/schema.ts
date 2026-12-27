import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** An outside calendar we copy from, and how the last copy went. */
export const calendarFeeds = pgTable("calendar_feeds", {
  id: text().primaryKey(),
  lastAttemptAt: timestamp({ withTimezone: true }),
  lastSuccessAt: timestamp({ withTimezone: true }),
  lastError: text(),
});

/**
 * Nights that cannot be booked. `endsOn` is the morning the guests leave, so
 * that night is free again. Only dates are kept, never guest details.
 */
export const calendarBlocks = pgTable(
  "calendar_blocks",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    feedId: text()
      .notNull()
      .references(() => calendarFeeds.id, { onDelete: "cascade" }),
    startsOn: date().notNull(),
    endsOn: date().notNull(),
  },
  (t) => [
    index().on(t.feedId, t.endsOn),
    check("calendar_blocks_dates", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

/** People who asked to hear when the hotel opens. Emails are stored in lower case. */
export const hotelSignups = pgTable("hotel_signups", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  email: text().notNull().unique(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
