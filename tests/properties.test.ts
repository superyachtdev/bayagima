import { migrate } from "drizzle-orm/d1/migrator";
import type { AnyD1Database } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { guests, menuItems, rooms, roomTypes, staff, staffGroups } from "@/db/schema";
import { momentInSriLanka, timeInSriLanka, todayInSriLanka } from "@/lib/dates";
import { emailSettings } from "@/lib/email";
import { updateRate } from "@/lib/exchange-rate";
import { readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { FIRST, type Place } from "@/lib/place";
import { addPlace, isUsernameTaken, readPlaces, removePlace, signInAnywhere, visit, type Spares } from "@/lib/properties";
import { envFor, otherPlaces } from "@/lib/property.mjs";
import { rupees } from "@/lib/rupees";
import { addStaff, readGroups, signIn, whoIs, writeGroup } from "@/lib/staff";
import { letIn } from "@/lib/two-step";
import { dayStart } from "@/lib/team";
import { signInFully } from "./past-the-code";

const BANGKOK = { name: "Baan Test", town: "Phuket", country: "TH", timeZone: "Asia/Bangkok", currency: "THB" };
const PASSWORD = "a-long-enough-password";
const CONTEXT = Symbol.for("__cloudflare-context__");

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Record<string, AnyD1Database>>>>;
let main: Db;
let other: Db;
let spares: Spares;

/** As if a request came in for that property. */
const goTo = (place: Place) => Object.assign(globalThis, { [CONTEXT]: { env: { PROPERTY: place } } });

beforeAll(async () => {
  vi.stubEnv("OWNER_PASSWORD", PASSWORD);
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  const { DB, DB_2, DB_3 } = cloudflare.env;
  [main, other] = [openDb(DB), openDb(DB_2)];
  spares = new Map([["2", DB_2], ["3", DB_3]]);
  await Promise.all([DB, DB_2, DB_3].map((d) => migrate(openDb(d), { migrationsFolder: "drizzle" })));
}, 60_000);
afterAll(() => cloudflare.dispose());
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[CONTEXT];
  vi.unstubAllGlobals();
});

it("adds an empty copy, with the same groups, and leaves the first property alone", async () => {
  const roomsBefore = await main.$count(rooms);
  await writeGroup(main, null, { name: "Directors", can: ["bookings", "logins", "properties"], simple: false, codeLimit: null });
  const place = (await addPlace(main, spares, BANGKOK))!;
  expect(place).toEqual({ slot: "2", ...BANGKOK });
  expect(await readPlaces(main)).toEqual([FIRST, place]);

  goTo(place);
  expect((await readHotel(other)).types).toEqual([]);
  for (const table of [rooms, menuItems, guests]) expect(await other.$count(table)).toBe(0);
  expect((await other.select().from(roomTypes)).map((t) => t.id)).toEqual(["villa"]);
  expect(await readSettings(other)).toMatchObject({ company: "Baan Test", vat: 0, confirmed: false });
  const groups = await readGroups(other);
  expect(groups.map((g) => g.name)).toContain("Directors");
  expect(groups.flatMap((g) => g.can)).not.toContain("properties");
  expect(groups.flatMap((g) => g.can)).not.toContain("villa-dates");
  expect(await main.$count(rooms)).toBe(roomsBefore);
  expect(await main.$count(menuItems)).toBeGreaterThan(0);
});

it("never gives the same database to two properties", async () => {
  const [a, b] = await Promise.all([
    addPlace(main, spares, { ...BANGKOK, name: "A" }),
    addPlace(main, spares, { ...BANGKOK, name: "B" }),
  ]);
  expect([a, b].filter(Boolean).map((p) => p!.slot)).toEqual(["3"]);
  expect(await addPlace(main, spares, { ...BANGKOK, name: "C" })).toBeNull();
  // One that was only tried can go, and one with a guest can't.
  const third = openDb(spares.get("3")!);
  await third.insert(guests).values({ id: crypto.randomUUID(), name: "Mia" });
  expect(await removePlace(main, spares, "3")).toBe(false);
  await third.delete(guests);
  expect(await removePlace(main, spares, "3")).toBe(true);
});

it("lets directors in everywhere, and everyone else only where they work", async () => {
  const group = async (db: Db, name: string) =>
    (await db.select().from(staffGroups).where(eq(staffGroups.name, name)))[0].id;
  await addStaff(main, { name: "Dana", username: "dana", groupId: await group(main, "Directors") }, PASSWORD);
  await addStaff(main, { name: "Max", username: "max", groupId: await group(main, "Managers") }, PASSWORD);
  await addStaff(other, { name: "Nok", username: "nok", groupId: await group(other, "Managers") }, PASSWORD);
  const place = (await readPlaces(main))[1];

  const max = (await signInFully(main, "max", PASSWORD))!;
  expect((await whoIs(main, max))!.director).toBe(false);
  expect(await whoIs(other, max)).toBeNull();

  const token = (await signInFully(main, "dana", PASSWORD))!;
  const dana = (await whoIs(main, token))!;
  expect(dana.director).toBe(true);
  expect(await visit(other, dana, token)).toBe(true);
  expect(await visit(other, dana, token)).toBe(true);
  goTo(place);
  expect(await whoIs(other, token)).toMatchObject({ name: "Dana", group: "Directors", visits: true, can: ["bookings", "logins"] });
  // The copy has no password, so the login itself stays in one place.
  expect(await signIn(other, "dana", PASSWORD)).toBeNull();

  expect((await signInAnywhere(main, spares, "nok", PASSWORD))!.place.slot).toBe("2");
  expect((await signInAnywhere(main, spares, "owner", PASSWORD))!.place.slot).toBe("1");
  expect(await signInAnywhere(main, spares, "nok", "wrong-password")).toBeNull();
  const nok = (await signInFully(other, "nok", PASSWORD))!;
  expect(await whoIs(main, nok)).toBeNull();
  expect((await whoIs(other, nok))!.director).toBe(false);

  expect(await isUsernameTaken(main, spares, "nok", "1")).toBe(true);
  expect(await isUsernameTaken(main, spares, "max", "2")).toBe(true);
  expect(await isUsernameTaken(main, spares, "dana", "1")).toBe(false);
  // Someone who works there keeps their name, whoever comes to visit.
  expect(await visit(other, { ...dana, username: "nok" }, token)).toBe(false);
  expect((await other.select().from(staff).where(eq(staff.username, "nok")))[0].visits).toBe(false);
});

it("asks the owner for a code from their app everywhere, and in no property without it", async () => {
  const token = (await signInAnywhere(main, spares, "owner", PASSWORD))!;
  expect(token.needsCode).toBe(true);
  const place = (await readPlaces(main))[1];
  goTo(place);
  // `whoIs` at the first property is what lets someone visit, also while they are at another one.
  expect(await whoIs(main, token.token)).toBeNull();
  await letIn(main, token.token);
  const owner = (await whoIs(main, token.token))!;
  expect(owner.director).toBe(true);
  expect(await visit(other, owner, token.token)).toBe(true);
  expect(await whoIs(other, token.token)).toMatchObject({ group: "Owner", visits: true });
});

it("opens the database of the property in the cookie, and only for staff pages", async () => {
  const env = { DB: cloudflare.env.DB, DB_2: cloudflare.env.DB_2, DB_3: cloudflare.env.DB_3 };
  const from = async (path: string, cookie = "a=b; property=2.THB.Asia%2FBangkok") => {
    const at = await envFor(new Request(`https://bayagima.com${path}`, { headers: { cookie } }), env);
    return at.DB === env.DB_2 ? "2" : at.DB === env.DB ? "1" : "?";
  };
  expect(await from("/staff/today")).toBe("2");
  expect(await from("/staff")).toBe("2");
  expect(await from("/outsideguest-tab/live")).toBe("2");
  expect(await from("/")).toBe("1");
  expect(await from("/reserve/hotel")).toBe("1");
  expect(await from("/staff/today", "")).toBe("1");
  expect(await from("/staff/today", "property=3.THB.x")).toBe("1");
  expect(await from("/staff/today", "property=9")).toBe("1");
  expect(await from("/print/2-abc/bar", "")).toBe("2");
  expect((await otherPlaces(env)).map((at: { PROPERTY: Place }) => at.PROPERTY.name)).toEqual(["Baan Test"]);
});

it("uses the clock and the money of that property", async () => {
  const night = new Date("2027-07-01T18:00:00Z");
  expect([todayInSriLanka(night), timeInSriLanka(night)]).toEqual(["2027-07-01", "23:30"]);
  const place = (await readPlaces(main))[1];
  goTo(place);
  expect([todayInSriLanka(night), timeInSriLanka(night)]).toEqual(["2027-07-02", "01:00"]);
  expect(dayStart(night)).toEqual(new Date("2027-06-30T21:00:00Z"));
  expect(rupees(12_000)).toContain("THB");

  // Summer time: the clocks in Lisbon go forward on 28 March 2027.
  goTo({ ...place, timeZone: "Europe/Lisbon" });
  expect(momentInSriLanka("2027-03-27", "10:00")).toEqual(new Date("2027-03-27T10:00:00Z"));
  expect(momentInSriLanka("2027-03-28", "10:00")).toEqual(new Date("2027-03-28T09:00:00Z"));

  goTo(place);
  const ask = vi.fn(async () => Response.json([{ date: "2027-07-01", quote: "THB", rate: 33.456 }]));
  vi.stubGlobal("fetch", ask);
  await updateRate(other, night);
  expect(ask).toHaveBeenCalledWith("https://api.frankfurter.dev/v2/rates?base=USD&quotes=THB", expect.anything());
  expect((await readSettings(other)).rupees).toBe(33.46);
});

it("sends no email in our name from another property", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_x");
  expect(emailSettings()).not.toBeNull();
  goTo((await readPlaces(main))[1]);
  expect(emailSettings()).toBeNull();
});
