import "server-only";
import {
  createHash,
  createHmac,
  pbkdf2Sync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, gte, isNull, lt, ne, notExists, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { ownMailboxes, shifts, staff, staffGroups, staffLog, staffSessions, staffTwoStep, team } from "@/db/schema";
import { ALL_PERMISSIONS, complete, type Permission } from "@/lib/permissions";
import { dayStart, startShift } from "@/lib/team";
import { isFirst } from "@/lib/place";

/**
 * Sign-in for the backend. A password we make up is long and random, so a fast hash is enough:
 * there is nothing to guess. A password a manager types gets a salt and a slow hash, as slow as
 * the processing time on Cloudflare's free plan allows.
 */
export type StaffMember = {
  id: number;
  /** The person who clocked in, on a login that people share. Everything they do is saved under it. */
  name: string;
  username: string;
  groupId: number | null;
  /** The name of their group. */
  group: string;
  can: Permission[];
  /** Their group works with the big, step-by-step screens. It changes nothing they may do. */
  simple: boolean;
  /** The largest discount code they can make, in percent, or null for no limit of their own. */
  codeLimit: number | null;
  /** What the owner keeps out of their group's menu, see `readMenu`. Null means as we suggest. */
  tucked: string[] | null;
  /** Signs in with a code from an authenticator app too. Always so for the owner. */
  twoStep: boolean;
  /** The shift of the person who clocked in on this device. Only in simple mode. */
  shiftId?: number;
  /** That person's number in the team. */
  personId?: number;
  /** Signs in at the first property, and is at this one for a while. */
  visits: boolean;
  /** May add other properties and open them. */
  director: boolean;
};
const member = {
  id: staff.id,
  name: staff.name,
  username: staff.username,
  groupId: staff.groupId,
  group: staffGroups.name,
  can: staffGroups.can,
  simple: staffGroups.simple,
  codeLimit: staffGroups.codeLimit,
  tucked: staffGroups.tucked,
  twoStep: staffGroups.twoStep,
  visits: staff.visits,
};

export const OWNER_ID = 1;

/** Visitors count as having done it: they are only let in with their login at the first property. */
const needsCode = (row: { id: number; twoStep: boolean | null; visits: boolean }) =>
  row.id === OWNER_ID || row.visits || !!row.twoStep;

/** The owner can do everything and is in no group. Anyone else without a group can do nothing. */
function withAccess(
  row: Omit<StaffMember, "group" | "can" | "simple" | "twoStep" | "director"> & {
    group: string | null;
    can: string[] | null;
    simple: boolean | null;
    twoStep: boolean | null;
  },
): StaffMember {
  if (row.id === OWNER_ID) {
    return { ...row, group: "Owner", can: complete(ALL_PERMISSIONS), simple: false, codeLimit: null, tucked: null, twoStep: true, visits: !isFirst(), director: true };
  }
  const all = complete(row.can ?? []);
  // People share the devices in simple mode, so salaries never show there.
  const can = row.simple ? all.filter((p) => p !== "salaries") : all;
  return { ...row, group: row.group ?? "No group", can, simple: row.simple ?? false, twoStep: needsCode(row), director: !!row.can?.includes("properties") };
}

/** Only for people and groups that can do no more than they can themselves. */
export const mayManage = (who: StaffMember, other: Pick<Group, "can" | "codeLimit" | "twoStep">) =>
  who.id === OWNER_ID ||
  // Or a login with only a password could take over one that is safer.
  ((who.twoStep || !other.twoStep) &&
    other.can.every((p) => who.can.includes(p)) &&
    (!other.can.includes("discounts") || mayGiveCode(who, other.codeLimit ?? LARGEST_CODE)));

/** No code takes off more than this, whoever makes it. */
export const LARGEST_CODE = 90;

/** Whether this person may make, change or bring back a code with this percentage. */
export const mayGiveCode = (who: StaffMember, percent: number) =>
  percent <= (who.codeLimit ?? LARGEST_CODE);

export const SESSION_SECONDS = 14 * 24 * 60 * 60;
/** How long a browser may take for the second step, also to get the app first. */
export const UNFINISHED_SECONDS = 30 * 60;
const SHORTEST_OWNER_PASSWORD = 16;
export const SHORTEST_PASSWORD = 10;
export const LONGEST_PASSWORD = 100;
const ROUNDS = 20_000;

/** The owner's password from the settings, or null if it is missing or too short to be safe. */
export function ownerPassword(): string | null {
  const password = process.env.OWNER_PASSWORD ?? "";
  return password.length >= SHORTEST_OWNER_PASSWORD ? password : null;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

const slow = (password: string, salt: string, rounds: number) =>
  pbkdf2Sync(password, Buffer.from(salt, "hex"), rounds, 32, "sha256");

/** What we keep of a typed password: "pbkdf2$rounds$salt$hash". */
function hashTyped(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `pbkdf2$${ROUNDS}$${salt}$${slow(password, salt, ROUNDS).toString("hex")}`;
}

function matches(password: string, kept: string | null): boolean {
  if (!kept) return false;
  const [kind, rounds, salt, hash] = kept.split("$");
  const typed = kind === "pbkdf2";
  const expected = Buffer.from(typed ? hash : kept, "hex");
  const given = typed ? slow(password, salt, Number(rounds)) : sha256(password);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Changing the owner's password signs everyone out, because the hash depends on it. */
export const sessionId = (token: string) =>
  createHmac("sha256", ownerPassword() ?? "")
    .update(token)
    .digest("hex");

/**
 * Returns what the browser should keep, or null if the login is wrong. For someone who needs a code
 * from their app too, it opens nothing until `letIn` in `two-step.ts`.
 */
export async function signIn(
  db: Db,
  username: string,
  password: string,
  now = new Date(),
): Promise<string | null> {
  const owner = ownerPassword();
  if (!owner) return null;
  const [person] = await db
    .select({ ...member, passwordHash: staff.passwordHash })
    .from(staff)
    .leftJoin(staffGroups, eq(staffGroups.id, staff.groupId))
    .where(and(eq(staff.username, username.trim().toLowerCase()), eq(staff.active, true)));
  // Visitors sign in at the first property.
  if (!person || person.visits) return null;
  const kept = person.id === OWNER_ID ? sha256(owner).toString("hex") : person.passwordHash;
  if (!matches(password, kept)) return null;

  const token = randomBytes(32).toString("base64url");
  await db.batch([
    db.delete(staffSessions).where(lt(staffSessions.expiresAt, now)),
    db.insert(staffSessions).values({
      id: sessionId(token),
      staffId: person.id,
      expiresAt: new Date(now.getTime() + (needsCode(person) ? UNFINISHED_SECONDS : SESSION_SECONDS) * 1000),
    }),
  ]);
  return token;
}

/** Who works in this browser. Null for someone who still has to type a code from their app. */
export async function whoIs(db: Db, token: string | undefined, now = new Date()) {
  const found = await readSession(db, token, now);
  return found?.waits ? null : (found?.who ?? null);
}

/** Who gave the right password in this browser, and still has to do the second step. */
export async function whoWaits(db: Db, token: string | undefined, now = new Date()) {
  const found = await readSession(db, token, now);
  return found?.waits ? found.who : null;
}

async function readSession(
  db: Db,
  token: string | undefined,
  now: Date,
): Promise<{ who: StaffMember; waits: boolean } | null> {
  if (!token || !ownerPassword()) return null;
  const [person] = await db
    .select({ ...member, shiftId: shifts.id, clockedIn: team.name, personId: team.id, twoStepAt: staffSessions.twoStepAt })
    .from(staffSessions)
    .innerJoin(staff, eq(staff.id, staffSessions.staffId))
    .leftJoin(staffGroups, eq(staffGroups.id, staff.groupId))
    // Nobody is clocked in once the shift ended, a new day began or the person left.
    .leftJoin(
      shifts,
      and(
        eq(shifts.id, staffSessions.shiftId),
        isNull(shifts.endedAt),
        gte(shifts.startedAt, dayStart(now)),
      ),
    )
    .leftJoin(team, and(eq(team.id, shifts.personId), eq(team.active, true)))
    .where(
      and(
        eq(staffSessions.id, sessionId(token)),
        gt(staffSessions.expiresAt, now),
        eq(staff.active, true),
      ),
    );
  if (!person) return null;
  const { shiftId, clockedIn, personId, twoStepAt, ...login } = person;
  // `login.visits`, not `who.visits`: that one also says so of the owner's own login at the first property.
  const waits = needsCode(login) && !login.visits && !twoStepAt;
  const who = withAccess(login);
  return {
    who:
      who.simple && shiftId && clockedIn && personId
        ? { ...who, name: clockedIn, shiftId, personId }
        : who,
    waits,
  };
}

/** Puts this browser in the hands of someone from the team. False if they don't work here. */
export async function clockIn(db: Db, token: string, personId: number, now = new Date()) {
  const shiftId = await startShift(db, personId, now);
  if (!shiftId) return false;
  await db.update(staffSessions).set({ shiftId }).where(eq(staffSessions.id, sessionId(token)));
  return true;
}

export async function signOut(db: Db, token: string): Promise<void> {
  await db.delete(staffSessions).where(eq(staffSessions.id, sessionId(token)));
}

/** Twenty letters and digits, in groups so they can be read out or typed. */
function newPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("");
  return [group(), group(), group(), group()].join("-");
}

export async function listStaff(db: Db): Promise<StaffMember[]> {
  const people = await db
    .select(member)
    .from(staff)
    .leftJoin(staffGroups, eq(staffGroups.id, staff.groupId))
    .where(eq(staff.active, true))
    .orderBy(staff.id);
  return people.map(withAccess);
}

export const readStaffMember = async (db: Db, id: number): Promise<StaffMember | null> =>
  (await listStaff(db)).find((p) => p.id === id) ?? null;

/** The typed password, or one we make up when nothing was typed, and what to keep of it. */
function choose(typed?: string): { password: string; passwordHash: string } {
  if (typed) return { password: typed, passwordHash: hashTyped(typed) };
  const password = newPassword();
  return { password, passwordHash: sha256(password).toString("hex") };
}

/** Makes a login and returns its password, which is never shown again. Null if the name is taken. */
export async function addStaff(
  db: Db,
  person: { name: string; username: string; groupId: number },
  typed?: string,
): Promise<string | null> {
  const { password, passwordHash } = choose(typed);
  const added = await db
    .insert(staff)
    .values({ ...person, passwordHash })
    // A login that was removed can be given out again.
    .onConflictDoUpdate({
      target: staff.username,
      set: {
        name: person.name,
        groupId: person.groupId,
        passwordHash,
        active: true,
        visits: false,
      },
      setWhere: eq(staff.active, false),
    })
    .returning({ id: staff.id });
  return added.length > 0 ? password : null;
}

/**
 * Gives someone a new password and signs them out. Their own mailbox is taken off, so that whoever
 * knows the new password can't read their email. The owner's password is changed in Cloudflare.
 */
export async function resetPassword(db: Db, id: number, typed?: string): Promise<string | null> {
  const { password, passwordHash } = choose(typed);
  const [changed] = await db.batch([
    db
      .update(staff)
      .set({ passwordHash })
      .where(and(eq(staff.id, id), eq(staff.active, true), ne(staff.id, OWNER_ID)))
      .returning({ id: staff.id }),
    db.delete(staffSessions).where(and(eq(staffSessions.staffId, id), ne(staffSessions.staffId, OWNER_ID))),
    db.delete(ownMailboxes).where(and(eq(ownMailboxes.staffId, id), ne(ownMailboxes.staffId, OWNER_ID))),
  ]);
  return changed.length > 0 ? password : null;
}

export async function removeStaff(db: Db, id: number): Promise<void> {
  if (id === OWNER_ID) return;
  await db.batch([
    db.update(staff).set({ active: false, passwordHash: null, groupId: null }).where(eq(staff.id, id)),
    db.delete(staffSessions).where(eq(staffSessions.staffId, id)),
    db.delete(staffTwoStep).where(eq(staffTwoStep.staffId, id)),
    db.delete(ownMailboxes).where(eq(ownMailboxes.staffId, id)),
  ]);
}

export async function moveToGroup(db: Db, id: number, groupId: number): Promise<void> {
  await db
    .update(staff)
    .set({ groupId })
    .where(and(eq(staff.id, id), ne(staff.id, OWNER_ID)));
}

// ---------------------------------------------------------------- groups

export type Group = {
  id: number;
  name: string;
  can: Permission[];
  simple: boolean;
  codeLimit: number | null;
  tucked?: string[] | null;
  twoStep?: boolean;
};

export async function readGroups(db: Db): Promise<Group[]> {
  const groups = await db.select().from(staffGroups).orderBy(staffGroups.id);
  return groups.map((group) => ({ ...group, can: complete(group.can) }));
}

/** Returns the group's number, or null if the name is taken or the group is gone. */
export async function writeGroup(
  db: Db,
  id: number | null,
  group: Omit<Group, "id">,
): Promise<number | null> {
  const same = (await readGroups(db)).find(
    (g) => g.id !== id && g.name.toLowerCase() === group.name.toLowerCase(),
  );
  if (same) return null;
  const [saved] = id
    ? await db.update(staffGroups).set(group).where(eq(staffGroups.id, id)).returning()
    : await db.insert(staffGroups).values(group).onConflictDoNothing().returning();
  return saved?.id ?? null;
}

/** Returns its name, or null if someone is still in it. */
export async function removeGroup(db: Db, id: number): Promise<string | null> {
  const members = db.select({ id: staff.id }).from(staff).where(eq(staff.groupId, id));
  const [gone] = await db
    .delete(staffGroups)
    .where(and(eq(staffGroups.id, id), notExists(members)))
    .returning();
  return gone?.name ?? null;
}

export async function log(db: Db, who: StaffMember, what: string): Promise<void> {
  await db.insert(staffLog).values({ at: new Date(), who: `${who.name} (${who.username})`, what });
}

/** Everything staff did with one booking, the latest first. They all name its reference. */
export const readLogOf = (db: Db, reference: string) =>
  db
    .select()
    .from(staffLog)
    .where(sql`instr(${staffLog.what}, ${reference}) > 0`)
    .orderBy(desc(staffLog.id))
    .limit(50);
