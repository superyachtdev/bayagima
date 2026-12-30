import "server-only";
import { and, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { shifts, team } from "@/db/schema";

/** The people who work here, and when they clocked in and out. Logins are in `staff.ts`. */
export type Person = typeof team.$inferSelect;

const DAY = 24 * 60 * 60 * 1000;
/** 4:00 in Sri Lanka, in UTC. By then the evening is over and the morning has not begun. */
const DAY_BEGINS = 22.5 * 60 * 60 * 1000;

/** When the working day began. A shift from before that no longer counts as clocked in. */
export const dayStart = (now: Date) =>
  new Date(Math.floor((now.getTime() - DAY_BEGINS) / DAY) * DAY + DAY_BEGINS);

export async function hasTeam(db: Db): Promise<boolean> {
  const [one] = await db.select({ id: team.id }).from(team).where(eq(team.active, true)).limit(1);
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
  person: { name: string; position: string },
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

/** Takes someone off the list. Their shift ends, and any device they use asks who is there. */
export async function removePerson(db: Db, id: number, now = new Date()): Promise<Person | null> {
  const [[gone]] = await db.batch([
    db.update(team).set({ active: false }).where(and(eq(team.id, id), eq(team.active, true))).returning(),
    db.update(shifts).set({ endedAt: now }).where(and(eq(shifts.personId, id), openShift(now))),
  ]);
  return gone ?? null;
}

/** Null if someone else with that name works here now. */
export async function bringBack(db: Db, id: number): Promise<Person | null> {
  const person = (await readTeam(db)).find((p) => p.id === id);
  if (!person || !(await savePerson(db, id, { name: person.name, position: person.position }))) {
    return null;
  }
  const [back] = await db.update(team).set({ active: true }).where(eq(team.id, id)).returning();
  return back ?? null;
}

/**
 * Returns the shift, or null if they don't work here. Someone who is clocked in on another device
 * keeps the same shift, so that their hours count once.
 */
export async function startShift(db: Db, personId: number, now: Date): Promise<number | null> {
  const [person] = await db
    .select({ id: team.id })
    .from(team)
    .where(and(eq(team.id, personId), eq(team.active, true)));
  if (!person) return null;
  const [open] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.personId, personId), openShift(now)));
  if (open) return open.id;
  const [started] = await db.insert(shifts).values({ personId, startedAt: now }).returning();
  return started.id;
}

export async function endShift(db: Db, id: number, now = new Date()): Promise<void> {
  await db
    .update(shifts)
    .set({ endedAt: now })
    .where(and(eq(shifts.id, id), isNull(shifts.endedAt)));
}
