import "server-only";
import {
  createHash,
  createHmac,
  pbkdf2Sync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { staff, staffLog, staffSessions } from "@/db/schema";

/**
 * Sign-in for the backend. A password we make up is long and random, so a fast hash is enough:
 * there is nothing to guess. A password a manager types gets a salt and a slow hash, as slow as
 * the processing time on Cloudflare's free plan allows.
 */
export type StaffMember = Pick<
  typeof staff.$inferSelect,
  "id" | "name" | "username" | "role"
>;
const member = { id: staff.id, name: staff.name, username: staff.username, role: staff.role };

export const OWNER_ID = 1;
export const SESSION_SECONDS = 14 * 24 * 60 * 60;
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
const sessionId = (token: string) =>
  createHmac("sha256", ownerPassword() ?? "")
    .update(token)
    .digest("hex");

/** Returns what the browser should keep, or null if the login is wrong. */
export async function signIn(
  db: Db,
  username: string,
  password: string,
  now = new Date(),
): Promise<string | null> {
  const owner = ownerPassword();
  if (!owner) return null;
  const [person] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.username, username.trim().toLowerCase()), eq(staff.active, true)));
  if (!person) return null;
  const kept = person.id === OWNER_ID ? sha256(owner).toString("hex") : person.passwordHash;
  if (!matches(password, kept)) return null;

  const token = randomBytes(32).toString("base64url");
  await db.batch([
    db.delete(staffSessions).where(lt(staffSessions.expiresAt, now)),
    db.insert(staffSessions).values({
      id: sessionId(token),
      staffId: person.id,
      expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000),
    }),
  ]);
  return token;
}

export async function whoIs(
  db: Db,
  token: string | undefined,
  now = new Date(),
): Promise<StaffMember | null> {
  if (!token || !ownerPassword()) return null;
  const [person] = await db
    .select(member)
    .from(staffSessions)
    .innerJoin(staff, eq(staff.id, staffSessions.staffId))
    .where(
      and(
        eq(staffSessions.id, sessionId(token)),
        gt(staffSessions.expiresAt, now),
        eq(staff.active, true),
      ),
    );
  return person ?? null;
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

export const listStaff = (db: Db) =>
  db.select(member).from(staff).where(eq(staff.active, true)).orderBy(staff.id);

/** The typed password, or one we make up when nothing was typed, and what to keep of it. */
function choose(typed?: string): { password: string; passwordHash: string } {
  if (typed) return { password: typed, passwordHash: hashTyped(typed) };
  const password = newPassword();
  return { password, passwordHash: sha256(password).toString("hex") };
}

/** Makes a login and returns its password, which is never shown again. Null if the name is taken. */
export async function addStaff(
  db: Db,
  person: Pick<StaffMember, "name" | "username" | "role">,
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
        role: person.role,
        passwordHash,
        active: true,
      },
      setWhere: eq(staff.active, false),
    })
    .returning({ id: staff.id });
  return added.length > 0 ? password : null;
}

/** Gives someone a new password and signs them out. The owner's is changed in Cloudflare. */
export async function resetPassword(db: Db, id: number, typed?: string): Promise<string | null> {
  const { password, passwordHash } = choose(typed);
  const [changed] = await db.batch([
    db
      .update(staff)
      .set({ passwordHash })
      .where(and(eq(staff.id, id), eq(staff.active, true), ne(staff.id, OWNER_ID)))
      .returning({ id: staff.id }),
    db.delete(staffSessions).where(and(eq(staffSessions.staffId, id), ne(staffSessions.staffId, OWNER_ID))),
  ]);
  return changed.length > 0 ? password : null;
}

export async function removeStaff(db: Db, id: number): Promise<void> {
  if (id === OWNER_ID) return;
  await db.batch([
    db.update(staff).set({ active: false, passwordHash: null }).where(eq(staff.id, id)),
    db.delete(staffSessions).where(eq(staffSessions.staffId, id)),
  ]);
}

export async function log(db: Db, who: StaffMember, what: string): Promise<void> {
  await db.insert(staffLog).values({ at: new Date(), who: `${who.name} (${who.username})`, what });
}
