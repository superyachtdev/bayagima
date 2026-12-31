import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { bookings, jobs, photos, repeatingJobs } from "@/db/schema";
import { addStay, checkIn, forgetPassports } from "@/lib/front-desk";
import { cleanWithList, listFor, readCleanings, readRoomsToday, shareOut } from "@/lib/housekeeping";
import { addFound, addJob, askFor, endFound, makeJobs, MOST_REQUESTS, readFound, readJobs, setJobDone } from "@/lib/jobs";
import { addPhoto, listPhotos, removePhoto } from "@/lib/photos";

const NOW = new Date("2027-01-10T06:00:00Z");
const TODAY = "2027-01-10";
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;
beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 30_000);
afterAll(() => cloudflare.dispose());
beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  await db.batch([db.delete(jobs), db.delete(repeatingJobs), db.delete(photos), db.delete(bookings)]);
});

const stay = () =>
  addStay(
    db,
    {
      roomTypeId: "hotel-1",
      stay: { start: TODAY, end: "2027-01-12" },
      adults: 2,
      children: 0,
      name: "Nimal",
      email: "",
      phone: "",
      note: "",
      currency: "usd",
      totalCents: 20000,
      terms: "",
    },
    NOW,
  ) as Promise<string>;

describe("jobs", () => {
  it("takes requests only from guests in the house, once each, and not without end", async () => {
    const id = await stay();
    expect(await askFor(db, id, "Fresh towels", TODAY, NOW)).toBe(false);
    await checkIn(db, id, [], TODAY, NOW);
    await addJob(db, { what: "Water the plants", day: TODAY, who: "Test" }, NOW);
    await addJob(db, { what: "Not yet", day: "2027-02-01", who: "Test" }, NOW);
    expect(await askFor(db, id, "Fresh towels", TODAY, NOW)).toBe(true);
    expect(await askFor(db, id, "Fresh towels", TODAY, NOW)).toBe(false);
    const { open } = await readJobs(db, TODAY);
    expect(open.map((o) => [o.job.what, o.guest])).toEqual([
      ["Fresh towels", "Nimal"],
      ["Water the plants", null],
    ]);
    expect(open[0].room).toMatch(/^Room \d+$/);
    await setJobDone(db, open[0].job.id, "Test", NOW);
    expect(await askFor(db, id, "Fresh towels", TODAY, NOW)).toBe(true);
    for (let i = 0; i < 12; i++) await askFor(db, id, `Thing ${i}`, TODAY, NOW);
    expect((await readJobs(db, TODAY)).open).toHaveLength(MOST_REQUESTS + 1);
  });

  it("brings a job back in time, but never twice while it is open", async () => {
    await db.insert(repeatingJobs).values({ what: "Pool filter", every: 7, next: TODAY });
    await Promise.all([makeJobs(db, TODAY, NOW), makeJobs(db, TODAY, NOW)]);
    const { open } = await readJobs(db, TODAY);
    expect(open).toHaveLength(1);
    // Nobody did it for more than two weeks.
    await makeJobs(db, "2027-01-26", NOW);
    expect((await readJobs(db, "2027-01-26")).open).toHaveLength(1);
    expect((await db.select().from(repeatingJobs))[0].next).toBe("2027-01-31");
    await setJobDone(db, open[0].job.id, "Test", NOW);
    await makeJobs(db, "2027-01-31", NOW);
    expect((await readJobs(db, "2027-01-31")).open).toHaveLength(1);
  });

  it("keeps lost property with its photo until it is given back", async () => {
    const id = await addFound(db, { what: "Sunglasses", place: "Pool", day: TODAY, who: "Test" });
    await addPhoto(db, { kind: "found", ref: id, who: "Test", jpeg: JPEG });
    const [photo] = await listPhotos(db, "found", String(id));
    expect((await readFound(db)).kept).toMatchObject([{ item: { what: "Sunglasses" }, photo: photo.id }]);
    await endFound(db, id, "returned", "Test", TODAY);
    expect(await readFound(db)).toMatchObject({ kept: [], over: [{ item: { status: "returned", doneDay: TODAY } }] });
  });

  it("deletes papers of a booking with the passport details", async () => {
    const id = await stay();
    await addPhoto(db, { kind: "booking", ref: id, name: "Card", who: "Test", jpeg: JPEG });
    const [paper] = await listPhotos(db, "booking", id);
    expect(await removePhoto(db, "booking", "another", paper.id)).toBe(false);
    await forgetPassports(db, 30, "2027-02-10");
    expect(await listPhotos(db, "booking", id)).toHaveLength(1);
    await forgetPassports(db, 30, "2027-02-12");
    expect(await listPhotos(db, "booking", id)).toHaveLength(0);
  });
});

describe("cleaning", () => {
  it("uses the list for the kind of stay, and remembers who ticked it", async () => {
    const lists = { cleanLeaving: ["Sheets", "Bathroom"], cleanStaying: ["Towels"] };
    expect(listFor(lists, { hasGuest: true, leavesToday: false })).toEqual(["Towels"]);
    expect(listFor(lists, { hasGuest: true, leavesToday: true })).toEqual(["Sheets", "Bathroom"]);
    expect(listFor(lists, { hasGuest: false, leavesToday: false })).toEqual(["Sheets", "Bathroom"]);
    const [first] = await readRoomsToday(db, TODAY);
    const id = await cleanWithList(db, first.room.id, ["Towels"], "Kumari", TODAY, NOW);
    await addPhoto(db, { kind: "cleaning", ref: id, who: "Kumari", jpeg: JPEG });
    const done = (await readCleanings(db, new Date(NOW.getTime() - 1000))).get(first.room.id)!;
    expect(done.cleaning).toMatchObject({ who: "Kumari", ticked: ["Towels"] });
    expect(done.photo).toBeTypeOf("number");
  });

  it("shares rooms out by how much work they are", () => {
    const room = (id: number, leavesToday: boolean, cleaning = "dirty") =>
      ({ room: { id }, cleaning, closed: false, hasGuest: true, leavesToday }) as never;
    const all = [room(1, true), room(2, true), room(3, false), room(4, false), room(5, false), room(6, false), room(7, true, "clean")];
    expect(shareOut(all, [10, 20]).map((s) => [s.roomId, s.cleanerId])).toEqual([
      [1, 10],
      [2, 10],
      [3, 20],
      [4, 20],
      [5, 20],
      [6, 20],
    ]);
    expect(shareOut(all, [])).toEqual([]);
  });
});
