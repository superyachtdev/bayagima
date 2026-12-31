import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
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
import { inWords, matches, type GuestFilter } from "./guest-filter";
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

const newest = (kind: Audience, days: number) => sql`${newsList.email} not in (
  select ${mailingEmails.email} from ${mailingEmails} inner join ${mailings}
  on ${mailings.id} = ${mailingEmails.mailingId} and ${mailings.audience} = ${kind}
  and ${mailings.at} > unixepoch() * 1000 - ${days * 24 * 3600_000})`;
/** Those of the agreed emails that belong to certain guests. */
const ofGuests = (which: SQL) => sql`${agreed} and ${newsList.email} in (
  select ${guests.email} from ${guests} where ${guests.email} is not null and ${which}
  union select ${guestEmails.email} from ${guestEmails} inner join ${guests}
    on ${guests.id} = ${guestEmails.guestId} where ${which})`;
type Listed = "agreed" | "returning" | "opening";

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
} satisfies Record<Listed, SQL>;

export async function countAudiences(db: Db): Promise<Record<Listed, number>> {
  const [row] = await db.all<Record<Listed, number>>(
    sql`select (select count(*) from (${PEOPLE.agreed})) as agreed,
      (select count(*) from (${PEOPLE.returning})) as "returning",
      (select count(*) from (${PEOPLE.opening})) as opening`,
  );
  return row;
}

/** Guests of a filter who agreed to news. */
export async function countChosen(db: Db, filter: GuestFilter): Promise<number> {
  const which = matches(filter);
  if (!which) return 0;
  const [row] = await db.all<{ count: number }>(sql`select count(*) as count from (${ofGuests(which)})`);
  return row.count;
}

export type NewMailing = Pick<
  typeof mailings.$inferInsert,
  "subject" | "body" | "offerCode" | "who"
> & { audience: Listed | "chosen" };

/**
 * Saves a mailing and the list of people it goes to. They get it over the next minutes, or days
 * for a long list. Returns how many people there are.
 */
export async function startMailing(
  db: Db,
  mailing: NewMailing,
  now = new Date(),
  filter: GuestFilter = {},
): Promise<number> {
  const which = matches(filter);
  // Without a filter this would be everyone.
  if (mailing.audience === "chosen" && !which) return 0;
  const people = mailing.audience === "chosen" ? ofGuests(which!) : PEOPLE[mailing.audience];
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
    .values({ ...mailing, at: now, about: which ? inWords(filter) : "" })
    .returning({ id: mailings.id });
  const added = await db
    .insert(mailingEmails)
    .select(sql`select ${id}, email, null, null, null, null from (${people})`)
    .returning({ email: mailingEmails.email });
  return added.length;
}

/**
 * The emails that go by themselves: on a birthday, and when someone has not been here for long.
 * Only to guests who agreed to news. Each month has one mailing of each kind, so that they show up
 * with the others, and nobody gets the same kind twice in ten months. For the clock.
 */
export async function planOwnMailings(db: Db, now = new Date()): Promise<void> {
  const s = await readSettings(db);
  const today = todayInSriLanka(now);
  const feb29 = today.endsWith("-02-28") ? "02-29" : "";
  const kinds = [
    s.mailBirthday && {
      audience: "birthday" as const,
      subject: `Happy birthday from ${site.name}`,
      body: s.birthdayText,
      offerCode: s.birthdayOffer,
      which: sql`${guests.birthday} in (${today.slice(5)}, ${feb29}) and ${guests.birthday} <> ''`,
    },
    s.mailMissed && {
      audience: "missed" as const,
      subject: `Come back to ${site.name}`,
      body: s.missedText,
      offerCode: s.missedOffer,
      // Not everyone who ever came: only those whose time came up in the last month.
      which: and(
        matches({ away: s.missedMonths }),
        sql`(select max(${bookings.endsOn}) from ${bookings} where ${bookings.guestId} = "guests"."id"
          and ${bookings.leftAt} is not null) > date(${today}, ${`-${s.missedMonths + 1} months`})`,
      )!,
    },
  ].filter((kind) => !!kind);
  for (const { which, ...mailing } of kinds) {
    const people = sql`${ofGuests(which)} and ${newest(mailing.audience, 300)}`;
    const [{ count }] = await db.all<{ count: number }>(sql`select count(*) as count from (${people})`);
    if (count === 0) continue;
    const month = today.slice(0, 7);
    const [running] = await db
      .select({ id: mailings.id })
      .from(mailings)
      .where(and(eq(mailings.audience, mailing.audience), eq(mailings.about, month)));
    const id =
      running?.id ??
      (
        await db
          .insert(mailings)
          .values({ ...mailing, about: month, who: "By itself", at: now })
          .returning({ id: mailings.id })
      )[0].id;
    // The words may have changed since the month began.
    if (running) await db.update(mailings).set(mailing).where(eq(mailings.id, id));
    await db
      .insert(mailingEmails)
      .select(sql`select ${id}, email, null, null, null, null from (${people}) where true`)
      .onConflictDoNothing();
  }
}

/** Notes that someone used the button in our news. Returns the code that came with it. */
export async function openNews(db: Db, key: string, id: number, now = new Date()): Promise<string> {
  const person = await readByKey(db, key);
  if (!person) return "";
  const [found] = await db
    .update(mailingEmails)
    .set({ openedAt: sql`coalesce(${mailingEmails.openedAt}, ${now.getTime()})` })
    .where(and(eq(mailingEmails.mailingId, id), eq(mailingEmails.email, person.email)))
    .returning({ id: mailingEmails.mailingId });
  if (!found) return "";
  const [mailing] = await db.select().from(mailings).where(eq(mailings.id, id));
  return mailing?.offerCode ?? "";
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
      opened: sql<number>`count(${mailingEmails.openedAt})`,
      // Hotel stays that these people booked within 60 days after they got it.
      booked: sql<number>`sum((select count(*) from ${bookings} where ${bookings.status} = 'confirmed'
        and ${bookings.guestId} is not null and lower(${bookings.email}) = ${mailingEmails.email}
        and ${bookings.createdAt} between ${mailingEmails.sentAt} and ${mailingEmails.sentAt} + 5184000000))`,
      waiting: sql<number>`count(case when ${mailingEmails.triedAt} is null then ${mailingEmails.email} end)`,
    })
    .from(mailings)
    .leftJoin(mailingEmails, eq(mailingEmails.mailingId, mailings.id))
    .groupBy(mailings.id)
    .orderBy(desc(mailings.id))
    .limit(20);

export function newsEmail(
  mailing: Pick<NewMailing, "subject" | "body"> & { id?: number },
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
      link: mailing.id
        ? [offer ? "Choose your dates" : "See the hotel", `${url}/news/${key}/go/${mailing.id}`]
        : offer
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
    // A birthday can’t wait for a long mailing.
    .orderBy(desc(sql`${mailings.audience} = 'birthday'`), asc(mailings.id))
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
