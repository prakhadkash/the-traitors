import "../scripts/load-env.mjs";
import postgres from "postgres";

/**
 * Destructive. Drops every table this app owns — including Drizzle's own
 * migration bookkeeping — so the next `db:migrate` rebuilds from scratch.
 */
const url = process.env.POSTGRES_URL;
if (!url) { console.error("POSTGRES_URL is not set."); process.exit(1); }
const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);
const sql = postgres(url, { ssl: local ? false : "require", prepare: false, max: 1 });

await sql.unsafe(`
  drop table if exists events, missions, murders, shields, votes, rounds, players, games, users cascade;
  drop type if exists game_phase, player_role, player_status cascade;
  drop schema if exists drizzle cascade;
`).simple();
console.log("Dropped. Run db:migrate to rebuild.");
await sql.end();
