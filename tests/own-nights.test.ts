import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { calendarBlocks, calendarFeeds } from "@/db/schema";
import { AIRBNB_FEED, OWN_FEED } from "@/lib/availability";
import { isSoldOnAirbnb, setOwnNights } from "@/lib/villa";

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db
    .insert(calendarFeeds)
    .values([{ id: OWN_FEED }, { id: AIRBNB_FEED }])
    .onConflictDoNothing();
}, 30_000);
afterAll(() => cloudflare.dispose());
beforeEach(() => db.delete(calendarBlocks));

const add = (startsOn: string, endsOn: string, feedId = OWN_FEED, reserved = false) =>
  db.insert(calendarBlocks).values({ feedId, startsOn, endsOn, reserved });
const read = async (feedId = OWN_FEED) =>
  (await db.select().from(calendarBlocks))
    .filter((b) => b.feedId === feedId)
    .map((b) => `${b.startsOn} ${b.endsOn}`)
    .sort();
const nights = (start: string, end: string) => ({ start, end });

it("blocks free nights", async () => {
  await setOwnNights(db, nights("2027-05-30", "2027-06-01"), true);
  expect(await read()).toEqual(["2027-05-30 2027-06-01"]);
});

it("opens nights in the middle of a block and keeps the rest", async () => {
  await add("2027-04-12", "2027-05-02");
  await setOwnNights(db, nights("2027-04-15", "2027-04-17"), false);
  expect(await read()).toEqual(["2027-04-12 2027-04-15", "2027-04-17 2027-05-02"]);
});

it("opens nights across several blocks and leaves the neighbours", async () => {
  await add("2027-04-01", "2027-04-05");
  await add("2027-04-07", "2027-04-10");
  await add("2027-04-10", "2027-04-12");
  await setOwnNights(db, nights("2027-04-03", "2027-04-10"), false);
  expect(await read()).toEqual(["2027-04-01 2027-04-03", "2027-04-10 2027-04-12"]);
});

it("never blocks a night twice", async () => {
  await add("2027-04-03", "2027-04-06");
  await setOwnNights(db, nights("2027-04-01", "2027-04-04"), true);
  expect(await read()).toEqual(["2027-04-01 2027-04-04", "2027-04-04 2027-04-06"]);
});

it("never opens a night that a guest booked on Airbnb", async () => {
  await add("2027-04-03", "2027-04-06", AIRBNB_FEED, true);
  await setOwnNights(db, nights("2027-04-01", "2027-04-10"), false);
  expect(await read(AIRBNB_FEED)).toEqual(["2027-04-03 2027-04-06"]);
});

it("knows which nights are sold on Airbnb", async () => {
  await add("2027-04-03", "2027-04-06", AIRBNB_FEED, true);
  await add("2027-04-10", "2027-04-12", AIRBNB_FEED);
  expect(await isSoldOnAirbnb(db, nights("2027-04-05", "2027-04-08"))).toBe(true);
  // A guest leaves in the morning, so that night is free.
  expect(await isSoldOnAirbnb(db, nights("2027-04-06", "2027-04-12"))).toBe(false);
});
