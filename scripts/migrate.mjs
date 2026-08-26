import "./load-env.mjs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Applies every pending migration in ./drizzle. Runs from `pnpm db:migrate`
 * locally and from the Vercel build command before `next build`, so a deploy
 * can never serve code against a schema that hasn't caught up.
 */
const url = process.env.POSTGRES_URL;
if (!url) { console.error("POSTGRES_URL is not set."); process.exit(1); }
const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);

// max:1 — the migrator runs statements in order on one connection.
const sql = postgres(url, { ssl: local ? false : "require", prepare: false, max: 1 });
await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
console.log("Migrations applied.");
await sql.end();
