import "server-only";
import PostalMime from "postal-mime";
import type { Db } from "@/db";
import { Imap, type Wire } from "./imap";
import { noteAnswer, receive } from "./inbox";
import { oneLine } from "./letter";
import { readState, writeState } from "./outside";

/** Our mailbox at Spacemail. The inbox shows what arrives there, and mail programs go on as before. */

const HOST = "mail.spacemail.com";
const KEY = "mailbox";
/** Someone opening the page also looks, but not more often than this. */
const PAUSE = 60_000;
const MOST_AT_ONCE = 25;
const LARGEST = 3_000_000;

export function mailbox() {
  const user = process.env.SPACEMAIL_USER?.trim().toLowerCase();
  const password = process.env.SPACEMAIL_PASSWORD?.trim();
  return user && password ? { user, password } : null;
}

type Place = { validity: string; uid: number };
type State = { inbox?: Place; sent?: Place; error: string };
export async function readMailState(db: Db): Promise<State & { at: Date | null }> {
  const row = mailbox() ? await readState(db, KEY) : null;
  return row ? { ...(JSON.parse(row.value) as State), at: row.at } : { error: "", at: null };
}

/** `worker.mjs` gives us the way out. On a computer of our own there is none. */
function openWire(): Wire {
  const { openSocket } = globalThis as {
    openSocket?: (to: { hostname: string; port: number }, how: { secureTransport: "on"; allowHalfOpen: false }) => Wire;
  };
  if (!openSocket) throw new Error("Mailboxes can only be read on Cloudflare");
  return openSocket({ hostname: HOST, port: 993 }, { secureTransport: "on", allowHalfOpen: false });
}

async function withMailbox<T>(open: () => Wire, work: (imap: Imap) => Promise<T>): Promise<T> {
  const settings = mailbox();
  if (!settings) throw new Error("No mailbox is set up");
  const wire = open();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("The mail server took too long")), 25_000);
  });
  const go = async () => {
    const imap = new Imap(wire);
    await imap.signIn(settings.user, settings.password);
    const result = await work(imap);
    await imap.leave();
    return result;
  };
  try {
    return await Promise.race([go(), tooLong]);
  } catch (error) {
    await Promise.resolve(wire.close()).catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Saves new emails, and answers that were sent from a mail program. The first time it only notes
 * where the mailbox is, so that old emails stay out. Never throws.
 */
export async function readMailbox(db: Db, now = new Date(), open = openWire): Promise<void> {
  if (!mailbox()) return;
  const { at, ...state } = await readMailState(db);
  if (at && now.getTime() - at.getTime() < PAUSE) return;
  // Written first, so that two people opening the page don't both look.
  await writeState(db, KEY, JSON.stringify(state), now);
  const next: State = { ...state, error: "" };
  try {
    await withMailbox(open, async (imap) => {
      next.inbox = await look(imap, "INBOX", state.inbox, (email) => takeIn(db, email, now));
      const sent = await imap.sentFolder();
      if (sent) next.sent = await look(imap, sent, state.sent, (email) => takeAnswer(db, email));
    });
  } catch (error) {
    next.error = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    console.error("Could not read the mailbox");
  }
  await writeState(db, KEY, JSON.stringify(next), now);
}

type Mail = Awaited<ReturnType<typeof PostalMime.parse>>;

async function look(imap: Imap, folder: string, last: Place | undefined, take: (email: Mail) => Promise<void>) {
  const { validity, next } = await imap.open(folder);
  // A new mailbox, or one that was numbered again.
  if (!last || last.validity !== validity) return { validity, uid: Math.max(next - 1, 0) };
  let { uid } = last;
  for (const m of (await imap.after(uid)).slice(0, MOST_AT_ONCE)) {
    const raw = await imap.read(m.uid, m.size > LARGEST);
    // One that can't be understood must not hold up the others.
    const email = raw && (await PostalMime.parse(raw).catch(() => null));
    if (email) await take(email);
    uid = m.uid;
  }
  return { validity, uid };
}

/**
 * True for what no guest wrote: newsletters, automatic answers, our own notices, and Airbnb, whose
 * guests stay out of our list.
 */
export function isNoGuest(email: Mail, ours: string): boolean {
  const head = (name: string) => email.headers.find((h) => h.key === name)?.value.toLowerCase() ?? "";
  const from = email.from?.address?.toLowerCase() ?? "";
  const place = from.split("@")[1] ?? "";
  return (
    !from ||
    place === ours.split("@")[1] ||
    /(^|\.)airbnb\.[a-z.]+$/.test(place) ||
    /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?)\b/.test(from) ||
    head("list-unsubscribe") !== "" ||
    head("list-id") !== "" ||
    /bulk|list|junk/.test(head("precedence")) ||
    !["", "no"].includes(head("auto-submitted"))
  );
}

/** The new part of an email, without what it answers. */
export function newPart(text: string): string {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const old = lines.findIndex(
    (line, i) =>
      i > 0 &&
      (/^>/.test(line) || /^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line)),
  );
  return (old > 0 ? lines.slice(0, old) : lines).join("\n").trim();
}

const plain = (html: string) =>
  html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

function textOf(email: Mail): string {
  const text = newPart(email.text || plain(email.html ?? ""));
  const files = email.attachments.filter((a) => a.disposition !== "inline").length;
  const also = files > 0 ? `(With ${files === 1 ? "a file" : `${files} files`}. Open the mailbox to see ${files === 1 ? "it" : "them"}.)` : "";
  return [text, also].filter(Boolean).join("\n\n") || "(Open the mailbox to read this email.)";
}

async function takeIn(db: Db, email: Mail, now: Date) {
  const { user } = mailbox()!;
  if (isNoGuest(email, user)) return;
  const address = email.from!.address!.toLowerCase();
  const checks = email.headers.find((h) => h.key === "authentication-results")?.value ?? "";
  const what = {
    channel: "email" as const,
    address,
    name: oneLine(email.from!.name || address).slice(0, 120),
    text: textOf(email),
    subject: email.subject ?? "",
    outsideId: email.messageId || undefined,
    isSure: !/dmarc=fail/i.test(checks),
  };
  await receive(db, what, now);
}

async function takeAnswer(db: Db, email: Mail) {
  const at = email.date ? new Date(email.date) : new Date();
  for (const to of email.to ?? []) {
    if (!to.address || !email.messageId) continue;
    await noteAnswer(db, {
      address: to.address.toLowerCase(),
      text: textOf(email),
      outsideId: email.messageId,
      at: Number.isNaN(at.getTime()) ? new Date() : at,
    });
  }
}

type Copy = { id: string; from: string; to: string; subject: string; text: string; answers?: string | null };

/** An email as mail programs keep it. Subjects and names can have any letters. */
export function asEmail({ id, from, to, subject, text, answers }: Copy, now = new Date()): string {
  const coded = (value: string) =>
    /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`;
  return [
    `Message-ID: ${id}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `From: ${oneLine(from)}`,
    `To: ${oneLine(to)}`,
    `Subject: ${coded(oneLine(subject))}`,
    ...(answers ? [`In-Reply-To: ${oneLine(answers)}`, `References: ${oneLine(answers)}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text).toString("base64").replace(/.{76}/g, "$&\r\n"),
    "",
  ].join("\r\n");
}

/** Puts an answer in the mailbox’s own Sent folder. The guest has it either way, so it never throws. */
export async function keepCopy(copy: Copy, open = openWire): Promise<void> {
  if (!mailbox()) return;
  try {
    await withMailbox(open, async (imap) => {
      const folder = await imap.sentFolder();
      if (folder) await imap.add(folder, asEmail(copy));
    });
  } catch {
    console.error("Could not keep a copy of an answer in the mailbox");
  }
}
