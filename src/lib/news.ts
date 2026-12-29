import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  bookings,
  guestEmails,
  guests,
  hotelSignups,
  mailingEmails,
  mailings,
  newsList,
} from "@/db/schema";
import { site } from "@/content/site";
import { formatDay, todayInSriLanka } from "./dates";
import { sendEmail, type Email, type EmailSettings } from "./email";
import { HOTEL } from "./hotel";
import { readSettings } from "./hotel-settings";
import { testMark, write } from "./letter";
import { readOffer, type Offer } from "./offers";

export type Audience = typeof mailings.$inferSelect["audience"];

// ---------------------------------------------------------------- who wants news

const newKey = () => crypto.randomUUID().replaceAll("-", "");

/** Someone said yes, on their booking page or to our staff. This also undoes an earlier no. */
export async function agree(db: Db, email: string, how: string, now = new Date()): Promise<void> {
  await db
    .insert(newsList)
    .values({ email, key: newKey(), agreedAt: now, how })
    .onConflictDoUpdate({
      target: newsList.email,
      set: { agreedAt: now, how, stoppedAt: null },
    });
}

export async function stopNews(db: Db, email: string, now = new Date()): Promise<void> {
  await db
    .insert(newsList)
    .values({ email, key: newKey(), how: "Said no", stoppedAt: now })
    .onConflictDoUpdate({ target: newsList.email, set: { stoppedAt: now } });
}

/** From the link in an email. False if there is no such link. */
export async function stopByKey(db: Db, key: string, now = new Date()): Promise<boolean> {
  const stopped = await db
    .update(newsList)
    .set({ stoppedAt: sql`coalesce(${newsList.stoppedAt}, ${now.getTime()})` })
    .where(eq(newsList.key, key))
    .returning({ email: newsList.email });
  return stopped.length > 0;
}

export async function readByKey(db: Db, key: string) {
  const [row] = await db.select().from(newsList).where(eq(newsList.key, key));
  return row ?? null;
}

export async function readNews(db: Db, email: string | null) {
  if (!email) return null;
  const [row] = await db.select().from(newsList).where(eq(newsList.email, email));
  return row ?? null;
}

/** Of these emails, the ones that agreed and have not stopped, with the key for their link. */
export async function activeKeys(db: Db, emails: string[]): Promise<Map<string, string>> {
  const rows = await db
    .select({ email: newsList.email, key: newsList.key })
    .from(newsList)
    .where(
      and(
        inArray(newsList.email, emails),
        sql`${newsList.agreedAt} is not null`,
        isNull(newsList.stoppedAt),
      ),
    );
  return new Map(rows.map((row) => [row.email, row.key]));
}

// ---------------------------------------------------------------- mailings

const agreed = sql`select ${newsList.email} as email from ${newsList}
  where ${newsList.agreedAt} is not null and ${newsList.stoppedAt} is null`;

/** The emails of an audience, as a query. Nobody who stopped is ever in it. */
const PEOPLE = {
  agreed,
  returning: sql`${agreed} and ${newsList.email} in (
    select lower(${bookings.email}) from ${bookings} where ${bookings.leftAt} is not null
    union select ${guests.email} from ${guests} inner join ${bookings}
      on ${bookings.guestId} = ${guests.id} and ${bookings.leftAt} is not null
      where ${guests.email} is not null
    union select ${guestEmails.email} from ${guestEmails} inner join ${bookings}
      on ${bookings.guestId} = ${guestEmails.guestId} and ${bookings.leftAt} is not null)`,
  opening: sql`select ${hotelSignups.email} as email from ${hotelSignups}
    where ${hotelSignups.email} not in (
      select ${newsList.email} from ${newsList} where ${newsList.stoppedAt} is not null)`,
} satisfies Record<Audience, unknown>;

export async function countAudiences(db: Db): Promise<Record<Audience, number>> {
  const [row] = await db.all<Record<Audience, number>>(
    sql`select (select count(*) from (${PEOPLE.agreed})) as agreed,
      (select count(*) from (${PEOPLE.returning})) as "returning",
      (select count(*) from (${PEOPLE.opening})) as opening`,
  );
  return row;
}

export type NewMailing = Pick<
  typeof mailings.$inferInsert,
  "audience" | "subject" | "body" | "offerCode" | "who"
>;

/**
 * Saves a mailing and the list of people it goes to. They get it over the next minutes, or days
 * for a long list. Returns how many people there are.
 */
export async function startMailing(db: Db, mailing: NewMailing, now = new Date()): Promise<number> {
  // For someone who only asked for news of the opening, there is no link to stop yet.
  if (mailing.audience === "opening") {
    await db
      .insert(newsList)
      .select(
        sql`select email, lower(hex(randomblob(16))), null, 'Asked for news of the opening', null
          from (${PEOPLE.opening}) where true`,
      )
      .onConflictDoNothing();
  }
  const [{ id }] = await db
    .insert(mailings)
    .values({ ...mailing, at: now })
    .returning({ id: mailings.id });
  const people = await db
    .insert(mailingEmails)
    .select(sql`select ${id}, email, null, null, null from (${PEOPLE[mailing.audience]})`)
    .returning({ email: mailingEmails.email });
  return people.length;
}

export async function stopMailing(db: Db, id: number, now = new Date()): Promise<void> {
  await db
    .update(mailings)
    .set({ stoppedAt: now })
    .where(and(eq(mailings.id, id), isNull(mailings.stoppedAt)));
}

export const readMailings = (db: Db) =>
  db
    .select({
      mailing: mailings,
      people: sql<number>`count(${mailingEmails.email})`,
      sent: sql<number>`count(${mailingEmails.sentAt})`,
      failed: sql<number>`count(case when ${mailingEmails.triedAt} is not null then ${mailingEmails.error} end)`,
      waiting: sql<number>`count(case when ${mailingEmails.triedAt} is null then ${mailingEmails.email} end)`,
    })
    .from(mailings)
    .leftJoin(mailingEmails, eq(mailingEmails.mailingId, mailings.id))
    .groupBy(mailings.id)
    .orderBy(desc(mailings.id))
    .limit(20);

export function newsEmail(
  mailing: Pick<NewMailing, "subject" | "body">,
  offer: Offer | null,
  to: string,
  url: string,
  key: string,
): Email {
  const stop = `${url}/news/${key}`;
  const last = offer?.until
    ? `, if you book by ${formatDay(offer.until, { day: "numeric", month: "long", year: "numeric" })}`
    : "";
  return {
    to: [to],
    replyTo: site.email,
    subject: `${testMark()}${mailing.subject}`,
    // Mail programs show their own button to stop, which posts to this address.
    headers: {
      "List-Unsubscribe": `<${stop}/stop>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    ...write({
      title: mailing.subject,
      intro: "",
      more: offer
        ? `${mailing.body}\n\nThe code ${offer.code} takes ${offer.percent}% off your room${last}.`
        : mailing.body,
      facts: [],
      link: offer
        ? ["Choose your dates", `${url}/reserve/hotel?offer=${offer.code}`]
        : ["See the hotel", `${url}/hotel`],
      end: `${site.name}, ${site.address}`,
      stop,
    }),
  };
}

/** How many leave at once. Cloudflare's free plan allows 50 requests each time. */
const AT_ONCE = 10;
const IS_PASSING = /\((429|5\d\d)\)$|could not be reached/;

/**
 * Sends the next few emails of the oldest mailing that is not finished, up to the day's limit, so
 * booking emails always have room.
 */
export async function sendNews(
  db: Db,
  settings: EmailSettings,
  url: string,
  now = new Date(),
): Promise<number> {
  const { newsPerDay } = await readSettings(db);
  // Resend counts its days in UTC.
  const midnight = new Date(now.toISOString().slice(0, 10));
  const [{ today }] = await db
    .select({ today: sql<number>`count(*)` })
    .from(mailingEmails)
    .where(gte(mailingEmails.triedAt, midnight));
  const room = Math.min(AT_ONCE, newsPerDay - today);
  if (room <= 0) return 0;

  const [next] = await db
    .select({ mailing: mailings })
    .from(mailings)
    .innerJoin(
      mailingEmails,
      and(eq(mailingEmails.mailingId, mailings.id), isNull(mailingEmails.triedAt)),
    )
    .where(isNull(mailings.stoppedAt))
    .orderBy(asc(mailings.id))
    .limit(1);
  if (!next) return 0;
  const { mailing } = next;
  const ofThis = eq(mailingEmails.mailingId, mailing.id);
  // Taken in one step, so two of these at the same time never write to the same person.
  const mine = await db
    .update(mailingEmails)
    .set({ triedAt: now })
    .where(
      and(
        ofThis,
        isNull(mailingEmails.triedAt),
        sql`${mailingEmails.email} in (select ${mailingEmails.email} from ${mailingEmails}
          where ${ofThis} and ${isNull(mailingEmails.triedAt)} order by ${mailingEmails.email} limit ${room})`,
      ),
    )
    .returning({ email: mailingEmails.email });
  if (mine.length === 0) return 0;

  const [people, offer] = await Promise.all([
    db
      .select()
      .from(newsList)
      .where(inArray(newsList.email, mine.map((m) => m.email))),
    readOffer(db, HOTEL, mailing.offerCode, todayInSriLanka(now)),
  ]);
  const results = await Promise.all(
    mine.map(async ({ email }) => {
      const person = people.find((p) => p.email === email);
      // They may have stopped since the mailing began.
      const allowed = person && !person.stoppedAt && (person.agreedAt || mailing.audience === "opening");
      const error = allowed
        ? await sendEmail(
            settings,
            newsEmail(mailing, offer, email, url, person.key),
            `news-${mailing.id}-${person.key}`,
          )
        : "Stopped news emails";
      return { email, error };
    }),
  );
  const note = (r: (typeof results)[number]) =>
    db
      .update(mailingEmails)
      .set(
        r.error
          ? // When Resend is busy or down, they are next in line again. Resend's key prevents doubles.
            { error: r.error, ...(IS_PASSING.test(r.error) ? { triedAt: null } : {}) }
          : { sentAt: now, error: null },
      )
      .where(and(ofThis, eq(mailingEmails.email, r.email)));
  const [first, ...rest] = results.map(note);
  await db.batch([first, ...rest]);
  return results.filter((r) => !r.error).length;
}
