import "server-only";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { staff, staffLog, staffSessions } from "@/db/schema";

/**
 * Sign-in for the backend. We make up every password, long and random, so a fast hash is enough:
 * there is nothing to guess. The slow kind made for passwords people choose would not fit in the
 * processing time that Cloudflare's free plan allows.
 */
export type StaffMember = Pick<
  typeof staff.$inferSelect,
  "id" | "name" | "username" | "role"
>;
const member = { id: staff.id, name: staff.name, username: staff.username, role: staff.role };

export const OWNER_ID = 1;
export const SESSION_SECONDS = 14 * 24 * 60 * 60;
const SHORTEST_OWNER_PASSWORD = 16;

/** The owner's password from the settings, or null if it is missing or too short to be safe. */
export function ownerPassword(): string | null {
  const password = process.env.OWNER_PASSWORD ?? "";
  return password.length >= SHORTEST_OWNER_PASSWORD ? password : null;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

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
  const expected =
    person?.id === OWNER_ID ? sha256(owner) : Buffer.from(person?.passwordHash ?? "", "hex");
  const given = sha256(password);
  if (!person || expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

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

/** Makes a login and returns its password, which is never shown again. Null if the name is taken. */
export async function addStaff(
  db: Db,
  person: Pick<StaffMember, "name" | "username" | "role">,
): Promise<string | null> {
  const password = newPassword();
  const added = await db
    .insert(staff)
    .values({ ...person, passwordHash: sha256(password).toString("hex") })
    // A login that was removed can be given out again.
    .onConflictDoUpdate({
      target: staff.username,
      set: {
        name: person.name,
        role: person.role,
        passwordHash: sha256(password).toString("hex"),
        active: true,
      },
      setWhere: eq(staff.active, false),
    })
    .returning({ id: staff.id });
  return added.length > 0 ? password : null;
}

/** Gives someone a new password and signs them out. The owner's is changed in Cloudflare. */
export async function resetPassword(db: Db, id: number): Promise<string | null> {
  const password = newPassword();
  const [changed] = await db.batch([
    db
      .update(staff)
      .set({ passwordHash: sha256(password).toString("hex") })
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
