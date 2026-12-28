import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export type Db = PgDatabase<PgQueryResultHKT>;

/**
 * Opens a connection for one piece of work and closes it again. Cloudflare does not let one
 * request use a connection that another one opened, so none is kept.
 */
export async function withDb<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // prepare: false keeps this working behind the poolers most hosts put in front of Postgres.
  // Neon's links ask for channel binding, which Cloudflare cannot do. It still checks the
  // server's certificate.
  const client = postgres(url, {
    prepare: false,
    fetch_types: false,
    channel_binding: "disable",
    max: 1,
    connect_timeout: 5,
  });
  try {
    return await work(drizzle(client, { casing: "snake_case" }));
  } finally {
    await client.end({ timeout: 2 });
  }
}
