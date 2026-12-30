import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { calendarBlocks, calendarFeeds, hotelSignups } from "@/db/schema";
import { readAirbnbOnTimer, readAvailability, readOwnBlocks, syncVillaCalendar } from "@/lib/availability";
import { saveHotelSignup } from "@/lib/signups";

const LINK = "https://airbnb.example/ical/1.ics?s=secret";
const START = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(START.getTime() + minutes * 60_000);
const calendar = (start: string, end: string) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
const airbnb = vi.fn<typeof fetch>();

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);

afterAll(() => cloudflare.dispose());

beforeEach(async () => {
  await db.batch([
    db.delete(calendarBlocks),
    db.delete(calendarFeeds).where(eq(calendarFeeds.id, "villa-airbnb")),
    db.delete(hotelSignups),
  ]);
  vi.stubGlobal("fetch", airbnb);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  airbnb.mockReset();
});

it("copies the calendar, and replaces it when bookings change", async () => {
  airbnb.mockResolvedValueOnce(new Response(calendar("20270110", "20270115")));
  await syncVillaCalendar(db, LINK, START);
  expect(await readAvailability(db, START)).toEqual({
    confirmed: true,
    blocks: [{ start: "2027-01-10", end: "2027-01-15" }],
  });

  airbnb.mockResolvedValueOnce(new Response(calendar("20270210", "20270212")));
  await syncVillaCalendar(db, LINK, later(11));
  expect((await readAvailability(db, later(11))).blocks).toEqual([
    { start: "2027-02-10", end: "2027-02-12" },
  ]);
});

it("copes with a very full calendar", async () => {
  const events = Array.from({ length: 150 }, (_, i) => {
    const day = (offset: number) =>
      new Date(Date.UTC(2027, 1, 1 + i * 2 + offset)).toISOString().slice(0, 10).replaceAll("-", "");
    return calendar(day(0), day(1)).split("\r\n").slice(1, -2).join("\r\n");
  });
  airbnb.mockResolvedValueOnce(
    new Response(`BEGIN:VCALENDAR\r\n${events.join("\r\n")}\r\nEND:VCALENDAR\r\n`),
  );
  await syncVillaCalendar(db, LINK, START);
  expect((await readAvailability(db, START)).blocks).toHaveLength(150);
});

it("asks Airbnb at most once every ten minutes, however many people visit", async () => {
  airbnb.mockImplementation(async () => new Response(calendar("20270110", "20270115")));
  await Promise.all([1, 2, 3].map(() => syncVillaCalendar(db, LINK, START)));
  await syncVillaCalendar(db, LINK, later(9));
  expect(airbnb).toHaveBeenCalledTimes(1);
});

it("keeps the last good calendar when Airbnb fails, and says so after a day", async () => {
  airbnb.mockResolvedValueOnce(new Response(calendar("20270110", "20270115")));
  await syncVillaCalendar(db, LINK, START);
  airbnb.mockResolvedValueOnce(new Response("Sorry", { status: 503 }));
  await syncVillaCalendar(db, LINK, later(20));

  const blocks = [{ start: "2027-01-10", end: "2027-01-15" }];
  expect(await readAvailability(db, later(20))).toEqual({ confirmed: true, blocks });
  expect(await readAvailability(db, later(25 * 60))).toEqual({ confirmed: false, blocks });
});

it("reads Airbnb on the timer every five minutes, and less often while it fails", async () => {
  airbnb.mockImplementation(async () => new Response(calendar("20270110", "20270115")));
  await readAirbnbOnTimer(db, LINK, START);
  await readAirbnbOnTimer(db, LINK, new Date(later(5).getTime() - 2_000));
  expect(airbnb).toHaveBeenCalledTimes(2);
  airbnb.mockImplementation(async () => new Response("Too many", { status: 429 }));
  for (const minutes of [10, 15, 20, 25]) await readAirbnbOnTimer(db, LINK, later(minutes));
  expect(airbnb).toHaveBeenCalledTimes(4);
  airbnb.mockImplementation(async () => new Response(calendar("20270110", "20270115")));
  for (const minutes of [40, 45]) await readAirbnbOnTimer(db, LINK, later(minutes));
  expect(airbnb).toHaveBeenCalledTimes(6);
  expect((await readAvailability(db, later(45))).blocks).toHaveLength(1);
});

it("does not write the dates again when nothing changed", async () => {
  const ids = async () => (await db.select().from(calendarBlocks)).map((b) => b.id);
  airbnb.mockImplementation(async () => new Response(calendar("20270110", "20270115")));
  await syncVillaCalendar(db, LINK, START);
  // Another row takes the next number, so dates that are written again get a new one.
  await db
    .insert(calendarBlocks)
    .values({ feedId: "villa-own", startsOn: "2027-02-01", endsOn: "2027-02-04" });
  const before = await ids();
  await syncVillaCalendar(db, LINK, later(11));
  expect(await ids()).toEqual(before);
});

it("does not believe an empty calendar until Airbnb has sent it for an hour", async () => {
  airbnb.mockResolvedValueOnce(new Response(calendar("20270110", "20270115")));
  await syncVillaCalendar(db, LINK, START);
  airbnb.mockImplementation(async () => new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"));
  await syncVillaCalendar(db, LINK, later(15));
  expect((await readAvailability(db, later(15))).blocks).toHaveLength(1);
  await syncVillaCalendar(db, LINK, later(61));
  expect((await readAvailability(db, later(61))).blocks).toHaveLength(0);
});

it("never confirms a calendar it has not read", async () => {
  expect(await readAvailability(db, START)).toEqual({ confirmed: false, blocks: [] });
  await syncVillaCalendar(db, undefined, START);
  expect(airbnb).not.toHaveBeenCalled();
});

it("keeps the private link out of logs and the database", async () => {
  airbnb.mockRejectedValueOnce(new Error(`Could not reach ${LINK}`));
  await syncVillaCalendar(db, LINK, START);
  const [feed] = await db
    .select()
    .from(calendarFeeds)
    .where(eq(calendarFeeds.id, "villa-airbnb"));
  expect(feed.lastError).toBe("Could not reach [link]");
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
});

it("saves each hotel sign-up once, and refuses what is not an email", async () => {
  expect(await saveHotelSignup(db, " Guest@Example.com ")).toBe(true);
  expect(await saveHotelSignup(db, "guest@example.com")).toBe(true);
  expect(await saveHotelSignup(db, "guest at example")).toBe(false);
  expect(await saveHotelSignup(db, null)).toBe(false);
  expect((await db.select().from(hotelSignups)).map((row) => row.email)).toEqual([
    "guest@example.com",
  ]);
});

it("sends Airbnb only the nights we block, and shows guests both", async () => {
  airbnb.mockResolvedValueOnce(new Response(calendar("20270110", "20270115")));
  await syncVillaCalendar(db, LINK, START);
  await db
    .insert(calendarBlocks)
    .values({ feedId: "villa-own", startsOn: "2027-02-01", endsOn: "2027-02-04" });

  const own = { start: "2027-02-01", end: "2027-02-04" };
  expect(await readOwnBlocks(db, START)).toEqual([own]);
  expect((await readAvailability(db, START)).blocks).toEqual([
    { start: "2027-01-10", end: "2027-01-15" },
    own,
  ]);

  // Reading Airbnb again leaves our own nights alone.
  airbnb.mockResolvedValueOnce(new Response(calendar("20270210", "20270212")));
  await syncVillaCalendar(db, LINK, later(11));
  expect(await readOwnBlocks(db, later(11))).toEqual([own]);
});
