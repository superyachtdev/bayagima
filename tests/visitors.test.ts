import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings, charges, payments, staff } from "@/db/schema";
import { todayInSriLanka } from "@/lib/dates";
import { needsAnswer, readOpenDisputes, saveDispute } from "@/lib/disputes";
import { readSettings } from "@/lib/hotel-settings";
import { journalAsCsv, readJournal } from "@/lib/journal";
import { isPushAddress, joinPhone, pass, publicKey, tellPhones } from "@/lib/push";
import { correctWords, countWords, findWords, missingWords, readWords, saveWords } from "@/lib/translations";
import { asKey, isWords, say } from "@/lib/words";

const NOW = new Date();
const TODAY = todayInSriLanka(NOW);
let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => {
  vi.unstubAllGlobals();
  return cloudflare.dispose();
});

describe("other languages", () => {
  it("translates around numbers, and keeps the space around a text", () => {
    expect(asKey(" $1,039.50 for\n 3 nights ")).toEqual({ key: "$#1 for #2 nights", numbers: ["1,039.50", "3"] });
    expect(say(" 3 nights from 12 May ", { "#1 nights from #2 May": "ab #2. Mai, #1 Nächte" })).toBe(" ab 12. Mai, 3 Nächte ");
    expect([say("Hello", {}), say("constructor", {})]).toEqual([null, null]);
    expect([isWords("#1"), isWords("$#1"), isWords("Ok"), isWords("あい")]).toEqual([false, false, true, true]);
  });

  it("leaves alone what a person corrected", async () => {
    await saveWords(db, "de", new Map([["The Villa", "Die Villa"], ["Reserve", "Reservieren"]]));
    await correctWords(db, "de", "Reserve", "Buchen");
    await saveWords(db, "de", new Map([["Reserve", "Nein"], ["The Villa", "Villa"]]));
    expect(await readWords(db, "de")).toEqual({ "The Villa": "Villa", Reserve: "Buchen" });
    expect(await missingWords(db, "de", ["Reserve", "New"])).toEqual(["New"]);
    expect((await findWords(db, "de", "buch")).map((w) => w.source)).toEqual(["Reserve"]);
    expect((await countWords(db, ["de", "fr"])).get("de")).toBe(2);
  });
});

describe("notes on phones", () => {
  it("only knocks on the servers of browsers, signed, and forgets phones that left", async () => {
    expect(["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x"].every(isPushAddress)).toBe(true);
    expect(["http://fcm.googleapis.com/x", "https://evil.example/x", "https://googleapis.com.evil.example/", "x"].some(isPushAddress)).toBe(false);
    const key = await publicKey(db);
    expect(await publicKey(db)).toBe(key);
    const [owner] = await db.select().from(staff).limit(1);
    const id = owner?.id ?? 1;
    const good = "https://fcm.googleapis.com/fcm/send/good";
    await joinPhone(db, id, good);
    await joinPhone(db, id, "https://fcm.googleapis.com/fcm/send/gone");
    const knocked: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      knocked.push([url, init]);
      return new Response(null, { status: url.endsWith("gone") ? 410 : 201 });
    });
    await tellPhones(db, "bookings");
    await tellPhones(db, "bookings");
    expect(knocked.map(([url]) => url.split("/").at(-1)).sort()).toEqual(["gone", "good", "good"]);
    // Nothing about guests goes along.
    expect(knocked[0][1].body).toBeUndefined();

    // The signature is one that browsers' servers accept.
    const { pushKeys } = await readSettings(db);
    const [, token] = /^vapid t=([^,]+), k=/.exec(await pass(pushKeys!, good, "https://h.example", NOW))!;
    const [head, body, signature] = token.split(".");
    const curve = { name: "ECDSA", namedCurve: "P-256" };
    const open = await crypto.subtle.importKey("raw", Buffer.from(key, "base64url"), curve, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, open, Buffer.from(signature, "base64url"), Buffer.from(`${head}.${body}`))).toBe(true);
    expect(JSON.parse(Buffer.from(body, "base64url").toString()).aud).toBe("https://fcm.googleapis.com");
  });
});

describe("money", () => {
  it("keeps disputes until they are over, whatever order the news comes in", async () => {
    await db.insert(bookings).values({
      id: "d1", reference: "D1", roomTypeId: "hotel-1", status: "confirmed", startsOn: TODAY, endsOn: "2099-01-01",
      adults: 2, children: 0, name: "Ana", email: "", phone: "", note: "", currency: "usd", totalCents: 0, terms: "",
      heldUntil: NOW, createdAt: NOW, stripePayment: "pi_1", extrasCents: 1180, paidCents: 1180,
    });
    const news = (status: string) =>
      ({ id: "dp_1", amount: 5000, currency: "usd", reason: "fraudulent", status, payment_intent: "pi_1", evidence_details: { due_by: 2_000_000_000 } }) as unknown as Stripe.Dispute;
    await saveDispute(db, news("needs_response"));
    const [open] = await readOpenDisputes(db);
    expect([open.booking?.id, needsAnswer(open.dispute)]).toEqual(["d1", true]);
    await saveDispute(db, news("lost"));
    await saveDispute(db, news("under_review"));
    expect(await readOpenDisputes(db)).toEqual([]);
  });

  it("writes a journal in which every day adds up", async () => {
    await db.insert(charges).values({ bookingId: "d1", bill: 1, day: TODAY, at: NOW, who: "N", kind: "food", what: "Curry", cents: 1180 });
    await db.insert(payments).values({ bookingId: "d1", bill: 1, day: TODAY, at: NOW, who: "N", method: "card machine", cents: 1180 });
    const settings = await readSettings(db);
    const entries = await readJournal(db, { start: TODAY, end: TODAY }, settings, TODAY);
    expect(entries.map((e) => e.about).sort()).toEqual(["Income", "Payments"]);
    for (const e of entries) expect(e.lines.reduce((sum, l) => sum + l.cents, 0)).toBe(0);
    const [income] = entries.filter((e) => e.about === "Income");
    expect(income.lines.find((l) => l.account === "vat")?.cents).toBe(-180);
    const xero = journalAsCsv(entries, { vat: "820" }, "xero");
    expect(xero.split("\r\n")[0]).toContain('"*AccountCode"');
    expect(xero).toContain('"VAT","820","Tax Exempt",-1.8');
    expect(journalAsCsv(entries, {}, "quickbooks")).toContain('"Card machine",11.8,""');
  });
});
