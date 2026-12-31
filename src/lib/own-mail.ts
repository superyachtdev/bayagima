import "server-only";
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import PostalMime, { type Address } from "postal-mime";
import type { Db } from "@/db";
import { ownMailboxes } from "@/db/schema";
import { WrongPassword, type FolderKind, type Head } from "./imap";
import { oneLine } from "./letter";
import { asEmail, type MailFile } from "./mail-letter";
import { openWire, sendAs, withImap, type Login, type Open } from "./mail-server";
import { plain } from "./mailbox";
import { ownerPassword } from "./staff";
import { place } from "@/lib/place";

/**
 * Someone's own mailbox at Spacemail, for the person who signed in and nobody else. Every page asks
 * Spacemail afresh. Nothing of an email is saved or written to a log.
 */

export type OwnMailbox = Login & { name: string };
export const BOXES = { inbox: "Inbox", sent: "Sent", spam: "Spam", bin: "Bin" } as const;
export const isBox = (value: unknown): value is FolderKind => typeof value === "string" && Object.hasOwn(BOXES, value);
const ON_A_PAGE = 30;
/** Larger emails open in a mail program only. */
const LARGEST = 20_000_000;
export const LARGEST_FILES = 10_000_000;

// ---------------------------------------------------------------- the way in

/** The key comes from the owner's password, which is only in Cloudflare, and is another one per person. */
const keyFor = (salt: Buffer, staffId: number) =>
  pbkdf2Sync(ownerPassword() ?? "", Buffer.concat([salt, Buffer.from(`own mailbox ${staffId}`)]), 20_000, 32, "sha256");

function lock(password: string, staffId: number): string {
  if (!ownerPassword()) throw new Error("OWNER_PASSWORD is missing");
  const [salt, start] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv("aes-256-gcm", keyFor(salt, staffId), start);
  const hidden = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [salt, start, cipher.getAuthTag(), hidden].map((part) => part.toString("base64")).join(".");
}

function unlock(locked: string, staffId: number): string | null {
  try {
    const [salt, start, tag, hidden] = locked.split(".").map((part) => Buffer.from(part, "base64"));
    const cipher = createDecipheriv("aes-256-gcm", keyFor(salt, staffId), start, { authTagLength: 16 });
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(hidden), cipher.final()]).toString("utf8");
  } catch {
    // The owner's password was changed since.
    return null;
  }
}

export async function readOwnMailbox(db: Db, staffId: number): Promise<OwnMailbox | null> {
  const [row] = await db.select().from(ownMailboxes).where(eq(ownMailboxes.staffId, staffId));
  const password = row && unlock(row.locked, staffId);
  return password ? { user: row.address, name: row.name, password } : null;
}

/** Tries it first. Returns what went wrong, or null. */
export async function connectMailbox(
  db: Db,
  staffId: number,
  { user, password, name }: OwnMailbox,
  open: Open = openWire,
): Promise<string | null> {
  try {
    await withImap({ user, password }, (imap) => imap.openToChange("INBOX"), open);
  } catch (error) {
    return whatWentWrong(error);
  }
  const row = { address: user, name, locked: lock(password, staffId), at: new Date() };
  await db
    .insert(ownMailboxes)
    .values({ staffId, ...row })
    .onConflictDoUpdate({ target: ownMailboxes.staffId, set: row });
  return null;
}

export const forgetMailbox = (db: Db, staffId: number) =>
  db.delete(ownMailboxes).where(eq(ownMailboxes.staffId, staffId));

export const whatWentWrong = (error: unknown): string =>
  error instanceof WrongPassword
    ? "Spacemail didn’t accept this email address and password."
    : `We can’t reach the mailbox right now: ${error instanceof Error ? error.message : "unknown"}`;

// ---------------------------------------------------------------- reading

const show = (people: Address[] | undefined) =>
  (people ?? []).flatMap((p) => p.group ?? [p]).map((p) => ({ name: oneLine(p.name || p.address || ""), address: p.address ?? "" }));
const dateOf = (date: string | undefined) => {
  const at = date ? new Date(date) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};

async function asRow({ uid, seen, head }: Head) {
  const email = await PostalMime.parse(head).catch(() => null);
  return {
    uid,
    seen,
    from: show(email?.from && [email.from])[0] ?? { name: "Unknown", address: "" },
    to: show(email?.to),
    subject: oneLine(email?.subject ?? "") || "(No subject)",
    at: dateOf(email?.date),
  };
}

/** One page of a folder, the newest first, or what was found. */
export async function listMail(
  login: Login,
  { box, page, words }: { box: FolderKind; page: number; words: string },
  open: Open = openWire,
) {
  const { heads, more } = await withImap(
    login,
    async (imap) => {
      const none = { heads: [] as Head[], more: false };
      const folder = await imap.folder(box);
      if (!folder) return none;
      const count = await imap.openToChange(folder);
      const skip = (page - 1) * ON_A_PAGE;
      if (words) {
        const found = await imap.search(words);
        const uids = found.slice(skip, skip + ON_A_PAGE);
        return uids.length ? { heads: await imap.heads({ uids }), more: found.length > skip + ON_A_PAGE } : none;
      }
      const to = count - skip;
      if (to < 1) return none;
      const from = Math.max(to - ON_A_PAGE + 1, 1);
      return { heads: await imap.heads({ from, to }), more: from > 1 };
    },
    open,
  );
  return { list: await Promise.all(heads.map(asRow)), more };
}

/** A whole email, which then counts as read. Null when it is gone or too large. */
export async function readMail(login: Login, box: FolderKind, uid: number, open: Open = openWire) {
  const raw = await withImap(
    login,
    async (imap) => {
      const folder = await imap.folder(box);
      if (!folder) return null;
      await imap.openToChange(folder);
      const size = await imap.size(uid);
      if (!size || size > LARGEST) return null;
      const found = await imap.read(uid, false);
      if (found) await imap.markRead(uid, true);
      return found;
    },
    open,
  );
  if (!raw) return null;
  const email = await PostalMime.parse(raw);
  const pictures = new Map<string, string>();
  const files: MailFile[] = [];
  for (const a of email.attachments) {
    const content = typeof a.content === "string" ? Buffer.from(a.content) : new Uint8Array(a.content as ArrayBuffer);
    const id = a.contentId?.replace(/^<|>$/g, "");
    if (id && /^image\/(png|jpeg|gif|webp)$/.test(a.mimeType) && email.html?.includes(`cid:${id}`)) {
      pictures.set(id, `data:${a.mimeType};base64,${Buffer.from(content).toString("base64")}`);
    } else files.push({ name: oneLine(a.filename || "File"), type: a.mimeType, content });
  }
  return {
    uid,
    from: show(email.from && [email.from])[0] ?? { name: "Unknown", address: "" },
    replyTo: show(email.replyTo),
    to: show(email.to),
    cc: show(email.cc),
    subject: oneLine(email.subject ?? "") || "(No subject)",
    at: dateOf(email.date),
    id: email.messageId ?? "",
    text: (email.text || plain(email.html ?? "")).trim(),
    html: email.html ? email.html.replace(/cid:([^"'\s)>]+)/gi, (all, id: string) => pictures.get(id) ?? all) : null,
    files,
  };
}
export type OwnMail = NonNullable<Awaited<ReturnType<typeof readMail>>>;

/**
 * The email as a page of its own, for a frame that runs no scripts and is cut off from our site.
 * Pictures from elsewhere tell the sender that someone reads it, so they wait for a click.
 */
export const asPage = (html: string, pictures: boolean) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${pictures ? " https:" : ""}; style-src 'unsafe-inline'"><meta name="referrer" content="no-referrer"><base target="_blank"><style>body{margin:16px;font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%}</style>${html}`;

/** "bin" moves it there, "unread" makes it new again. */
export function changeMail(login: Login, box: FolderKind, uid: number, what: "bin" | "unread", open: Open = openWire) {
  return withImap(
    login,
    async (imap) => {
      const [folder, bin] = [await imap.folder(box), await imap.folder("bin")];
      if (!folder) throw new Error("this folder is gone");
      await imap.openToChange(folder);
      if (what === "unread") return imap.markRead(uid, false);
      if (!bin) throw new Error("this mailbox has no bin");
      await imap.move(uid, bin);
    },
    open,
  );
}

// ---------------------------------------------------------------- writing

export type NewMail = { to: string[]; cc: string[]; subject: string; text: string; answers: string | null; files: MailFile[] };

/** Sends it as this person. True if their Sent folder has a copy too. */
export async function sendMail(from: OwnMailbox, mail: NewMail, open: Open = openWire): Promise<boolean> {
  const email = asEmail({
    ...mail,
    id: `<${randomUUID()}@${from.user.split("@")[1]}>`,
    from: from.user,
    fromName: from.name,
    to: mail.to.join(", "),
    cc: mail.cc.join(", "),
  });
  await sendAs(from, [...new Set([...mail.to, ...mail.cc])], email, open);
  try {
    return await withImap(
      from,
      async (imap) => {
        const folder = await imap.folder("sent");
        if (folder) await imap.add(folder, email);
        return folder !== null;
      },
      open,
    );
  } catch {
    // It has gone out, so this must not look like a failure.
    return false;
  }
}

/** What the answer starts with: who gets it, and the email it answers below. */
export function startAnswer(mail: OwnMail, mine: string, toAll: boolean) {
  const others = (people: { address: string }[]) => [
    ...new Set(people.map((p) => p.address.toLowerCase()).filter((a) => a && a !== mine)),
  ];
  // Answering one of our own goes to the people we wrote to.
  const isOurs = mail.from.address.toLowerCase() === mine;
  const to = others(isOurs ? mail.to : mail.replyTo.length ? mail.replyTo : [mail.from]);
  const cc = toAll ? others([...(isOurs ? [] : mail.to), ...mail.cc]).filter((a) => !to.includes(a)) : [];
  const day = mail.at?.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "medium", timeStyle: "short" });
  return {
    to: to.join(", "),
    cc: cc.join(", "),
    subject: /^re:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`,
    text: `\n\n${day ? `On ${day}, ` : ""}${mail.from.name} wrote:\n${mail.text.slice(0, 20_000).replace(/^/gm, "> ")}`,
    answers: /^<[^<>\s]+>$/.test(mail.id) ? mail.id : "",
  };
}
