import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { site } from "@/content/site";
import type { Db } from "@/db";
import { bookings, conversations, messages, roomTypes } from "@/db/schema";
import { emailSettings, sendEmail } from "./email";
import { VILLA } from "./availability";
import { HOTEL } from "./hotel";
import { oneLine, write } from "./letter";
import { keepCopy, mailbox } from "./mailbox";
import { tellPhones } from "./push";
import { isFirst } from "./place";

/** One place for what guests write: on the website, by WhatsApp and by email. */

export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export const CHANNELS: Record<Conversation["channel"], string> = {
  page: "Website chat",
  visitor: "Website question",
  whatsapp: "WhatsApp",
  email: "Email",
};
export const LONGEST = 4000;
/** WhatsApp only lets a business answer for this long after the guest last wrote. */
const WHATSAPP_OPEN = 24 * 3600_000;
export const isShut = (c: Conversation, now = new Date()) =>
  c.channel === "whatsapp" && (!c.wroteAt || now.getTime() - c.wroteAt.getTime() > WHATSAPP_OPEN);

type Incoming = {
  channel: Conversation["channel"];
  address: string;
  name: string;
  /** Of a visitor. */
  email?: string;
  text: string;
  subject?: string;
  outsideId?: string;
  bookingId?: string | null;
  /** False when the sender could be someone else, so that they are not taken for the guest. */
  isSure?: boolean;
};

const digits = (phone: string) => phone.replace(/\D/g, "");

/** The newest hotel booking of someone who writes. The villa is kept apart. */
async function findStay(db: Db, { channel, address }: Pick<Incoming, "channel" | "address">) {
  // Guests write "077..." or "+94 77...", so only the end of a number is compared.
  const end = digits(address).slice(-9);
  if (channel === "whatsapp" && end.length < 9) return null;
  const [found] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .innerJoin(roomTypes, and(eq(roomTypes.id, bookings.roomTypeId), eq(roomTypes.propertyId, HOTEL)))
    .where(
      and(
        eq(bookings.status, "confirmed"),
        channel === "email"
          ? sql`lower(${bookings.email}) = ${address}`
          : sql`replace(replace(replace(replace(replace(${bookings.phone}, ' ', ''), '-', ''), '(', ''), ')', ''), '.', '') like ${`%${end}`}`,
      ),
    )
    .orderBy(desc(bookings.startsOn))
    .limit(1);
  return found?.id ?? null;
}

/** Saves what a guest wrote. False if we have it already. */
export async function receive(db: Db, m: Incoming, now = new Date()): Promise<boolean> {
  if (m.outsideId) {
    const [known] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.outsideId, m.outsideId));
    if (known) return false;
  }
  const bookingId = m.bookingId ?? (m.isSure === false ? null : await findStay(db, m));
  const [{ id }] = await db
    .insert(conversations)
    .values({
      channel: m.channel,
      address: m.address,
      name: m.name,
      email: m.email ?? "",
      bookingId,
      at: now,
      wroteAt: now,
      waiting: true,
    })
    .onConflictDoUpdate({
      target: [conversations.channel, conversations.address],
      set: { name: m.name, at: now, wroteAt: now, waiting: true, ...(bookingId ? { bookingId } : {}) },
    })
    .returning({ id: conversations.id });
  const saved = await db
    .insert(messages)
    .values({
      conversationId: id,
      who: "",
      text: m.text.slice(0, LONGEST),
      subject: oneLine(m.subject ?? "").slice(0, 200),
      outsideId: m.outsideId,
      at: now,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  if (saved.length > 0) await tellPhones(db, "messages");
  return saved.length > 0;
}

/** At most this many in a row without an answer, in case someone keeps writing. */
const MOST_WAITING = 10;

/** From the booking page, or the chat on the website. Only for a booking that stands. */
export async function writeFromPage(db: Db, bookingId: string, text: string, now = new Date()) {
  const [booking] = await db
    .select({ name: bookings.name })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "confirmed")));
  if (!booking) return false;
  if (await isFull(db, "page", bookingId)) return false;
  return receive(db, { channel: "page", address: bookingId, name: booking.name, text, bookingId }, now);
}

const isFull = async (db: Db, channel: "page" | "visitor", address: string) =>
  (await readTalk(db, channel, address)).slice(-MOST_WAITING).filter((m) => !m.who).length >= MOST_WAITING;

/** From someone without a booking. `address` is what we keep of their browser's key. */
export async function writeAsVisitor(
  db: Db,
  from: { address: string; name: string; email: string },
  text: string,
  now = new Date(),
) {
  if (await isFull(db, "visitor", from.address)) return false;
  // Anyone can type any email, so it is never taken for the guest of a booking.
  return receive(db, { channel: "visitor", ...from, text, isSure: false }, now);
}

export const readFromPage = (db: Db, bookingId: string) => readTalk(db, "page", bookingId);

export const readTalk = (db: Db, channel: "page" | "visitor", address: string) =>
  db
    .select({ id: messages.id, who: messages.who, text: messages.text, at: messages.at })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(conversations.channel, channel), eq(conversations.address, address)))
    .orderBy(asc(messages.at), asc(messages.id))
    .limit(200);

export const readInbox = (db: Db, waiting: boolean) =>
  db
    .select({
      conversation: conversations,
      reference: bookings.reference,
      isVilla: sql<boolean>`coalesce(${bookings.roomTypeId} = ${VILLA}, 0)`.mapWith(Boolean),
      last: sql<string>`(select m.text from messages as m where m.conversation_id = "conversations"."id"
        order by m.at desc, m.id desc limit 1)`,
    })
    .from(conversations)
    .leftJoin(bookings, eq(bookings.id, conversations.bookingId))
    .where(waiting ? eq(conversations.waiting, true) : undefined)
    // Whoever has waited longest comes first.
    .orderBy(waiting ? asc(conversations.at) : desc(conversations.at))
    .limit(100);

export async function countWaiting(db: Db): Promise<number> {
  return db.$count(conversations, eq(conversations.waiting, true));
}

export async function readConversation(db: Db, id: number) {
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conversation) return null;
  const list = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(desc(messages.at), desc(messages.id))
    .limit(100);
  return { conversation, list: list.reverse() };
}

export const setWaiting = (db: Db, id: number, waiting: boolean) =>
  db.update(conversations).set({ waiting }).where(eq(conversations.id, id));

/** Deletes the messages of these bookings, and of these addresses. */
export const forgetMessages = (db: Db, bookingIds: string[], emails: string[]) =>
  db.delete(conversations).where(
    sql`${conversations.bookingId} in (select value from json_each(${JSON.stringify(bookingIds)}))
      or (${conversations.channel} = 'email' and ${conversations.address} in (select value from json_each(${JSON.stringify(emails)})))
      or (${conversations.channel} = 'visitor' and ${conversations.email} in (select lower(value) from json_each(${JSON.stringify(emails)})))`,
  );

export const readMessagesOf = async (db: Db, bookingIds: string[]) =>
  bookingIds.length === 0
    ? []
    : db
        .select({ channel: conversations.channel, who: messages.who, text: messages.text, at: messages.at })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(inArray(conversations.bookingId, bookingIds))
        .orderBy(asc(messages.at));

/** Answers in the way the guest wrote. Returns what went wrong, or null. */
export async function reply(
  db: Db,
  id: number,
  { text, who, url }: { text: string; who: string; url: string },
  now = new Date(),
): Promise<string | null> {
  const found = await readConversation(db, id);
  if (!found) return "That conversation no longer exists.";
  const { conversation: c, list } = found;
  let error: string | null = null;
  let outsideId: string | undefined;
  if (c.channel === "whatsapp") {
    if (isShut(c, now)) return "WhatsApp only lets us answer within a day of their last message.";
    const sent = await sendWhatsApp(c.address, text);
    if ("error" in sent) error = sent.error;
    else outsideId = sent.id;
  } else if (c.channel === "email") {
    outsideId = `<${crypto.randomUUID()}@bayagima.com>`;
    error = await answerByEmail(c.address, text, list, outsideId);
  }
  if (error) return error;
  const [[saved]] = await db.batch([
    db.insert(messages).values({ conversationId: id, who, text, at: now, outsideId }).returning({ id: messages.id }),
    db.update(conversations).set({ at: now, waiting: false }).where(eq(conversations.id, id)),
  ]);
  if (c.channel === "page") await tellGuest(db, c, text, url);
  if (c.channel === "visitor") {
    // They have most likely left the website, so staff should know if the email did not go out.
    const problem = await tellVisitor(c, text);
    if (problem) await db.update(messages).set({ error: problem }).where(eq(messages.id, saved.id));
  }
  return null;
}

async function answerByEmail(to: string, text: string, list: Message[], id: string) {
  const settings = emailSettings();
  if (!settings) return "Emails are not set up yet.";
  const last = list.findLast((m) => !m.who);
  const about = last?.subject || "Your message";
  const subject = /^re:/i.test(about) ? about : `Re: ${about}`;
  const letter = write({ title: "", intro: "", more: text, facts: [], end: "" });
  // Mail programs then show it below the email it answers.
  const headers: Record<string, string> | undefined = last?.outsideId
    ? { "In-Reply-To": last.outsideId, References: last.outsideId }
    : undefined;
  const problem = await sendEmail(
    settings,
    {
      to: [to],
      replyTo: mailbox()?.user ?? settings.us[0],
      subject,
      html: letter.html,
      text: letter.text,
      headers,
    },
    id,
  );
  // So that whoever reads the mailbox in a mail program sees that it was answered.
  if (!problem) await keepCopy({ id, from: settings.from, to, subject, text, answers: last?.outsideId });
  return problem;
}

/** The answer is on their booking page, and this email says so. */
async function tellGuest(db: Db, c: Conversation, text: string, url: string) {
  const settings = emailSettings();
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, c.address));
  if (!settings || !booking?.email) return;
  const letter = write({
    title: "We answered your message",
    intro: "",
    more: text,
    facts: [],
    link: ["Open your booking", `${url}/reserve/booking/${booking.groupId ?? booking.id}#messages`],
    end: "You can answer on that page.",
  });
  await sendEmail(
    settings,
    {
      to: [booking.email],
      replyTo: settings.us[0],
      subject: `Our answer, booking ${booking.reference}`,
      html: letter.html,
      text: letter.text,
    },
    crypto.randomUUID(),
  );
}

/** Returns what went wrong, or null. What they answer comes into our mailbox. */
async function tellVisitor(c: Conversation, text: string): Promise<string | null> {
  const settings = emailSettings();
  if (!settings) return "Emails are not set up yet.";
  const letter = write({
    title: "We answered your question",
    intro: "",
    more: text,
    facts: [],
    end: "You can reply to this email.",
  });
  return sendEmail(
    settings,
    {
      to: [c.email],
      replyTo: mailbox()?.user ?? site.email,
      subject: `Our answer to your question to ${site.name}`,
      html: letter.html,
      text: letter.text,
    },
    crypto.randomUUID(),
  );
}

// ---------------------------------------------------------------- WhatsApp

export type WhatsApp = { token: string; phoneId: string; secret: string; verify: string };

/** Null until all four values from Meta are set. */
export function whatsApp(): WhatsApp | null {
  if (!isFirst()) return null;
  const read = (name: string) => process.env[name]?.trim() ?? "";
  const found = {
    token: read("WHATSAPP_TOKEN"),
    phoneId: read("WHATSAPP_PHONE_ID"),
    secret: read("WHATSAPP_APP_SECRET"),
    verify: read("WHATSAPP_VERIFY"),
  };
  return Object.values(found).every(Boolean) ? found : null;
}

const Sent = z.object({ messages: z.array(z.object({ id: z.string() })).min(1) });
const Refused = z.object({ error: z.object({ message: z.string() }) });

async function sendWhatsApp(to: string, text: string): Promise<{ id: string } | { error: string }> {
  const settings = whatsApp();
  if (!settings) return { error: "WhatsApp is not set up yet." };
  try {
    const answer = await fetch(`https://graph.facebook.com/v26.0/${settings.phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: `+${digits(to)}`,
        type: "text",
        text: { preview_url: false, body: text },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const said: unknown = await answer.json().catch(() => null);
    const sent = Sent.safeParse(said);
    if (answer.ok && sent.success) return { id: sent.data.messages[0].id };
    const why = Refused.safeParse(said);
    return { error: `WhatsApp didn’t send it: ${why.success ? why.data.error.message.slice(0, 200) : answer.status}` };
  } catch {
    return { error: "WhatsApp could not be reached. Please try again." };
  }
}

const Text = z.object({ body: z.string() });
const News = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            contacts: z
              .array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() }))
              .optional(),
            messages: z
              .array(z.looseObject({ id: z.string(), from: z.string(), type: z.string(), text: Text.optional() }))
              .optional(),
            metadata: z.object({ phone_number_id: z.string() }).optional(),
          }),
        }),
      ),
    }),
  ),
});

/** What arrived at our number. Photos and voice notes only say that they are there. */
export async function receiveWhatsApp(db: Db, news: unknown, phoneId: string, now = new Date()) {
  const read = News.safeParse(news);
  if (!read.success) return;
  for (const { value } of read.data.entry.flatMap((e) => e.changes)) {
    if (value.metadata && value.metadata.phone_number_id !== phoneId) continue;
    for (const m of value.messages ?? []) {
      if (m.type === "reaction") continue;
      const contact = value.contacts?.find((c) => c.wa_id === m.from);
      await receive(
        db,
        {
          channel: "whatsapp",
          address: digits(m.from),
          name: (contact?.profile?.name || `+${m.from}`).slice(0, 120),
          text: m.text?.body || `(They sent something we can’t show here: ${m.type}. Open WhatsApp to see it.)`,
          outsideId: m.id,
        },
        now,
      );
    }
  }
}

/** An answer that someone sent from their own mail program. Only in a conversation we have. */
export async function noteAnswer(
  db: Db,
  { address, text, outsideId, at }: { address: string; text: string; outsideId: string; at: Date },
): Promise<void> {
  const [c] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.channel, "email"), eq(conversations.address, address)));
  if (!c) return;
  const saved = await db
    .insert(messages)
    .values({ conversationId: c.id, who: "Mailbox", text: text.slice(0, LONGEST), at, outsideId })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  // They may have written again since.
  if (saved.length > 0 && (!c.wroteAt || at >= c.wroteAt)) await setWaiting(db, c.id, false);
}
