import "server-only";
import { and, count, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { roster, shifts, team } from "@/db/schema";
import { addDays, momentInSriLanka, todayInSriLanka, type Day } from "@/lib/dates";
import { dayStart } from "@/lib/team";

/** The plan for the staff, and the hours that they really worked. */
export type Planned = typeof roster.$inferSelect;
export type Times = { from: string; until: string };

const isOn = (personId: number, day: Day) => and(eq(roster.personId, personId), eq(roster.day, day));

export const readRoster = (db: Db, start: Day, end: Day): Promise<Planned[]> =>
  db.select().from(roster).where(and(gte(roster.day, start), lte(roster.day, end))).orderBy(roster.day);

const USUAL: Times[] = [
  { from: "07:00", until: "15:00" },
  { from: "15:00", until: "23:00" },
  { from: "23:00", until: "07:00" },
];

/** The times to offer: the ones used most lately, filled up with common ones. */
export async function usualTimes(db: Db, today: Day): Promise<Times[]> {
  const used = await db
    .select({ from: roster.from, until: roster.until })
    .from(roster)
    .where(gte(roster.day, addDays(today, -56)))
    .groupBy(roster.from, roster.until)
    .orderBy(desc(count()), roster.from)
    .limit(4);
  const more = USUAL.filter((t) => !used.some((u) => u.from === t.from && u.until === t.until));
  return [...used, ...more].slice(0, 4).sort((a, b) => (a.from < b.from ? -1 : 1));
}

/** Plans a shift, or changes its times. */
export async function planShift(db: Db, personId: number, day: Day, times: Times): Promise<void> {
  await db
    .insert(roster)
    .values({ personId, day, ...times })
    .onConflictDoUpdate({ target: [roster.day, roster.personId], set: times });
}

export async function unplanShift(db: Db, personId: number, day: Day): Promise<void> {
  await db.delete(roster).where(isOn(personId, day));
}

/** Everyone who took over this shift: the one who covers it, whoever covers for them, and so on. */
export function coversOf(day: Planned[], personId: number): Planned[] {
  const next = day.find((s) => s.coversId === personId);
  return next ? [next, ...coversOf(day.filter((s) => s !== next), next.personId)] : [];
}

/**
 * Gives a shift to someone else, or to nobody yet. When the first person is sick, their shift stays
 * on the roster, crossed out. False if the other one already works that day.
 */
export async function handOver(
  db: Db,
  personId: number,
  day: Day,
  to: number | null,
  sick: boolean,
): Promise<boolean> {
  const all = await readRoster(db, day, day);
  const shift = all.find((s) => s.personId === personId);
  if (!shift) return false;
  if (to) {
    const { from, until } = shift;
    const coversId = sick ? personId : shift.coversId;
    const taken = await db
      .insert(roster)
      .values({ personId: to, day, from, until, coversId })
      .onConflictDoNothing()
      .returning();
    if (taken.length === 0) return false;
  }
  if (!sick) {
    await unplanShift(db, personId, day);
    return true;
  }
  // Choosing again replaces whoever covered it until now.
  const before = coversOf(all, personId).map((s) => s.personId);
  await db.batch([
    db.update(roster).set({ sick: true }).where(isOn(personId, day)),
    db.delete(roster).where(and(eq(roster.day, day), inArray(roster.personId, before))),
  ]);
  return true;
}

/** They can work after all, so nobody has to cover for them. */
export async function notSick(db: Db, personId: number, day: Day): Promise<void> {
  const covers = coversOf(await readRoster(db, day, day), personId).map((s) => s.personId);
  await db.batch([
    db.update(roster).set({ sick: false }).where(isOn(personId, day)),
    db.delete(roster).where(and(eq(roster.day, day), inArray(roster.personId, covers))),
  ]);
}

/** Fills the empty days of a week like the week before, without those who only covered for someone. */
export async function copyWeekBefore(db: Db, monday: Day): Promise<number> {
  const before = await db
    .select({ personId: roster.personId, day: roster.day, from: roster.from, until: roster.until })
    .from(roster)
    .innerJoin(team, and(eq(team.id, roster.personId), eq(team.active, true)))
    .where(
      and(
        gte(roster.day, addDays(monday, -7)),
        lt(roster.day, monday),
        isNull(roster.coversId),
      ),
    );
  if (before.length === 0) return 0;
  // One value for all of them, because the database takes at most 100 in a statement.
  const rows = JSON.stringify(before.map((s) => ({ ...s, day: addDays(s.day, 7) })));
  const { meta } = await db.run(sql`
    insert into ${roster} (person_id, day, "from", until)
    select value ->> 'personId', value ->> 'day', value ->> 'from', value ->> 'until'
    from json_each(${rows}) where true
    on conflict do nothing`);
  return meta.changes;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const plannedMinutes = ({ from, until }: Times) =>
  (minutesOf(until) - minutesOf(from) + 1440) % 1440 || 1440;

// ---------------------------------------------------------------- hours worked

export type Worked = {
  id: number;
  personId: number;
  day: Day;
  startedAt: Date;
  endedAt: Date | null;
  /** Clocked in right now. */
  isNow: boolean;
  /** 0 while someone forgot to clock out, until a manager enters the time. */
  minutes: number;
};

/** Hours count on the day that a shift began. */
export async function readWorked(
  db: Db,
  start: Day,
  end: Day,
  personId?: number,
  now = new Date(),
): Promise<Worked[]> {
  const rows = await db
    .select()
    .from(shifts)
    .where(
      and(
        gte(shifts.startedAt, momentInSriLanka(start, "00:00")),
        lt(shifts.startedAt, momentInSriLanka(addDays(end, 1), "00:00")),
        personId ? eq(shifts.personId, personId) : undefined,
      ),
    )
    .orderBy(shifts.startedAt);
  return rows.map((s) => {
    const isNow = !s.endedAt && s.startedAt >= dayStart(now);
    const until = s.endedAt ?? (isNow ? now : s.startedAt);
    const minutes = Math.round((until.getTime() - s.startedAt.getTime()) / 60_000);
    return { ...s, day: todayInSriLanka(s.startedAt), isNow, minutes };
  });
}

/**
 * The shifts that count as hours for someone who doesn't clock in: all that are over, except on
 * days when they did clock in after all.
 */
export const assumedShifts = (personId: number, plan: Planned[], worked: Worked[], now = new Date()) =>
  plan.filter(
    (s) =>
      s.personId === personId &&
      !s.sick &&
      momentInSriLanka(s.day, s.from).getTime() + plannedMinutes(s) * 60_000 <= now.getTime() &&
      !worked.some((w) => w.personId === personId && w.day === s.day),
  );

/** Adds hours by hand, or corrects them when there is an id. Says what is wrong, or null. */
export async function saveHours(
  db: Db,
  id: number | null,
  personId: number,
  day: Day,
  { from, until }: Times,
  now = new Date(),
): Promise<string | null> {
  const startedAt = momentInSriLanka(day, from);
  const endedAt = momentInSriLanka(until > from ? day : addDays(day, 1), until);
  if (endedAt > now) return "These hours are not over yet.";
  const [clash] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(
      and(
        eq(shifts.personId, personId),
        id ? ne(shifts.id, id) : undefined,
        lt(shifts.startedAt, endedAt),
        // One without an end only counts once a manager has corrected it, unless it is going on now.
        or(
          gt(shifts.endedAt, startedAt),
          and(isNull(shifts.endedAt), gte(shifts.startedAt, dayStart(now))),
        ),
      ),
    );
  if (clash) return "They already have hours at that time.";
  if (id) {
    await db
      .update(shifts)
      .set({ startedAt, endedAt })
      .where(and(eq(shifts.id, id), eq(shifts.personId, personId)));
  } else {
    await db.insert(shifts).values({ personId, startedAt, endedAt });
  }
  return null;
}

export async function removeHours(db: Db, id: number): Promise<void> {
  await db.delete(shifts).where(eq(shifts.id, id));
}

/** What really happened on a day, next to the plan. Clocking in never changes the plan itself. */
export type Attendance =
  | { state: "in"; from: Date; until: Date | null; isNow: boolean; isLate: boolean; isExtra: boolean }
  /** Due by now, or that day is over, and they never clocked in. */
  | { state: "missing"; isNow: boolean };

const GRACE_MS = 10 * 60_000;
const EARLY_MS = 3 * 60 * 60_000;

/** The planned shift that these hours belong to. People may come early, and nights go past midnight. */
const isFor = (w: Worked, s: Planned, now: Date) => {
  const start = momentInSriLanka(s.day, s.from).getTime();
  const end = start + plannedMinutes(s) * 60_000;
  const began = w.startedAt.getTime();
  const ended = (w.endedAt ?? (w.isNow ? now : new Date(began + 1))).getTime();
  return w.personId === s.personId && began > start - EARLY_MS && began < end && ended > start;
};

/** For one person and day. `planned` and `worked` can be of everyone and of more days. */
export function attendanceOf(
  personId: number,
  day: Day,
  planned: Planned[],
  worked: Worked[],
  now = new Date(),
): Attendance | null {
  const plan = planned.find((s) => s.personId === personId && s.day === day && !s.sick);
  const shown = worked.filter((w) =>
    plan
      ? isFor(w, plan, now)
      : // Hours that belong to no shift, such as someone who came in to help.
        w.personId === personId && w.day === day && !planned.some((s) => !s.sick && isFor(w, s, now)),
  );
  if (shown.length > 0) {
    const last = shown.at(-1)!;
    const due = plan ? momentInSriLanka(day, plan.from).getTime() : 0;
    return {
      state: "in",
      from: shown[0].startedAt,
      until: last.endedAt,
      isNow: last.isNow,
      isLate: Boolean(plan) && shown[0].startedAt.getTime() > due + GRACE_MS,
      isExtra: !plan,
    };
  }
  if (!plan) return null;
  const start = momentInSriLanka(day, plan.from).getTime();
  if (now.getTime() < start + GRACE_MS) return null;
  return { state: "missing", isNow: now.getTime() < start + plannedMinutes(plan) * 60_000 };
}
