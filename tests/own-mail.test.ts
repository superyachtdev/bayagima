import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/db";
import { ownMailboxes, staff } from "@/db/schema";
import type { Wire } from "@/lib/imap";
import { asPage, connectMailbox, forgetMailbox, listMail, readMail, readOwnMailbox, sendMail, startAnswer } from "@/lib/own-mail";
import { removeStaff, resetPassword } from "@/lib/staff";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(staff).values([{ id: 7, name: "Tim", username: "tim" }, { id: 8, name: "Nim", username: "nim" }]);
  vi.stubEnv("OWNER_PASSWORD", "a-long-owner-password");
}, 30_000);
afterAll(() => {
  vi.unstubAllEnvs();
  return cloudflare.dispose();
});

const EMAIL = [
  "From: Ana <ana@x.example>", "Reply-To: office@x.example", "To: tim@h.example, bo@x.example", "Subject: Paint", "Message-ID: <1@x>",
  "Content-Type: text/html", "", "<p>Hi</p><img src=https://x.example/a.gif>",
].join("\r\n");

/** Answers as Spacemail would, and keeps what it heard. */
function server(refuse = "") {
  const heard: string[] = [];
  const open = (port?: number): Wire => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const say = (text: string) => out.enqueue(new Uint8Array(Buffer.from(text)));
    let adding = "";
    let inData = false;
    const hear = (chunk: Uint8Array) => {
      const text = Buffer.from(chunk).toString();
      heard.push(text.trimEnd());
      if (port === 465) {
        if (inData) return void ((inData = false), say("250 ok\r\n"));
        if (text.startsWith("DATA")) return void ((inData = true), say("354 go\r\n"));
        if (refuse && text.includes(refuse)) return say("550 no such person\r\n");
        return say(text.startsWith("EHLO") ? "250-hello\r\n250 AUTH PLAIN\r\n" : "250 ok\r\n");
      }
      if (adding) return void (say(`${adding} OK\r\n`), (adding = ""));
      const [tag, command] = text.split(" ");
      if (text.includes("wrong")) return say(`${tag} NO [AUTHENTICATIONFAILED] no\r\n`);
      if (command === "LIST") say('* LIST (\\Sent) "/" Sent\r\n');
      if (command === "SELECT") say("* 1 EXISTS\r\n");
      if (text.includes("SIZE")) say(`* 1 FETCH (UID 5 RFC822.SIZE ${EMAIL.length})\r\n`);
      else if (text.includes("PEEK")) say(`* 1 FETCH (UID 5 FLAGS () BODY[] {${EMAIL.length}}\r\n${EMAIL})\r\n`);
      if (command === "APPEND") return void ((adding = tag), say("+ go\r\n"));
      say(`${tag} OK\r\n`);
    };
    return {
      readable: new ReadableStream({ start: (c) => { out = c; say(port === 465 ? "220 hi\r\n" : "* OK hi\r\n"); } }),
      writable: new WritableStream({ write: hear }),
      close: () => {},
    };
  };
  return { heard, open };
}
const TIM = { user: "tim@h.example", password: "a-secret-word", name: "Tim" };

describe("someone's own mailbox", () => {
  it("connects only with the right password, and keeps it locked for that person", async () => {
    const { open } = server();
    expect(await connectMailbox(db, 7, { ...TIM, password: "wrong" }, open)).toMatch(/didn’t accept/);
    expect(await readOwnMailbox(db, 7)).toBeNull();
    expect(await connectMailbox(db, 7, TIM, open)).toBeNull();
    expect(await readOwnMailbox(db, 7)).toEqual(TIM);
    expect(await readOwnMailbox(db, 8)).toBeNull();
    const [row] = await db.select().from(ownMailboxes);
    expect(JSON.stringify(row)).not.toContain(TIM.password);
    // Copied to someone else's login it doesn't open, nor after the owner's password changed.
    await db.insert(ownMailboxes).values({ ...row, staffId: 8 });
    expect(await readOwnMailbox(db, 8)).toBeNull();
    vi.stubEnv("OWNER_PASSWORD", "another-owner-password");
    expect(await readOwnMailbox(db, 7)).toBeNull();
    vi.stubEnv("OWNER_PASSWORD", "a-long-owner-password");
  });

  it("comes off when someone else sets the password or removes the login", async () => {
    const { open } = server();
    await resetPassword(db, 7);
    expect(await readOwnMailbox(db, 7)).toBeNull();
    await connectMailbox(db, 7, TIM, open);
    await forgetMailbox(db, 7);
    expect(await readOwnMailbox(db, 7)).toBeNull();
    await connectMailbox(db, 7, TIM, open);
    await removeStaff(db, 7);
    expect(await readOwnMailbox(db, 7)).toBeNull();
  });

  it("reads, and starts an answer to the right people", async () => {
    const { heard, open } = server();
    const { list, more } = await listMail(TIM, { box: "inbox", page: 1, words: "" }, open);
    expect([list.length, more, list[0].seen, list[0].from.name, list[0].subject]).toEqual([1, false, false, "Ana", "Paint"]);
    const mail = (await readMail(TIM, "inbox", 5, open))!;
    expect(heard.at(-2)).toMatch(/UID STORE 5 \+FLAGS \(\\Seen\)$/);
    expect(startAnswer(mail, TIM.user, false)).toMatchObject({ to: "office@x.example", cc: "", subject: "Re: Paint", answers: "<1@x>" });
    expect(startAnswer(mail, TIM.user, true).cc).toBe("bo@x.example");
    expect(asPage(mail.html!, false)).not.toMatch(/img-src[^;]*https/);
    expect(asPage(mail.html!, true)).toMatch(/img-src data: https:;/);
  });

  it("sends as that person and keeps a copy, or says that it did not go out", async () => {
    const mail = { to: ["ana@x.example"], cc: ["bo@x.example"], subject: "Olá", text: ".Hi", answers: null, files: [{ name: "é(1).txt", type: "text/plain", content: Buffer.from("x") }] };
    const { heard, open } = server();
    expect(await sendMail(TIM, mail, open)).toBe(true);
    expect(heard).toEqual(expect.arrayContaining(["MAIL FROM:<tim@h.example>", "RCPT TO:<ana@x.example>", "RCPT TO:<bo@x.example>"]));
    const email = heard.find((h) => h.startsWith("Message-ID"))!;
    expect(email).toContain('From: "Tim" <tim@h.example>');
    expect(email).toContain("filename*=UTF-8''%C3%A9%281%29.txt");
    const no = server("bo@x");
    await expect(sendMail(TIM, mail, no.open)).rejects.toThrow("550 no such person");
    expect(no.heard.some((h) => h.startsWith("DATA"))).toBe(false);
  });
});
