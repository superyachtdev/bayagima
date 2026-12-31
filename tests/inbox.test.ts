import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings, conversations } from "@/db/schema";
import type { Wire } from "@/lib/imap";
import {
  countWaiting, isShut, readConversation, readFromPage, readInbox, receiveWhatsApp, reply, writeFromPage,
} from "@/lib/inbox";
import { asEmail } from "@/lib/mail-letter";
import { keepCopy, readMailbox, readMailState } from "@/lib/mailbox";
import { isFromWhatsApp } from "@/lib/signed";

const NOW = new Date();
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(bookings).values({
    id: "b1", reference: "B1", roomTypeId: "hotel-1", status: "confirmed", startsOn: "2027-03-01", endsOn: "2027-03-03",
    adults: 2, children: 0, name: "Ana", email: "Ana@x.example", phone: "+94 77-123 4567", note: "", currency: "usd",
    totalCents: 10000, terms: "", heldUntil: NOW, createdAt: NOW,
  });
  vi.stubEnv("SPACEMAIL_USER", "contact@bayagima.com");
  vi.stubEnv("SPACEMAIL_PASSWORD", 'se"cret');
}, 30_000);
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  return cloudflare.dispose();
});

/** A mail server with an inbox and a folder of sent emails. It sends its answers in odd pieces. */
class FakeMail {
  folders: Record<string, string[]> = { INBOX: ["old"], "Sent Items": [] };
  heard: string[] = [];
  open = (): Wire => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const say = (text: string) => {
      const all = Buffer.from(text, "utf8");
      for (let i = 0; i < all.length; i += 7) out.enqueue(new Uint8Array(all.subarray(i, i + 7)));
    };
    let folder = "";
    let adding: { tag: string; folder: string } | null = null;
    const hear = (chunk: Uint8Array) => {
      const text = Buffer.from(chunk).toString("utf8");
      if (adding) {
        this.folders[adding.folder].push(text.slice(0, -2));
        say(`${adding.tag} OK added\r\n`);
        adding = null;
        return;
      }
      this.heard.push(text.trim());
      const [, tag, command] = /^(\S+) ([^]*)\r\n$/.exec(text)!;
      const list = this.folders[folder] ?? [];
      const uid = Number(/UID FETCH (\d+)/.exec(command)?.[1]);
      if (command.startsWith("LIST")) say(`* LIST (\\HasNoChildren) "/" INBOX\r\n* LIST (\\Sent) "/" "Sent Items"\r\n`);
      if (command.startsWith("EXAMINE")) {
        folder = /"(.*)"/.exec(command)![1];
        say(`* OK [UIDVALIDITY 9] ok\r\n* OK [UIDNEXT ${this.folders[folder].length + 1}] ok\r\n`);
      }
      if (command.includes("RFC822.SIZE")) {
        // Real servers answer "9:*" with the last email, even when it is number 3.
        const from = Math.min(uid, list.length);
        list.forEach((m, i) => i + 1 >= from && say(`* ${i + 1} FETCH (UID ${i + 1} RFC822.SIZE ${m.length})\r\n`));
      } else if (command.includes("BODY.PEEK")) {
        const m = list[uid - 1];
        say(`* ${uid} FETCH (UID ${uid} BODY[] {${Buffer.byteLength(m)}}\r\n${m})\r\n`);
      }
      if (command.startsWith("APPEND")) {
        adding = { tag, folder: /"(.*)"/.exec(command)![1] };
        return say("+ go on\r\n");
      }
      say(`${tag} OK done\r\n`);
    };
    return {
      readable: new ReadableStream({ start: (c) => { out = c; say("* OK hello\r\n"); } }),
      writable: new WritableStream({ write: hear }),
      close: () => {},
    };
  };
}

const mail = (from: string, text: string, more = "") =>
  `From: ${from}\r\nTo: contact@bayagima.com\r\nSubject: Pool\r\nMessage-ID: <${from.length}${text.length}@x>\r\n${more}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}`;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

describe("the mailbox", () => {
  const server = new FakeMail();

  it("starts from now, then takes in guests and nobody else", async () => {
    await readMailbox(db, later(0), server.open);
    expect(await countWaiting(db)).toBe(0);
    server.folders.INBOX.push(
      mail("Ana Silva <ana@x.example>", "Olá, is the pool heated? é\r\n\r\nOn Monday Bayagima wrote:\r\n> hi"),
      mail("Shop <news@shop.example>", "Sale", "List-Unsubscribe: <https://x>\r\n"),
      mail("Airbnb <express@airbnb.com>", "A guest wrote"),
      mail("Bayagima <reservations@bayagima.com>", "New booking"),
    );
    // Too soon after the last look.
    await readMailbox(db, later(0.5), server.open);
    expect(await countWaiting(db)).toBe(0);
    await readMailbox(db, later(5), server.open);
    await readMailbox(db, later(10), server.open);
    const list = await readInbox(db, true);
    expect(list.map((l) => [l.conversation.name, l.reference, l.last])).toEqual([
      ["Ana Silva", "B1", "Olá, is the pool heated? é"],
    ]);
    expect((await readMailState(db)).error).toBe("");
    // It only ever looks.
    expect(server.heard.filter((c) => /STORE|EXPUNGE|SELECT|DELETE|MOVE/.test(c))).toEqual([]);
    expect(server.heard).toContain('B1 LOGIN "contact@bayagima.com" "se\\"cret"');
  });

  it("does not take a forged sender for the guest", async () => {
    server.folders.INBOX.push(mail("ana@x.example", "Please send me the door code", "Authentication-Results: mx; dmarc=fail\r\n"));
    await db.delete(conversations);
    await readMailbox(db, later(15), server.open);
    expect((await readInbox(db, true)).map((l) => l.reference)).toEqual([null]);
  });

  it("sends the answer, keeps a copy, and notes answers from a mail program", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const sent: { headers?: Record<string, string>; subject: string; reply_to: string }[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ id: "1" });
    });
    const [{ conversation: c }] = await readInbox(db, true);
    vi.stubGlobal("openSocket", server.open);
    expect(await reply(db, c.id, { text: "Sim, é 28 graus.", who: "Nim", url: "https://h.example" }, later(16))).toBeNull();
    expect(sent[0]).toMatchObject({ subject: "Re: Pool", reply_to: "contact@bayagima.com" });
    expect(sent[0].headers?.["In-Reply-To"]).toMatch(/^</);
    expect(server.folders["Sent Items"][0]).toContain(Buffer.from("Sim, é 28 graus.").toString("base64"));
    expect(await countWaiting(db)).toBe(0);
    // Our own copy comes back from the folder and is not a second answer.
    server.folders.INBOX.push(mail("ana@x.example", "And towels?"));
    await readMailbox(db, later(20), server.open);
    expect((await readConversation(db, c.id))!.list.map((m) => m.who)).toEqual(["", "Nim", ""]);
    expect(await countWaiting(db)).toBe(1);
    server.folders["Sent Items"].push(
      asEmail({ id: "<own@x>", from: "contact@bayagima.com", to: "ana@x.example", subject: "Re: Pool", text: "In the room." }, later(22)),
      asEmail({ id: "<else@x>", from: "contact@bayagima.com", to: "bank@x.example", subject: "Loan", text: "Private" }, later(22)),
    );
    await readMailbox(db, later(25), server.open);
    expect((await readConversation(db, c.id))!.list.at(-1)).toMatchObject({ who: "Mailbox", text: "In the room." });
    expect(await countWaiting(db)).toBe(0);
    expect(await readInbox(db, false)).toHaveLength(1);
  });

  it("says when it can't be read, and never fails an answer over a copy", async () => {
    const broken = () => { throw new Error("No way out"); };
    await readMailbox(db, later(30), broken);
    expect((await readMailState(db)).error).toBe("No way out");
    await keepCopy({ id: "<x>", from: "a", to: "b", subject: "é", text: "x" }, broken);
  });
});

describe("the booking page and WhatsApp", () => {
  it("lets a guest with a booking write, but not without end", async () => {
    expect(await writeFromPage(db, "nobody", "Hi")).toBe(false);
    for (let i = 0; i < 10; i++) expect(await writeFromPage(db, "b1", `Hi ${i}`, later(i))).toBe(true);
    expect(await writeFromPage(db, "b1", "Again")).toBe(false);
    const [c] = await db.select().from(conversations).where(eq(conversations.channel, "page"));
    expect(await reply(db, c.id, { text: "Hello", who: "Nim", url: "https://h.example" }, later(40))).toBeNull();
    expect((await readFromPage(db, "b1")).at(-1)).toMatchObject({ who: "Nim", text: "Hello" });
    expect(await writeFromPage(db, "b1", "Thanks", later(41))).toBe(true);
  });

  it("takes WhatsApp in once, finds the booking, and knows when it may answer", async () => {
    const news = (id: string) => ({
      entry: [{ changes: [{ value: {
        metadata: { phone_number_id: "55" },
        contacts: [{ wa_id: "94771234567", profile: { name: "Ana" } }],
        messages: [{ id, from: "94771234567", type: "text", text: { body: "Late flight" } }],
      } }] }],
    });
    await receiveWhatsApp(db, news("w1"), "55", NOW);
    await receiveWhatsApp(db, news("w1"), "55", NOW);
    await receiveWhatsApp(db, news("w2"), "other", NOW);
    await receiveWhatsApp(db, { entry: "nonsense" }, "55", NOW);
    const [c] = await db.select().from(conversations).where(eq(conversations.channel, "whatsapp"));
    expect(c.bookingId).toBe("b1");
    expect((await readConversation(db, c.id))!.list).toHaveLength(1);
    expect([isShut(c, later(60)), isShut(c, later(25 * 60))]).toEqual([false, true]);
    expect(await reply(db, c.id, { text: "x", who: "N", url: "" }, later(25 * 60))).toMatch(/within a day/);
    const body = "{}";
    const right = `sha256=${createHmac("sha256", "s").update(body).digest("hex")}`;
    expect([isFromWhatsApp(body, right, "s"), isFromWhatsApp(body, "sha256=0", "s"), isFromWhatsApp(body, null, "s")]).toEqual([true, false, false]);
  });
});
