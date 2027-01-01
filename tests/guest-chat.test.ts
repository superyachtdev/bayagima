import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings, chatTries, chatVisits } from "@/db/schema";
import { dropOldChats, leaveChat, networkOf, openChat, readVisit } from "@/lib/guest-chat";
import { readFromPage, readInbox, writeFromPage } from "@/lib/inbox";

const NOW = new Date();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  const booking = {
    roomTypeId: "hotel-1", status: "confirmed" as const, startsOn: "2027-03-01", endsOn: "2027-03-03", adults: 2,
    children: 0, name: "Ana", email: "Ana@x.example", phone: "", note: "", currency: "usd", totalCents: 10000,
    terms: "", heldUntil: NOW, createdAt: NOW,
  };
  for (const own of [
    { id: "b1", reference: "ABC234" },
    { id: "v1", reference: "VVV234", roomTypeId: "villa", email: "bo@x.example", name: "Bo" },
    { id: "gone", reference: "GGG234", status: "cancelled" as const },
    { id: "r1", reference: "RRR111", groupId: "r1" },
    { id: "r2", reference: "RRR222", groupId: "r1" },
    { id: "r3", reference: "RRR333", groupId: "r1", email: "other@x.example" },
  ]) await db.insert(bookings).values({ ...booking, ...own });
}, 30_000);
afterAll(() => cloudflare.dispose());

const open = (email: string, reference: string, ip: string, now = NOW) => openChat(db, { email, reference }, ip, now);
const visit = async (email: string, reference: string, ip: string) => {
  const opened = await open(email, reference, ip);
  return typeof opened === "string" ? opened : (await readVisit(db, opened.token, NOW))?.id;
};

describe("the chat behind Message us", () => {
  it("opens with the email and reference of a booking that stands, hotel or villa", async () => {
    expect(await visit(" ana@X.example ", "abc 234", "1.1.1.1")).toBe("b1");
    expect(await visit("bo@x.example", "VVV234", "1.1.1.1")).toBe("v1");
    expect(await visit("ana@x.example", "VVV234", "1.1.1.1")).toBe("wrong");
    expect(await visit("ana@x.example", "GGG234", "1.1.1.1")).toBe("wrong");
    expect(await visit("", "", "1.1.1.1")).toBe("wrong");
  });

  it("shares the chat of rooms booked together, but not with someone else's email", async () => {
    expect(await visit("ana@x.example", "RRR222", "1.1.1.2")).toBe("r1");
    expect(await visit("other@x.example", "RRR333", "1.1.1.2")).toBe("r3");
  });

  it("puts villa messages in the inbox, marked as such", async () => {
    expect(await writeFromPage(db, "v1", "Is there a cot?", NOW)).toBe(true);
    expect(await writeFromPage(db, "gone", "Hi", NOW)).toBe(false);
    expect((await readFromPage(db, "v1")).map((m) => m.text)).toEqual(["Is there a cot?"]);
    expect((await readInbox(db, true)).map((l) => [l.reference, l.isVilla])).toEqual([["VVV234", true]]);
  });

  it("locks after five wrong tries, and a right one in between does not start afresh", async () => {
    const ip = "2.2.2.2";
    for (let i = 0; i < 4; i++) expect(await open("ana@x.example", `NO${i}`, ip)).toBe("wrong");
    expect(await open("ana@x.example", "ABC234", ip)).toHaveProperty("token");
    expect(await open("ana@x.example", "NO5", ip)).toBe("locked");
    expect(await open("ana@x.example", "ABC234", ip, later(10))).toBe("locked");
    // Others get in meanwhile, and so does this one after the wait.
    expect(await open("ana@x.example", "ABC234", "2.2.2.3")).toHaveProperty("token");
    expect(await open("ana@x.example", "ABC234", ip, later(16))).toHaveProperty("token");
  });

  it("does not let many tries at once past the limit", async () => {
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => open("ana@x.example", `X${i}`, "3.3.3.3")));
    expect(all.filter((a) => a === "wrong")).toHaveLength(4);
  });

  it("counts one IPv6 network as one visitor", () => {
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:0db8:1:2:3:4:5:6"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("10.0.0.1")).toBe("10.0.0.1");
  });

  it("ends after a day, or when the guest leaves it, and is cleaned up", async () => {
    const opened = await open("ana@x.example", "ABC234", "4.4.4.4");
    if (typeof opened === "string") throw new Error(opened);
    expect(await readVisit(db, "b1", NOW)).toBeNull();
    expect(await readVisit(db, opened.token, later(23 * 60))).toEqual({ id: "b1", reference: "ABC234" });
    expect(await readVisit(db, opened.token, later(25 * 60))).toBeNull();
    await leaveChat(db, opened.token);
    expect(await readVisit(db, opened.token, NOW)).toBeNull();
    await dropOldChats(db, later(25 * 60));
    expect([await db.$count(chatVisits), await db.$count(chatTries)]).toEqual([0, 0]);
  });
});
