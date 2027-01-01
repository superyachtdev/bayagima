import "server-only";
import { and, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { roster, shifts, team } from "@/db/schema";
import { momentInSriLanka, todayInSriLanka } from "@/lib/dates";
import type { Language } from "@/lib/language";
import { payAgain, stopPay } from "@/lib/salaries";

/** The people who work here, and when they clocked in and out. Logins are in `staff.ts`. */
export type Person = typeof team.$inferSelect;

const DAY = 24 * 60 * 60 * 1000;
/** By then the evening is over and the morning has not begun. */
const DAY_BEGINS = "04:00";

const NIGHT_GOES_ON = 2 * 60 * 60 * 1000;

/** When the working day began. A shift from before that no longer counts as clocked in. */
export function dayStart(now: Date): Date {
  const today = momentInSriLanka(todayInSriLanka(now), DAY_BEGINS);
  return today <= now ? today : momentInSriLanka(todayInSriLanka(new Date(now.getTime() - DAY)), DAY_BEGINS);
}

const canClockIn = and(eq(team.active, true), eq(team.clocksIn, true));

/** Whether there is anyone to choose on the iPads. */
export async function hasTeam(db: Db): Promise<boolean> {
  const [one] = await db.select({ id: team.id }).from(team).where(canClockIn).limit(1);
  return Boolean(one);
}

/** Everyone who ever worked here, by name. */
export const readTeam = (db: Db): Promise<Person[]> =>
  db.select().from(team).orderBy(sql`${team.name} collate nocase`, team.id);

const openShift = (now: Date) => and(isNull(shifts.endedAt), gte(shifts.startedAt, dayStart(now)));

/** Since when each person who is clocked in now has been, by the person's number. */
export async function readAtWork(db: Db, now = new Date()): Promise<Map<number, Date>> {
  const open = await db.select().from(shifts).where(openShift(now)).orderBy(desc(shifts.startedAt));
  return new Map(open.map((s) => [s.personId, s.startedAt]));
}

/**
 * Adds someone, or changes them when there is an id. Null if someone who works here has that name:
 * orders and bills keep only the name, so two people can't share one.
 */
export async function savePerson(
  db: Db,
  id: number | null,
  person: { name: string; position: string; clocksIn?: boolean },
): Promise<Person | null> {
  const [same] = await db
    .select({ id: team.id })
    .from(team)
    .where(
      and(
        eq(team.active, true),
        sql`lower(${team.name}) = lower(${person.name})`,
        id ? ne(team.id, id) : undefined,
      ),
    );
  if (same) return null;
  const [saved] = id
    ? await db.update(team).set(person).where(eq(team.id, id)).returning()
    : await db.insert(team).values(person).returning();
  return saved ?? null;
}

/** Takes someone off the list and off the roster from today. Their shift ends, and any device they use asks who is there. */
export async function removePerson(db: Db, id: number, now = new Date()): Promise<Person | null> {
  const [[gone]] = await db.batch([
    db.update(team).set({ active: false }).where(and(eq(team.id, id), eq(team.active, true))).returning(),
    db.update(shifts).set({ endedAt: now }).where(and(eq(shifts.personId, id), openShift(now))),
    db.delete(roster).where(and(eq(roster.personId, id), gte(roster.day, todayInSriLanka(now)))),
  ]);
  if (gone) await stopPay(db, id, todayInSriLanka(now));
  return gone ?? null;
}

/** Null if someone else with that name works here now. */
export async function bringBack(db: Db, id: number, now = new Date()): Promise<Person | null> {
  const person = (await readTeam(db)).find((p) => p.id === id);
  if (!person || !(await savePerson(db, id, { name: person.name, position: person.position }))) {
    return null;
  }
  const [back] = await db.update(team).set({ active: true }).where(eq(team.id, id)).returning();
  if (back) await payAgain(db, id, todayInSriLanka(now));
  return back ?? null;
}

/**
 * Returns the shift, or null if they don't work here or don't clock in. Someone who is clocked in on another device
 * keeps the same shift, so that their hours count once.
 */
export async function startShift(db: Db, personId: number, now: Date): Promise<number | null> {
  const [person] = await db
    .select({ id: team.id })
    .from(team)
    .where(and(eq(team.id, personId), canClockIn));
  if (!person) return null;
  const [open] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.personId, personId), openShift(now)));
  if (open) return open.id;
  // On a night shift the question comes at 4:00, in the middle of the work. Answering it soon after
  // carries on where the first part ended, so no hours are lost.
  if (now.getTime() - dayStart(now).getTime() < NIGHT_GOES_ON) {
    await db
      .update(shifts)
      .set({ endedAt: now })
      .where(
        and(
          eq(shifts.personId, personId),
          isNull(shifts.endedAt),
          gte(shifts.startedAt, new Date(now.getTime() - DAY / 2)),
        ),
      );
  }
  const [started] = await db.insert(shifts).values({ personId, startedAt: now }).returning();
  return started.id;
}

export async function endShift(db: Db, id: number, now = new Date()): Promise<void> {
  await db
    .update(shifts)
    .set({ endedAt: now })
    .where(and(eq(shifts.id, id), isNull(shifts.endedAt)));
}

/** The language someone chose for simple mode. Null if they never did. */
export async function languageOf(db: Db, id: number): Promise<Language | null> {
  const [person] = await db.select({ language: team.language }).from(team).where(eq(team.id, id));
  return person?.language ?? null;
}

export async function setLanguageOf(db: Db, id: number, language: Language): Promise<void> {
  await db.update(team).set({ language }).where(eq(team.id, id));
}
