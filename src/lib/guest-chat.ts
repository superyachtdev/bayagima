import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, chatTries, chatVisits, conversations } from "@/db/schema";
import { readGroup, type Booking } from "./bookings";
import { writeAsVisitor } from "./inbox";

/**
 * The chat behind "Message us" on the website. Anyone can ask a question with their name and email.
 * A guest shows that they have a booking with its
 * email and reference, and gets the chat and nothing else. The id of a booking opens its page,
 * where one can cancel, so it never reaches the browser from here.
 */

/** After this many wrong tries, a visitor waits. */
export const MOST_TRIES = 5;
export const WAIT_MINUTES = 15;
export const VISIT_SECONDS = 24 * 3600;
/** A question stays open for longer, as there is nothing of a booking in it. */
export const QUESTION_SECONDS = 7 * 24 * 3600;

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** One home or phone has billions of IPv6 addresses, which share their first half. */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [start, end = ""] = ip.toLowerCase().split("::");
  const [a, b] = [start, end].map((part) => part.split(":").filter(Boolean));
  const gap = ip.includes("::") ? Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0") : [];
  return [...a, ...gap, ...b].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** Counts the try before looking, so that many at the same moment don't get past the limit. */
async function countTry(db: Db, visitor: string, now: Date): Promise<number> {
  const isOver = sql`${chatTries.at} <= ${now.getTime() - WAIT_MINUTES * 60_000}`;
  const [{ tries }] = await db
    .insert(chatTries)
    .values({ visitor, tries: 1, at: now })
    .onConflictDoUpdate({
      target: chatTries.visitor,
      set: {
        tries: sql`case when ${isOver} then 1 else ${chatTries.tries} + 1 end`,
        // Trying on while locked out does not make the wait longer.
        at: sql`case when ${isOver} or ${chatTries.tries} < ${MOST_TRIES} then ${now.getTime()} else ${chatTries.at} end`,
      },
    })
    .returning({ tries: chatTries.tries });
  return tries;
}

/** The booking whose page has the chat: of rooms booked together, the first that stands. */
async function chatOf(db: Db, b: Booking): Promise<Booking> {
  const first = (await readGroup(db, b.id)).find((o) => o.status === "confirmed");
  const same = first && first.email.trim().toLowerCase() === b.email.trim().toLowerCase();
  return same ? first : b;
}

/** Opens the chat of a booking that stands. Never says which of the two was wrong. */
export async function openChat(
  db: Db,
  typed: { email: string; reference: string },
  ip: string,
  now = new Date(),
): Promise<"wrong" | "locked" | { token: string }> {
  const visitor = hash(networkOf(ip));
  const tries = await countTry(db, visitor, now);
  if (tries > MOST_TRIES) return "locked";

  const email = typed.email.trim().toLowerCase();
  const reference = typed.reference.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const [found] =
    email && reference
      ? await db
          .select()
          .from(bookings)
          .where(
            and(
              eq(bookings.reference, reference),
              sql`lower(trim(${bookings.email})) = ${email}`,
              eq(bookings.status, "confirmed"),
            ),
          )
      : [];
  if (!found) return tries === MOST_TRIES ? "locked" : "wrong";

  const token = randomBytes(32).toString("base64url");
  await db.batch([
    db.insert(chatVisits).values({
      id: hash(token),
      bookingId: (await chatOf(db, found)).id,
      expiresAt: new Date(now.getTime() + VISIT_SECONDS * 1000),
    }),
    // Only this try is taken back. Else someone with a booking could guess at others without end.
    db
      .update(chatTries)
      .set({ tries: sql`${chatTries.tries} - 1` })
      .where(eq(chatTries.visitor, visitor)),
  ]);
  return { token };
}

/** Starts the chat of someone without a booking. Only so many in a while, like the wrong tries. */
export async function askQuestion(
  db: Db,
  asked: { name: string; email: string; text: string },
  ip: string,
  now = new Date(),
): Promise<"locked" | { token: string; address: string }> {
  if ((await countTry(db, hash(`question ${networkOf(ip)}`), now)) > MOST_TRIES) return "locked";
  const token = randomBytes(32).toString("base64url");
  const address = hash(token);
  await writeAsVisitor(
    db,
    { address, name: asked.name.replace(/\s+/g, " ").trim(), email: asked.email.trim().toLowerCase() },
    asked.text,
    now,
  );
  return { token, address };
}

/** The question that this browser asked. */
export async function readQuestion(db: Db, token: string | undefined, now = new Date()) {
  if (!token) return null;
  const [found] = await db
    .select({ address: conversations.address, name: conversations.name, email: conversations.email })
    .from(conversations)
    .where(
      and(
        eq(conversations.channel, "visitor"),
        eq(conversations.address, hash(token)),
        gt(conversations.at, new Date(now.getTime() - QUESTION_SECONDS * 1000)),
      ),
    );
  return found ?? null;
}

/** The booking this browser may chat about, while it stands. */
export async function readVisit(db: Db, token: string | undefined, now = new Date()) {
  if (!token) return null;
  const [found] = await db
    .select({ id: bookings.id, reference: bookings.reference })
    .from(chatVisits)
    .innerJoin(bookings, eq(bookings.id, chatVisits.bookingId))
    .where(
      and(
        eq(chatVisits.id, hash(token)),
        gt(chatVisits.expiresAt, now),
        eq(bookings.status, "confirmed"),
      ),
    );
  return found ?? null;
}

export const leaveChat = (db: Db, token: string) =>
  db.delete(chatVisits).where(eq(chatVisits.id, hash(token)));

/** For the clock. */
export const dropOldChats = (db: Db, now = new Date()) =>
  db.batch([
    db.delete(chatVisits).where(lte(chatVisits.expiresAt, now)),
    db.delete(chatTries).where(lte(chatTries.at, new Date(now.getTime() - WAIT_MINUTES * 60_000))),
  ]);
