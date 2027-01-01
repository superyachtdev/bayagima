import { migrate } from "drizzle-orm/d1/migrator";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db";
import { bookings } from "@/db/schema";
import { countWebsiteBookings, isAdsKey, lastAds, readAds, saveAds, sum } from "@/lib/ads";
import { adsScript } from "@/lib/ads-script";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => cloudflare.dispose());

/** Runs the script as Google Ads would, with one day of ads in January 2027. */
function run(code = 200) {
  const queries: string[] = [];
  const sent: { url: string; options: { headers: Record<string, string>; payload: string } }[] = [];
  // Large numbers can come as text.
  const metrics = { impressions: "40", clicks: 3, costMicros: "6150000", conversions: 1, conversionsValue: 1750.5 };
  const AdsApp = {
    currentAccount: () => ({
      getName: () => "Bayagima",
      getCustomerId: () => "131-540-6394",
      getCurrencyCode: () => "NZD",
      getTimeZone: () => "Pacific/Auckland",
    }),
    search: (query: string) => {
      queries.push(query);
      const row = {
        metrics,
        segments: { date: "2027-01-02" },
        campaign: { name: "Campaign #1", status: "ENABLED" },
        searchTermView: { searchTerm: "villa ahangama" },
        adGroupCriterion: { keyword: { text: "ahangama villa" } },
      };
      // The same search in two groups of ads.
      const rows = !query.includes("2027-01-01") ? [] : query.includes("FROM search_term_view") ? [row, row] : [row];
      return { hasNext: () => rows.length > 0, next: () => rows.shift() };
    },
  };
  const UrlFetchApp = {
    fetch: (url: string, options: (typeof sent)[number]["options"]) => {
      sent.push({ url, options });
      return { getResponseCode: () => code, getContentText: () => "No" };
    },
  };
  const Utilities = { formatDate: () => "2027-01-02" };
  new Function("AdsApp", "UrlFetchApp", "Utilities", "console", `${adsScript("https://h.example", "secret")}\nmain();`)(
    AdsApp, UrlFetchApp, Utilities, { log: () => {} },
  );
  return { queries, sent };
}

describe("numbers from Google Ads", () => {
  it("come from the script as we read them", async () => {
    const { queries, sent } = run();
    expect(sent[0].url).toBe("https://h.example/google-ads");
    expect(isAdsKey(sent[0].options.headers["x-ads-key"], "secret")).toBe(true);
    expect(queries).toHaveLength(16);
    expect(queries.filter((q) => q.includes("BETWEEN '2026-10-01' AND '2026-10-31'"))).toHaveLength(4);

    const now = new Date("2027-01-02T10:00:00Z");
    expect(await lastAds(db)).toBeNull();
    // Twice, because every run sends the same months again.
    for (let i = 0; i < 2; i++) expect(await saveAds(db, JSON.parse(sent[0].options.payload), now)).toBe(true);
    const ads = (await readAds(db, "2027-01"))!;
    expect(ads).toMatchObject({ currency: "NZD", number: "131-540-6394" });
    expect(sum(ads.days)).toEqual({ name: "", shown: 40, clicks: 3, micros: 6_150_000, bookings: 1, value: 1750.5 });
    expect(ads.searches).toMatchObject([{ name: "villa ahangama", clicks: 6, bookings: 2 }]);
    expect(await lastAds(db)).toEqual(now);
    // There were no ads then.
    expect(await readAds(db, "2026-12")).toBeNull();
  });

  it("say so in Google Ads when we don't take them", () => {
    expect(() => run(403)).toThrow("The backend did not take the numbers (403)");
  });

  it("need the key and the right form", async () => {
    expect([isAdsKey("", ""), isAdsKey(null, ""), isAdsKey("secreT", "secret"), isAdsKey(null, "secret")]).toEqual([false, false, false, false]);
    expect(await saveAds(db, { months: [] })).toBe(false);
  });

  it("stand beside all paid bookings of the website in that month", async () => {
    const stay = (id: string, more: Partial<typeof bookings.$inferInsert>) =>
      db.insert(bookings).values({
        id, reference: id, roomTypeId: "hotel-1", status: "confirmed", startsOn: "2027-03-01", endsOn: "2027-03-03",
        adults: 2, children: 0, name: "Ana", email: "", phone: "", note: "", currency: "usd", totalCents: 100, paidCents: 100,
        terms: "", heldUntil: new Date(), createdAt: new Date("2027-01-10T00:00:00Z"), ...more,
      });
    await stay("a", {});
    await stay("b", { source: "staff" });
    await stay("c", { paidCents: 0, status: "expired" });
    // Already February in Sri Lanka.
    await stay("d", { createdAt: new Date("2027-01-31T20:00:00Z") });
    expect(await countWebsiteBookings(db, "2027-01")).toBe(1);
  });
});
