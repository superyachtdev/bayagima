import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, eq, is, ne, notInArray, or, sql } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { AnyD1Database } from "drizzle-orm/d1";
import { openDb, type Db } from "@/db";
import * as schema from "@/db/schema";
import { bookings, guests, hotelSettings, places, properties, roomTypes, staff, staffGroups } from "@/db/schema";
import { VILLA } from "./availability";
import { HOTEL } from "./hotel";
import { HotelSettings } from "./hotel-settings";
import { FIRST, type Place } from "./place";
import { OWNER_ID, readGroups, SESSION_SECONDS, sessionId, signIn, whoIs, type StaffMember } from "./staff";

/**
 * The properties after the first one. `src/lib/place.ts` explains how it fits together. Everything
 * here gets the database of the first property as `main`, unless it says otherwise.
 */

/** The databases that wrangler.jsonc keeps for other properties, by their number. */
export type Spares = Map<string, AnyD1Database>;

export function readSpares(): Spares {
  const env = getCloudflareContext().env as unknown as Record<string, AnyD1Database | undefined>;
  const spares: Spares = new Map();
  for (let slot = 2; env[`DB_${slot}`]; slot++) spares.set(String(slot), env[`DB_${slot}`]!);
  return spares;
}

/** All of them, the first one first. */
export async function readPlaces(main: Db): Promise<Place[]> {
  const others = await main.select().from(places).where(eq(places.ready, true)).orderBy(places.createdAt);
  return [
    FIRST,
    ...others.map(({ slot, name, town, country, timeZone, currency }) => ({
      slot,
      name,
      town,
      country,
      timeZone,
      currency,
    })),
  ];
}

export type NewPlace = Omit<Place, "slot">;

/** A database that is being emptied for longer than this was given up halfway. */
const GIVEN_UP_MS = 2 * 60_000;

/** Null when every database is in use. */
export async function addPlace(
  main: Db,
  spares: Spares,
  about: NewPlace,
  now = new Date(),
): Promise<Place | null> {
  const taken = await main.select().from(places);
  for (const [slot, database] of spares) {
    const row = taken.find((p) => p.slot === slot);
    if (row && (row.ready || now.getTime() - row.createdAt.getTime() < GIVEN_UP_MS)) continue;
    // Whoever gets this row may empty the database. Two people at once never get the same one.
    const [mine] = await main
      .insert(places)
      .values({ slot, ...about, createdAt: now })
      .onConflictDoUpdate({
        target: places.slot,
        set: { ...about, createdAt: now },
        setWhere: and(eq(places.ready, false), row ? eq(places.createdAt, row.createdAt) : sql`0`),
      })
      .returning();
    if (!mine) continue;
    await makeEmpty(main, openDb(database), about);
    await main.update(places).set({ ready: true }).where(eq(places.slot, slot));
    return { slot, ...about };
  }
  return null;
}

/**
 * Takes out everything, also the examples that migrations put in, and copies the groups. The
 * villa's row stays, because the code expects it. Nothing at another property can be booked on it.
 */
async function makeEmpty(main: Db, db: Db, about: NewPlace): Promise<void> {
  const tables = Object.values(schema).filter((t) => is(t, SQLiteTable));
  const [groups, [owner]] = await Promise.all([
    readGroups(main),
    main.select().from(staff).where(eq(staff.id, OWNER_ID)),
  ]);
  const settings = HotelSettings.parse({
    company: about.name,
    address: about.town,
    // Taxes are different in every country, so staff enter them.
    service: 0,
    vat: 0,
  });
  await db.batch([
    // The tables refer to each other. The database checks that at the end instead of at each step.
    db.run(sql`pragma defer_foreign_keys = on`),
    ...tables.map((table) =>
      table === roomTypes
        ? db.delete(roomTypes).where(ne(roomTypes.id, VILLA))
        : table === properties
          ? db.delete(properties).where(notInArray(properties.id, [VILLA, HOTEL]))
          : db.delete(table),
    ),
    db.update(roomTypes).set({ bookable: false }),
    db.update(properties).set({ name: about.name, opensOn: null }).where(eq(properties.id, HOTEL)),
    db.insert(hotelSettings).values({ id: HOTEL, value: settings }),
    db.insert(staff).values({ ...owner, visits: true }),
    ...groups.map((group) =>
      db.insert(staffGroups).values({ ...group, can: group.can.filter((p) => p !== "properties") }),
    ),
  ]);
}

export async function renamePlace(main: Db, slot: string, name: string, town: string): Promise<boolean> {
  const changed = await main
    .update(places)
    .set({ name, town })
    .where(and(eq(places.slot, slot), eq(places.ready, true)))
    .returning();
  return changed.length > 0;
}

/**
 * Takes a property off the list, for one that was added to try it. False once it has a booking or
 * a guest. Its database is emptied when the next property gets it.
 */
export async function removePlace(main: Db, spares: Spares, slot: string): Promise<boolean> {
  const database = spares.get(slot);
  if (!database) return false;
  const db = openDb(database);
  const [[booking], [guest]] = await db.batch([
    db.select({ id: bookings.id }).from(bookings).limit(1),
    db.select({ id: guests.id }).from(guests).limit(1),
  ]);
  if (booking || guest) return false;
  await main.delete(places).where(eq(places.slot, slot));
  return true;
}

/**
 * Lets someone from the first property in at another one, with the login of this browser. They are
 * in the group of the same name there. False if that username belongs to someone who works there.
 */
export async function visit(
  db: Db,
  person: StaffMember,
  token: string,
  now = new Date(),
): Promise<boolean> {
  let groupId: number | null = null;
  if (person.id !== OWNER_ID) {
    const groups = await readGroups(db);
    groupId = groups.find((g) => g.name.toLowerCase() === person.group.toLowerCase())?.id ?? null;
    if (!groupId) {
      const can = person.can.filter((p) => p !== "properties");
      const { group: name, simple, codeLimit, tucked, twoStep } = person;
      [{ id: groupId }] = await db
        .insert(staffGroups)
        .values({ name, can, simple, codeLimit, tucked, twoStep })
        .returning({ id: staffGroups.id });
    }
  }
  const { name, username } = person;
  const [here] = await db
    .insert(staff)
    .values({ name, username, groupId, visits: true })
    .onConflictDoUpdate({
      target: staff.username,
      set: { name, groupId, visits: true, active: true, passwordHash: null },
      setWhere: or(eq(staff.visits, true), eq(staff.active, false)),
    })
    .returning({ id: staff.id });
  if (!here) return false;
  await db
    .insert(schema.staffSessions)
    .values({
      id: sessionId(token),
      staffId: here.id,
      expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000),
    })
    .onConflictDoNothing();
  return true;
}

/** Signs in where this username belongs. The first property goes first. */
export async function signInAnywhere(main: Db, spares: Spares, username: string, password: string) {
  for (const place of await readPlaces(main)) {
    const db = place.slot === FIRST.slot ? main : openDb(spares.get(place.slot)!);
    const token = await signIn(db, username, password);
    // Whoever still has to type a code from their app is nobody yet.
    if (token) return { place, token, needsCode: !(await whoIs(db, token)) };
  }
  return null;
}

/**
 * Whether someone at any property signs in with this username, so that a name always leads to one
 * place. `except` is the property that checks its own names already.
 */
export async function isUsernameTaken(main: Db, spares: Spares, username: string, except: string) {
  for (const { slot } of await readPlaces(main)) {
    if (slot === except) continue;
    const db = slot === FIRST.slot ? main : openDb(spares.get(slot)!);
    const [found] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(and(eq(staff.username, username), eq(staff.active, true), eq(staff.visits, false)));
    if (found) return true;
  }
  return false;
}
