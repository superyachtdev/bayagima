import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, foundItems, jobs, photos, repeatingJobs, rooms } from "@/db/schema";
import { addDays, nightsBetween, type Day } from "./dates";

/** What guests ask for, jobs that staff write down or that come back, and things left behind. */

export type Job = typeof jobs.$inferSelect;
export type RepeatingJob = typeof repeatingJobs.$inferSelect;
export type FoundItem = typeof foundItems.$inferSelect;

export const addJob = (
  db: Db,
  job: Pick<Job, "what" | "day" | "who"> & { roomId?: number | null; bookingId?: string },
  now = new Date(),
) => db.insert(jobs).values({ ...job, at: now });

/** No more than this can wait for one booking, in case someone keeps tapping. */
export const MOST_REQUESTS = 8;

/**
 * Something a guest in the house asks for. The same thing twice stays one job. False if they are
 * not here, or are waiting for a lot already.
 */
export async function askFor(db: Db, bookingId: string, what: string, today: Day, now = new Date()) {
  const added = await db.insert(jobs).select(
    sql`select null, ${what}, (select r.id from booking_nights as n
        inner join rooms as r on r.room_type_id = n.room_type_id and r.unit = n.unit
        where n.booking_id = ${bookingId} and n.night <= ${today} order by n.night desc limit 1),
        ${bookingId}, ${today}, ${now.getTime()}, 'The guest', null, null, null
      where exists (select 1 from bookings where id = ${bookingId} and status = 'confirmed'
          and arrived_at is not null and left_at is null)
        and (select count(*) from jobs where booking_id = ${bookingId} and done_at is null) < ${MOST_REQUESTS}
        and not exists (select 1 from jobs where booking_id = ${bookingId} and done_at is null and what = ${what})`,
  ).returning({ id: jobs.id });
  return added.length > 0;
}

export async function setJobDone(db: Db, id: number, who: string | null, now = new Date()) {
  const [job] = await db
    .update(jobs)
    .set({ doneAt: who === null ? null : now, doneBy: who })
    .where(eq(jobs.id, id))
    .returning();
  return job ?? null;
}

const withRoom = { job: jobs, room: rooms.name, guest: bookings.name };
/** What is to do now, with what guests asked for first, and what was done lately. */
export async function readJobs(db: Db, today: Day) {
  const list = () =>
    db
      .select(withRoom)
      .from(jobs)
      .leftJoin(rooms, eq(rooms.id, jobs.roomId))
      .leftJoin(bookings, eq(bookings.id, jobs.bookingId));
  const [open, done] = await Promise.all([
    list()
      .where(and(isNull(jobs.doneAt), lte(jobs.day, today)))
      .orderBy(desc(isNotNull(jobs.bookingId)), asc(jobs.at)),
    list().where(isNotNull(jobs.doneAt)).orderBy(desc(jobs.doneAt)).limit(20),
  ]);
  return { open, done };
}
export type OpenJob = Awaited<ReturnType<typeof readJobs>>["open"][number];

/** What one guest asked for that is still open, or was done today. */
export const readRequests = (db: Db, bookingId: string) =>
  db
    .select()
    .from(jobs)
    .where(eq(jobs.bookingId, bookingId))
    .orderBy(desc(jobs.id))
    .limit(10);

export const readRepeating = (db: Db) =>
  db
    .select({ job: repeatingJobs, room: rooms.name })
    .from(repeatingJobs)
    .leftJoin(rooms, eq(rooms.id, repeatingJobs.roomId))
    .where(eq(repeatingJobs.active, true))
    .orderBy(asc(repeatingJobs.next));

/**
 * Puts repeating jobs that are due on the list. One that nobody did yet does not come twice, and
 * its next day counts on from the day it was due.
 */
export async function makeJobs(db: Db, today: Day, now = new Date()): Promise<void> {
  const due = await db
    .select()
    .from(repeatingJobs)
    .where(and(eq(repeatingJobs.active, true), lte(repeatingJobs.next, today)));
  for (const r of due) {
    const late = Math.floor(nightsBetween(r.next, today) / r.every);
    await db.batch([
      db
        .insert(jobs)
        .select(
          sql`select null, ${r.what}, ${r.roomId}, null, ${r.next}, ${now.getTime()}, 'Comes back', null, null, ${r.id}
            where not exists (select 1 from ${jobs} where ${jobs.repeatId} = ${r.id} and ${jobs.doneAt} is null)`,
        )
        .onConflictDoNothing(),
      db
        .update(repeatingJobs)
        .set({ next: addDays(r.next, (late + 1) * r.every) })
        .where(and(eq(repeatingJobs.id, r.id), eq(repeatingJobs.next, r.next))),
    ]);
  }
}

// ---------------------------------------------------------------- lost property

const photoOf = sql<number | null>`(select ${photos.id} from ${photos}
  where ${photos.kind} = 'found' and ${photos.ref} = cast(${foundItems.id} as text) limit 1)`;

export async function readFound(db: Db) {
  const all = await db
    .select({ item: foundItems, photo: photoOf })
    .from(foundItems)
    .orderBy(desc(foundItems.id))
    .limit(200);
  return {
    kept: all.filter((f) => f.item.status === "kept"),
    over: all.filter((f) => f.item.status !== "kept").slice(0, 20),
  };
}

export async function addFound(db: Db, item: typeof foundItems.$inferInsert): Promise<number> {
  const [{ id }] = await db.insert(foundItems).values(item).returning({ id: foundItems.id });
  return id;
}

export const endFound = (
  db: Db,
  id: number,
  status: FoundItem["status"],
  who: string,
  today: Day,
) =>
  db
    .update(foundItems)
    .set(
      status === "kept"
        ? { status, doneDay: null, doneBy: null }
        : { status, doneDay: today, doneBy: who },
    )
    .where(eq(foundItems.id, id));
