import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { hotelSettings } from "@/db/schema";
import { updateRate } from "@/lib/exchange-rate";
import { readSettings, saveSettings } from "@/lib/hotel-settings";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
let asked: string[];

/** What each source says. Null means it is down. */
function sources(first: number | null, second: number | null, date = "2027-02-03") {
  asked = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(new URL(url).hostname);
    const isFirst = url.includes("frankfurter");
    const rate = isFirst ? first : second;
    if (rate === null) return new Response("Down", { status: 503 });
    return Response.json(
      isFirst
        ? [{ date, base: "USD", quote: "LKR", rate }]
        : { result: "success", rates: { USD: 1, LKR: rate } },
    );
  });
}
const rate = async () => (await readSettings(db)).rupees;
/** Ten in the morning in Sri Lanka. */
const at = (day: string, time = "04:30") => new Date(`${day}T${time}:00Z`);

beforeAll(async () => {
  cloudflare = await getPlatformProxy<Required<CloudflareEnv>>({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
});
beforeEach(async () => {
  await db.delete(hotelSettings);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => cloudflare.dispose());

describe("the exchange rate", () => {
  it("replaces a rate typed by hand, and asks once a day", async () => {
    await saveSettings(db, { rupees: 182 });
    sources(333.874, 333.5);
    await updateRate(db, at("2027-02-03"));
    expect(await rate()).toBe(333.87);
    expect(asked).toEqual(["api.frankfurter.dev"]);

    sources(335, 335);
    await updateRate(db, at("2027-02-03", "15:00"));
    // Three in the morning in Sri Lanka still counts as the day before.
    await updateRate(db, at("2027-02-03", "21:30"));
    expect(asked).toEqual([]);
    await updateRate(db, at("2027-02-03", "22:45"));
    expect(await rate()).toBe(335);
  });

  it("uses the second source when the first is down or old", async () => {
    sources(null, 330);
    await updateRate(db, at("2027-02-03"));
    expect(await rate()).toBe(330);
    sources(340, 331, "2027-01-20");
    await updateRate(db, at("2027-02-04"));
    expect(await rate()).toBe(331);
  });

  it("keeps the last rate when both are down, and tries again an hour later", async () => {
    sources(330, 330);
    await updateRate(db, at("2027-02-03"));
    sources(null, null);
    await updateRate(db, at("2027-02-04"));
    expect(await rate()).toBe(330);
    sources(332, 332);
    await updateRate(db, at("2027-02-04", "04:45"));
    expect(asked).toEqual([]);
    await updateRate(db, at("2027-02-04", "05:30"));
    expect(await rate()).toBe(332);
  });

  it("believes a jump only when both sources say so", async () => {
    sources(330, 330);
    await updateRate(db, at("2027-02-03"));
    sources(500, 331);
    await updateRate(db, at("2027-02-04"));
    expect(await rate()).toBe(331);
    sources(500, null);
    await updateRate(db, at("2027-02-05"));
    expect(await rate()).toBe(331);
    sources(3, 33000);
    await updateRate(db, at("2027-02-06"));
    expect(await rate()).toBe(331);
    sources(400, 402);
    await updateRate(db, at("2027-02-07"));
    expect(await rate()).toBe(400);
  });
});
