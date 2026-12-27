import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export type Db = PgDatabase<PgQueryResultHKT>;

let db: Db | undefined;

/** Opens the connection on first use, so the site can be built without a database. */
export function getDb(): Db {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    // prepare: false keeps this working behind the poolers most hosts put in front of Postgres.
    const client = postgres(url, { prepare: false, max: 5, connect_timeout: 5 });
    db = drizzle(client, { casing: "snake_case" });
  }
  return db;
}
