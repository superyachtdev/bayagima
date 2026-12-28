import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle, type AnyD1Database, type DrizzleD1Database } from "drizzle-orm/d1";

declare global {
  interface CloudflareEnv {
    /** Cloudflare's own database, D1. The name is set in wrangler.jsonc. */
    DB?: AnyD1Database;
  }
}

export type Db = DrizzleD1Database;

export function openDb(database: AnyD1Database): Db {
  return drizzle(database, { casing: "snake_case" });
}

export function getDb(): Db {
  const { DB } = getCloudflareContext().env;
  if (!DB) throw new Error("There is no database here");
  return openDb(DB);
}
