import "server-only";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, lt, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { staffSessions, staffTwoStep } from "@/db/schema";
import { lock, unlock } from "./locked";
import { SESSION_SECONDS, sessionId, UNFINISHED_SECONDS } from "./staff";

/**
 * The second step of signing in: a code from an authenticator app (RFC 6238, as all of these apps
 * make them). `whoIs` in `staff.ts` knows nobody who still has to do it.
 *
 * The secrets are locked with the owner's password. After that is changed in Cloudflare everyone
 * sets up their app again, which is also how the owner gets in without their phone.
 */
const STEP_SECONDS = 30;
/** Wrong codes in a row before someone waits. */
export const MOST_TRIES = 5;
const WAIT_MINUTES = 15;
const BACKUP_CODES = 10;

const whose = (staffId: number) => `authenticator ${staffId}`;

// ---------------------------------------------------------------- codes

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Twenty random bytes, in the letters that authenticator apps read. */
function newSecret(): string {
  const bits = [...randomBytes(20)].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return bits.match(/.{5}/g)!.map((five) => BASE32[parseInt(five, 2)]).join("");
}

function bytesOf(secret: string): Buffer {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((eight) => parseInt(eight, 2)));
}

const stepAt = (at: Date) => Math.floor(at.getTime() / 1000 / STEP_SECONDS);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", bytesOf(secret)).update(counter).digest();
  const number = hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/** Which half minute a code is of. The one before and after count too, for slow fingers and clocks. */
function stepOf(secret: string, code: string, now: Date): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  const near = [0, -1, 1].map((by) => stepAt(now) + by);
  return near.find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), given)) ?? null;
}

const tidy = (typed: string) => typed.toLowerCase().replace(/[^a-z0-9]/g, "");

/** What the app reads from the square code. */
export const appLink = (secret: string, username: string) =>
  `otpauth://totp/Bayagima:${encodeURIComponent(username)}?secret=${secret}&issuer=Bayagima`;

function newBackupCode(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const five = () => Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("");
  return `${five()}-${five()}`;
}

const hashOf = (staffId: number, code: string) => sessionId(`backup code ${staffId} ${tidy(code)}`);

// ---------------------------------------------------------------- setting it up

const readRow = async (db: Db, staffId: number) =>
  (await db.select().from(staffTwoStep).where(eq(staffTwoStep.staffId, staffId)))[0];

export async function hasApp(db: Db, staffId: number): Promise<boolean> {
  const row = await readRow(db, staffId);
  return !!row && unlock(row.locked, whose(staffId)) !== null;
}

/** The logins that have set up an app. */
export const readWithApp = async (db: Db): Promise<Set<number>> =>
  new Set((await db.select({ id: staffTwoStep.staffId }).from(staffTwoStep)).map((row) => row.id));

export const readCodesLeft = async (db: Db, staffId: number): Promise<number> =>
  (await readRow(db, staffId))?.backup.length ?? 0;

/**
 * The secret for an app that is being set up. It belongs to this browser until a code from the app
 * confirms it, so nobody else who knows the password has seen it.
 */
export async function secretFor(db: Db, staffId: number, token: string): Promise<string | null> {
  const mine = eq(staffSessions.id, sessionId(token));
  const read = async () => (await db.select({ setup: staffSessions.setup }).from(staffSessions).where(mine))[0]?.setup;
  const before = await read();
  if (before) return unlock(before, whose(staffId));
  const secret = newSecret();
  const made = await db
    .update(staffSessions)
    .set({ setup: lock(secret, whose(staffId)) })
    .where(and(mine, sql`${staffSessions.setup} is null`))
    .returning({ id: staffSessions.id });
  if (made.length > 0) return secret;
  // The page was opened twice at once.
  const other = await read();
  return other ? unlock(other, whose(staffId)) : null;
}

/** Confirms the new app and lets this browser in. Returns the backup codes, which are never shown again. */
export async function finishSetup(
  db: Db,
  staffId: number,
  token: string,
  typed: string,
  now = new Date(),
): Promise<string[] | "wrong" | "taken"> {
  const [session] = await db.select().from(staffSessions).where(eq(staffSessions.id, sessionId(token)));
  const secret = session?.setup ? unlock(session.setup, whose(staffId)) : null;
  const step = secret && stepOf(secret, tidy(typed), now);
  if (!step || !session?.setup) return "wrong";

  const before = await readRow(db, staffId);
  if (before && unlock(before.locked, whose(staffId)) !== null) return "taken";
  const codes = Array.from({ length: BACKUP_CODES }, newBackupCode);
  const row = {
    locked: session.setup,
    lastStep: step,
    backup: codes.map((code) => hashOf(staffId, code)),
    tries: 0,
    triedAt: now,
  };
  const saved = await db
    .insert(staffTwoStep)
    .values({ staffId, ...row })
    // Only in the place of one that no longer opens. Whoever else was faster keeps theirs.
    .onConflictDoUpdate({
      target: staffTwoStep.staffId,
      set: row,
      setWhere: before ? eq(staffTwoStep.locked, before.locked) : sql`0`,
    })
    .returning({ staffId: staffTwoStep.staffId });
  if (saved.length === 0) return "taken";
  await letIn(db, token, now);
  return codes;
}

// ---------------------------------------------------------------- using it

export type Checked = "app" | "backup" | "wrong" | "wait" | "locked";

/**
 * Checks a code from the app or a backup code. Each works once. "locked" is the wrong code after
 * which someone has to wait, and "wait" any try until then.
 */
export async function checkCode(db: Db, staffId: number, typed: string, now = new Date()): Promise<Checked> {
  const mine = eq(staffTwoStep.staffId, staffId);
  const isOver = lt(staffTwoStep.triedAt, new Date(now.getTime() - WAIT_MINUTES * 60_000));
  // Counted before looking, so that many tries at once don't get around it.
  const [row] = await db
    .update(staffTwoStep)
    .set({
      tries: sql`case when ${isOver} then 1 else ${staffTwoStep.tries} + 1 end`,
      // Trying while waiting doesn't make the wait longer.
      triedAt: sql`case when ${isOver} or ${staffTwoStep.tries} < ${MOST_TRIES} then ${now.getTime()} else ${staffTwoStep.triedAt} end`,
    })
    .where(mine)
    .returning();
  if (!row) return "wrong";
  if (row.tries > MOST_TRIES) return "wait";
  const wrong = row.tries === MOST_TRIES ? "locked" : "wrong";

  const code = tidy(typed);
  if (/^\d{6}$/.test(code)) {
    const secret = unlock(row.locked, whose(staffId));
    const step = secret && stepOf(secret, code, now);
    if (!step) return wrong;
    const used = await db
      .update(staffTwoStep)
      .set({ lastStep: step, tries: 0 })
      .where(and(mine, lt(staffTwoStep.lastStep, step)))
      .returning({ staffId: staffTwoStep.staffId });
    return used.length > 0 ? "app" : wrong;
  }
  const hash = hashOf(staffId, code);
  if (!row.backup.includes(hash)) return wrong;
  const used = await db
    .update(staffTwoStep)
    .set({ backup: row.backup.filter((other) => other !== hash), tries: 0 })
    .where(and(mine, eq(staffTwoStep.backup, row.backup)))
    .returning({ staffId: staffTwoStep.staffId });
  return used.length > 0 ? "backup" : wrong;
}

/** This browser has done the second step. */
export async function letIn(db: Db, token: string, now = new Date()): Promise<void> {
  await db
    .update(staffSessions)
    .set({ twoStepAt: now, setup: null, expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000) })
    .where(eq(staffSessions.id, sessionId(token)));
}

/** Forgets someone's app and signs them out. They set up a new one the next time they sign in. */
export async function forgetApp(db: Db, staffId: number): Promise<void> {
  await db.batch([
    db.delete(staffTwoStep).where(eq(staffTwoStep.staffId, staffId)),
    db.delete(staffSessions).where(eq(staffSessions.staffId, staffId)),
  ]);
}

/** The same for themselves. This browser goes straight on to the new app. */
export async function startAgain(db: Db, staffId: number, token: string, now = new Date()): Promise<void> {
  const here = sessionId(token);
  await db.batch([
    db.delete(staffTwoStep).where(eq(staffTwoStep.staffId, staffId)),
    db.delete(staffSessions).where(and(eq(staffSessions.staffId, staffId), ne(staffSessions.id, here))),
    db
      .update(staffSessions)
      .set({ twoStepAt: null, setup: null, expiresAt: new Date(now.getTime() + UNFINISHED_SECONDS * 1000) })
      .where(eq(staffSessions.id, here)),
  ]);
}
