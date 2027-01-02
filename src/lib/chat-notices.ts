import "server-only";
import { and, count, desc, eq, gt, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, conversations, messages } from "@/db/schema";
import { VILLA } from "./availability";
import { emailSettings, sendEmail, type Email } from "./email";
import { readSettings } from "./hotel-settings";
import { oneLine, testMark, write } from "./letter";

/**
 * An email to us for each message that a guest writes on the website, as well as the Inbox.
 * Resend's free plan sends 100 emails a day in all, and confirmations of bookings come first. So
 * after this many messages in a day, the rest only show in the Inbox.
 */
export const MOST_A_DAY = 30;

/** The email about the newest message of a conversation. Null when nobody should get one. */
export async function makeNotice(
  db: Db,
  channel: "page" | "visitor",
  address: string,
  url: string,
  now = new Date(),
): Promise<{ email: Email; onceKey: string } | null> {
  const { chatEmails } = await readSettings(db);
  if (chatEmails.length === 0) return null;
  const [found] = await db
    .select({ message: messages, conversation: conversations, booking: bookings })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .leftJoin(bookings, eq(bookings.id, conversations.bookingId))
    .where(and(eq(conversations.channel, channel), eq(conversations.address, address), eq(messages.who, "")))
    .orderBy(desc(messages.at), desc(messages.id))
    .limit(1);
  if (!found) return null;
  const { message, conversation: c, booking } = found;
  const [{ today }] = await db
    .select({ today: count() })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(
      and(
        inArray(conversations.channel, ["page", "visitor"]),
        eq(messages.who, ""),
        gt(messages.at, new Date(now.getTime() - 24 * 3600_000)),
      ),
    );
  if (today > MOST_A_DAY) return null;

  const name = oneLine(c.name);
  const about = booking
    ? `${booking.roomTypeId === VILLA ? "villa" : "hotel"} booking ${booking.reference}`
    : "no booking";
  const email = booking?.email || c.email;
  const letter = write({
    title: booking ? `Message from ${name}` : `Question from ${name}`,
    intro: "",
    more: message.text,
    facts: [
      ["Booking", booking ? about : "None. They asked on the website."],
      ...(email ? ([["Email", email]] as [string, string][]) : []),
    ],
    link: ["Answer in the Inbox", `${url}/staff/guests/messages?id=${c.id}`],
    end: [
      "Your answer there shows in their chat and goes to them by email.",
      email && "A reply to this email only goes to their own email, and the Inbox won’t know of it.",
      today === MOST_A_DAY &&
        "This was the last of these emails for now, as there were many in one day. Please look in the Inbox for more.",
    ]
      .filter(Boolean)
      .join(" "),
  });
  return {
    email: {
      to: chatEmails,
      replyTo: email || chatEmails[0],
      subject: `${testMark()}${booking ? "Message" : "Question"} from ${name}, ${about}`,
      ...letter,
    },
    onceKey: `chat-${message.id}`,
  };
}

/** Never fails what the guest did: the message is in the Inbox either way. */
export async function sendNotice(notice: Awaited<ReturnType<typeof makeNotice>>): Promise<void> {
  const settings = emailSettings();
  if (!notice || !settings) return;
  const send = () => sendEmail(settings, notice.email, notice.onceKey);
  // The key keeps it to one email if the first try did arrive.
  if ((await send()) && (await send())) console.error("An email about a chat message was not sent");
}
