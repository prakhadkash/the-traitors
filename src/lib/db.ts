import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.POSTGRES_URL;
if (!url) throw new Error("POSTGRES_URL is not set. Copy .env.example to .env.local.");

declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
}

// Local Postgres has no TLS; hosted Postgres requires it.
const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);

// prepare:false is required for pooled connections (pgbouncer transaction mode),
// which is what Neon / Supabase / Vercel hand you for serverless.
export const client =
  global.__sql ??
  postgres(url, {
    ssl: local ? false : "require",
    prepare: false,
    max: 3,
    idle_timeout: 20,
  });

if (process.env.NODE_ENV !== "production") global.__sql = client;

/**
 * Every read and write in the app goes through this. Column names in
 * `schema.ts` match their TS field names, so a Drizzle row is the same shape
 * the app has always passed around.
 */
export const db = drizzle(client, { schema });

/** A transaction handle, or the pool itself — whichever a helper is handed. */
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;
