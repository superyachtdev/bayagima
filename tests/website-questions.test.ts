import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings, conversations, messages } from "@/db/schema";
import { makeNotice, MOST_A_DAY, sendNotice } from "@/lib/chat-notices";
import { askQuestion, readQuestion, readVisit } from "@/lib/guest-chat";
import { saveSettings } from "@/lib/hotel-settings";
import { forgetMessages, readConversation, readInbox, readTalk, reply, writeAsVisitor, writeFromPage } from "@/lib/inbox";

const NOW = new Date();
const later = (hours: number) => new Date(NOW.getTime() + hours * 3600_000);
const URL = "https://h.example";
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let sent: { to: string[]; subject: string; text: string; reply_to: string }[] = [];
let answer = () => Response.json({ id: "1" });

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(bookings).values({
    id: "v1", reference: "VVV234", roomTypeId: "villa", status: "confirmed", startsOn: "2027-03-01", endsOn: "2027-03-03",
    adults: 2, children: 0, name: "Bo", email: "bo@x.example", phone: "", note: "", currency: "usd", totalCents: 10000,
    terms: "", heldUntil: NOW, createdAt: NOW,
  });
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return answer();
  });
}, 30_000);
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  return cloudflare.dispose();
});

const ask = async (email: string, text: string, ip: string) => {
  const asked = await askQuestion(db, { name: " Cy\n Lee ", email, text }, ip, NOW);
  if (asked === "locked") throw new Error(asked);
  return asked;
};

describe("questions from people without a booking", () => {
  it("opens a chat of their own, which never belongs to a booking", async () => {
    // Even with the email of a guest, it stays apart.
    const { token, address } = await ask("Bo@x.example", "Is May free?", "1.1.1.1");
    expect(await readVisit(db, token, NOW)).toBeNull();
    expect(await readQuestion(db, token, NOW)).toEqual({ address, name: "Cy Lee", email: "bo@x.example" });
    expect(await readQuestion(db, address, NOW)).toBeNull();
    expect(await readQuestion(db, token, later(8 * 24))).toBeNull();
    const [{ conversation: c, reference }] = await readInbox(db, true);
    expect([c.channel, c.bookingId, reference]).toEqual(["visitor", null, null]);
  });

  it("lets one network start five in a while", async () => {
    for (let i = 0; i < 5; i++) await ask("a@x.example", "Hi", "2.2.2.2");
    expect(await askQuestion(db, { name: "A", email: "a@x.example", text: "Hi" }, "2.2.2.2", NOW)).toBe("locked");
  });

  it("emails our answer, and says so when that failed", async () => {
    const { address } = await ask("cy@x.example", "Is there a cook?", "3.3.3.3");
    const { id } = (await readInbox(db, false)).find((l) => l.conversation.address === address)!.conversation;
    sent = [];
    expect(await reply(db, id, { text: "Yes, every day.", who: "Nim", url: URL }, NOW)).toBeNull();
    expect(sent[0]).toMatchObject({ to: ["cy@x.example"], reply_to: "contact@bayagima.com" });
    expect(sent[0].text).toContain("Yes, every day.");
    answer = () => Response.json({ message: "No such address" }, { status: 422 });
    await reply(db, id, { text: "Hello?", who: "Nim", url: URL }, NOW);
    answer = () => Response.json({ id: "1" });
    expect((await readConversation(db, id))!.list.map((m) => m.error)).toEqual([null, null, "No such address (422)"]);
    await forgetMessages(db, [], ["CY@x.example"]);
    expect(await readTalk(db, "visitor", address)).toEqual([]);
  });
});

describe("emails to us about the website's chat", () => {
  it("go to both addresses, and tell a booking from none", async () => {
    sent = [];
    await writeFromPage(db, "v1", "Is there a cot?", NOW);
    await sendNotice(await makeNotice(db, "page", "v1", URL, NOW));
    const { address } = await ask("di@x.example", "Is July free?", "4.4.4.4");
    await sendNotice(await makeNotice(db, "visitor", address, URL, NOW));
    expect(sent.map((s) => [s.subject, s.reply_to])).toEqual([
      ["Message from Bo, villa booking VVV234", "bo@x.example"],
      ["Question from Cy Lee, no booking", "di@x.example"],
    ]);
    expect(sent[0].to).toEqual(["contact@bayagima.com", "tim.wood@bayagima.com"]);
    expect(sent[0].text).toContain("Is there a cot?");
    expect(sent[0].text).toMatch(/https:\/\/h\.example\/staff\/guests\/messages\?id=\d+/);
  });

  it("stop after many in one day, and when nobody wants them", async () => {
    const from = { address: "many", name: "Ed", email: "ed@x.example" };
    const noticeOf = async () => {
      await writeAsVisitor(db, from, "Hi", later(48));
      return (await makeNotice(db, "visitor", "many", URL, later(48)))?.email.text;
    };
    expect(await noticeOf()).not.toContain("the last of these emails");
    const [{ id }] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.address, "many"));
    // With an answer from us at the end, which does not count, so that they can go on writing.
    const more = (who: string) => db.insert(messages).values({ conversationId: id, who, text: "Hi", at: later(48) });
    await db.batch([more(""), ...Array.from({ length: MOST_A_DAY - 3 }, () => more("")), more("Nim")]);
    expect(await noticeOf()).toContain("the last of these emails");
    expect(await noticeOf()).toBeUndefined();
    await saveSettings(db, { chatEmails: [] });
    expect(await makeNotice(db, "page", "v1", URL, NOW)).toBeNull();
  });
});
