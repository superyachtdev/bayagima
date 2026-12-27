import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { calendarFeeds, hotelSignups } from "@/db/schema";
import { readAvailability, syncVillaCalendar } from "@/lib/availability";
import { saveHotelSignup } from "@/lib/signups";

const LINK = "https://airbnb.example/ical/1.ics?s=secret";
const START = new Date("2027-01-01T06:00:00Z");
const later = (minutes: number) => new Date(START.getTime() + minutes * 60_000);
const calendar = (start: string, end: string) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

let client: PGlite;
let db: Db;
const airbnb = vi.fn<typeof fetch>();

beforeEach(async () => {
  client = new PGlite();
  const connection = drizzle(client, { casing: "snake_case" });
  await migrate(connection, { migrationsFolder: "drizzle" });
  db = connection;
  vi.stubGlobal("fetch", airbnb);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  airbnb.mockReset();
  await client.close();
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

it("never confirms a calendar it has not read", async () => {
  expect(await readAvailability(db, START)).toEqual({ confirmed: false, blocks: [] });
  await syncVillaCalendar(db, undefined, START);
  expect(airbnb).not.toHaveBeenCalled();
});

it("keeps the private link out of logs and the database", async () => {
  airbnb.mockRejectedValueOnce(new Error(`Could not reach ${LINK}`));
  await syncVillaCalendar(db, LINK, START);
  const [feed] = await db.select().from(calendarFeeds);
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
