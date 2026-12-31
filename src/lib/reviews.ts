import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, reviews } from "@/db/schema";
import { addDays, todayInSriLanka, type Day } from "./dates";

/** What guests think of the hotel, from our site and from others. */
export type Review = typeof reviews.$inferSelect;
export const OURS = "Our website";
export const SITES = ["Google", "Tripadvisor", "Booking.com", "Expedia", "Instagram", "Facebook", "Guest book"];
/** Guests can say how it was for this many days after they left. */
const OPEN_DAYS = 90;

/** What this guest wrote, if they did, and if they still can. */
export async function readReviewOf(db: Db, b: { id: string; leftAt: Date | null }, now = new Date()) {
  const [mine] = await db.select().from(reviews).where(eq(reviews.bookingId, b.id));
  const canWrite = !!b.leftAt && now.getTime() - b.leftAt.getTime() < OPEN_DAYS * 24 * 3600_000;
  return { mine: mine ?? null, canWrite: canWrite && !mine };
}

/** From the booking page. Once for each stay, and only after it. */
export async function writeReview(
  db: Db,
  bookingId: string,
  { stars, text }: { stars: number; text: string },
  now = new Date(),
): Promise<boolean> {
  const since = now.getTime() - OPEN_DAYS * 24 * 3600_000;
  const saved = await db
    .insert(reviews)
    .select(
      sql`select null, ${bookings.id}, ${OURS}, ${todayInSriLanka(now)}, ${bookings.name}, ${stars}, ${text}, null, null
        from ${bookings} where ${bookings.id} = ${bookingId} and ${bookings.status} = 'confirmed'
        and ${bookings.leftAt} > ${since}`,
    )
    .onConflictDoNothing()
    .returning({ id: reviews.id });
  return saved.length > 0;
}

/** Copied by staff from another site. */
export const addReview = (db: Db, review: Pick<Review, "site" | "day" | "name" | "stars" | "text">) =>
  db.insert(reviews).values(review);

export const answerReview = (db: Db, id: number, who: string | null, now = new Date()) =>
  db
    .update(reviews)
    .set(who ? { answeredAt: now, answeredBy: who } : { answeredAt: null, answeredBy: null })
    .where(eq(reviews.id, id));

/** Only the ones that staff typed in. A guest's own words stay. */
export const removeReview = (db: Db, id: number) =>
  db
    .delete(reviews)
    .where(and(eq(reviews.id, id), sql`${reviews.site} <> ${OURS}`))
    .returning({ id: reviews.id });

export const readReviews = (db: Db, open: boolean) =>
  db
    .select({ review: reviews, booking: bookings.id })
    .from(reviews)
    .leftJoin(bookings, eq(bookings.id, reviews.bookingId))
    .where(open ? isNull(reviews.answeredAt) : isNotNull(reviews.answeredAt))
    .orderBy(desc(reviews.day), desc(reviews.id))
    .limit(100);

/** The average for each site and in all, over the last year. */
export async function readScores(db: Db, today: Day) {
  const rows = await db
    .select({ site: reviews.site, count: sql<number>`count(*)`, stars: sql<number>`sum(${reviews.stars})` })
    .from(reviews)
    .where(gte(reviews.day, addDays(today, -365)))
    .groupBy(reviews.site)
    .orderBy(desc(sql`count(*)`));
  const count = rows.reduce((sum, r) => sum + r.count, 0);
  const stars = rows.reduce((sum, r) => sum + r.stars, 0);
  return {
    count,
    average: count > 0 ? stars / count : 0,
    sites: rows.map((r) => ({ site: r.site, count: r.count, average: r.stars / r.count })),
  };
}
