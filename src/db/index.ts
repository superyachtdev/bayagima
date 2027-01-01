import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle, type AnyD1Database, type DrizzleD1Database } from "drizzle-orm/d1";
import type { Place } from "@/lib/place";

declare global {
  interface CloudflareEnv {
    /** Cloudflare's own database, D1. The name is set in wrangler.jsonc. */
    DB?: AnyD1Database;
    /** Only there while someone works at another property, whose database is then `DB`. */
    MAIN_DB?: AnyD1Database;
    PROPERTY?: Place;
  }
}

export type Db = DrizzleD1Database;

export function openDb(database: AnyD1Database): Db {
  return drizzle(database, { casing: "snake_case" });
}

/** The database of the first property, which knows the others and who may open them. */
export function getMainDb(): Db {
  const { DB, MAIN_DB } = getCloudflareContext().env;
  const main = MAIN_DB ?? DB;
  if (!main) throw new Error("There is no database here");
  return openDb(main);
}

/** The database of the property that this visitor is at, see `src/lib/place.ts`. */
export function getDb(): Db {
  const { DB } = getCloudflareContext().env;
  if (!DB) throw new Error("There is no database here");
  return openDb(DB);
}
