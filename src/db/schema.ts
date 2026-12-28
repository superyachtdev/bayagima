import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
  },
  (t) => [
    index("calendar_blocks_feed_end").on(t.feedId, t.endsOn),
    check("calendar_blocks_dates", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

/** People who asked to hear when the hotel opens. Emails are stored in lower case. */
export const hotelSignups = sqliteTable("hotel_signups", {
  id: integer().primaryKey(),
  email: text().notNull().unique(),
  createdAt: time()
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});
