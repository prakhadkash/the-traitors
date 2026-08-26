import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Resolve against the repo root, not the caller's cwd.
const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * Next loads .env.local for `dev`, `build` and `start`. Nothing else does —
 * drizzle-kit and the plain node scripts get an empty process.env and fail
 * with an unhelpful "url: ''". Import this first and they behave like the app.
 *
 * A variable already exported in the shell always wins, so
 * `POSTGRES_URL=... pnpm db:migrate` still points wherever you aimed it — and
 * on Vercel, where the platform injects the real env, the files are absent
 * anyway and this is a no-op.
 */
export function loadEnv() {
  const shell = { ...process.env };
  for (const name of [".env.local", ".env"]) {
    const file = join(root, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
  // Put the shell's own values back on top of anything a file just overwrote.
  Object.assign(process.env, shell);
}

loadEnv();
