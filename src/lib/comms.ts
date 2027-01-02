import "server-only";
import { and, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingEmails, conversations, mailingEmails, mailings, messages, sentEmails } from "@/db/schema";
import { readGroup, type Booking } from "./bookings";
import { CHANNELS } from "./inbox";

/** Everything the hotel and a guest wrote to each other, for one booking. */

export type Comm = {
  key: string;
  at: Date;
  /** True when it went to the guest. */
  isOurs: boolean;
  /** Who wrote it. Empty when the system sent it by itself. */
  who: string;
  /** "Email", "WhatsApp" or "Website chat". */
  how: string;
  /** For an email. */
  subject: string;
  text: string;
  /** Emails we send are long, so they start folded. */
  isLetter: boolean;
  /** Why it did not reach them. */
  problem?: string;
};

/** What each email is. The two that go to us are not here. */
export const LETTERS: Record<string, string> = {
  guest: "Booking confirmation",
  before: "Before the stay",
  after: "After the stay",
  cancelled: "Cancellation confirmed",
  balance: "Reminder about the rest",
  ended: "Cancelled, second half not paid",
  unpaid: "Link to pay the second half",
  invoice: "Invoice",
};

/** Enough for any stay, and it keeps the page quick for an agent who writes every day. */
const MOST = 300;

export async function readComms(db: Db, b: Booking) {
  // The confirmation for rooms booked together is saved with one of them. Guests of a wedding
  // booked for themselves, so theirs stay apart.
  const ids = b.groupId && !b.roomGroupId ? (await readGroup(db, b.id)).map((o) => o.id) : [b.id];
  const email = b.email.trim().toLowerCase();
  const phone = b.phone.replace(/\D/g, "").slice(-9);
  const [planned, copies, talk, news] = await Promise.all([
    db.select().from(bookingEmails).where(inArray(bookingEmails.bookingId, ids)),
    db.select().from(sentEmails).where(inArray(sentEmails.bookingId, ids)),
    db
      .select({ message: messages, conversation: conversations })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(
        or(
          inArray(conversations.bookingId, ids),
          // What they wrote before they booked, or about another stay.
          email ? and(eq(conversations.channel, "email"), eq(conversations.address, email)) : undefined,
          phone.length === 9
            ? and(eq(conversations.channel, "whatsapp"), sql`${conversations.address} like ${`%${phone}`}`)
            : undefined,
        ),
      )
      .orderBy(desc(messages.at), desc(messages.id))
      .limit(MOST),
    email
      ? db
          .select({ id: mailings.id, subject: mailings.subject, body: mailings.body, at: mailingEmails.sentAt })
          .from(mailingEmails)
          .innerJoin(mailings, eq(mailings.id, mailingEmails.mailingId))
          .where(and(sql`lower(${mailingEmails.email}) = ${email}`, isNotNull(mailingEmails.sentAt)))
      : [],
  ]);

  const letter = { isOurs: true, how: "Email", isLetter: true };
  const list: Comm[] = [
    ...copies.map((c) => ({ ...letter, key: `c${c.id}`, at: c.at, who: c.who, subject: c.subject, text: c.text })),
    // Emails from before we kept copies, and those that did not go out.
    ...planned
      .filter((p) => LETTERS[p.kind] && !copies.some((c) => c.bookingId === p.bookingId && c.kind === p.kind))
      .map((p) => ({
        ...letter,
        key: `p${p.bookingId}${p.kind}`,
        at: p.sentAt ?? p.createdAt,
        who: "",
        subject: LETTERS[p.kind],
        text: "",
        problem: p.sentAt ? undefined : (p.error ? `Not delivered: ${p.error}` : "Not sent yet"),
      })),
    ...news.map((n) => ({ ...letter, key: `n${n.id}`, at: n.at!, who: "", subject: n.subject, text: n.body })),
    ...talk.map(({ message: m, conversation: c }) => ({
      key: `m${m.id}`,
      at: m.at,
      isOurs: m.who !== "",
      who: m.who || c.name,
      how: CHANNELS[c.channel],
      subject: m.subject,
      text: m.text,
      isLetter: false,
      problem: m.error ? `Not delivered: ${m.error}` : undefined,
    })),
  ];
  return {
    list: list.sort((x, y) => x.at.getTime() - y.at.getTime()),
    /** The one they last used, to answer them there. */
    conversation: talk[0]?.conversation.id ?? null,
  };
}
