import "server-only";
import { and, asc, desc, eq, gt, gte, lte } from "drizzle-orm";
import type { Db } from "@/db";
import { salaries } from "@/db/schema";
import { addDays, nightsBetween, type Day } from "@/lib/dates";

/** Monthly salaries, in rupee cents. No taxes and no payslips: only what we agreed to pay. */

/** Replaces what they earn from that day on. */
export async function setSalary(db: Db, personId: number, fromDay: Day, lkr: number) {
  await db.batch([
    db.delete(salaries).where(and(eq(salaries.personId, personId), gte(salaries.fromDay, fromDay))),
    db.insert(salaries).values({ personId, fromDay, lkr }),
  ]);
}

export type Salary = { lkr: number; fromDay: Day };

/** What each person earns on a day, by their number. People without a salary are left out. */
export async function readSalaries(db: Db, day: Day): Promise<Map<number, Salary>> {
  const rows = await db
    .select()
    .from(salaries)
    .where(lte(salaries.fromDay, day))
    .orderBy(asc(salaries.fromDay));
  // The latest row of each person comes last and wins.
  const latest = new Map(rows.map(({ personId, ...salary }) => [personId, salary]));
  return new Map([...latest].filter(([, s]) => s.lkr > 0));
}

/** Their last day is paid. */
export async function stopPay(db: Db, personId: number, lastDay: Day): Promise<void> {
  const earns = (await readSalaries(db, lastDay)).has(personId);
  if (earns) return setSalary(db, personId, addDays(lastDay, 1), 0);
  await db.delete(salaries).where(and(eq(salaries.personId, personId), gt(salaries.fromDay, lastDay)));
}

/** Someone who comes back earns what they did before, from today. */
export async function payAgain(db: Db, personId: number, today: Day): Promise<void> {
  const [last] = await db
    .select()
    .from(salaries)
    .where(and(eq(salaries.personId, personId), gt(salaries.lkr, 0)))
    .orderBy(desc(salaries.fromDay))
    .limit(1);
  if (!last) return;
  // They left and came back on the same day, so nothing changed.
  await db.delete(salaries).where(and(eq(salaries.personId, personId), gt(salaries.fromDay, today)));
  if (!(await readSalaries(db, today)).has(personId)) await setSalary(db, personId, today, last.lkr);
}

/**
 * What the salaries cost from `start` to `end`, both in the same month, by person. Someone who
 * started, left or got a raise during the month counts for each day, in whole rupees.
 */
export async function salaryCost(db: Db, start: Day, end: Day): Promise<Map<number, number>> {
  const first = `${start.slice(0, 7)}-01`;
  const inMonth = nightsBetween(first, `${addDays(first, 31).slice(0, 7)}-01`);
  const rows = await db
    .select()
    .from(salaries)
    .where(lte(salaries.fromDay, end))
    .orderBy(salaries.personId, salaries.fromDay);
  const after = addDays(end, 1);
  const cost = new Map<number, number>();
  rows.forEach((row, n) => {
    const next = rows[n + 1]?.personId === row.personId ? rows[n + 1].fromDay : after;
    const days = nightsBetween(row.fromDay > start ? row.fromDay : start, next);
    if (days > 0 && row.lkr > 0) {
      cost.set(row.personId, (cost.get(row.personId) ?? 0) + (row.lkr * days) / inMonth);
    }
  });
  return new Map([...cost].map(([id, lkr]) => [id, Math.round(lkr / 100) * 100]));
}
