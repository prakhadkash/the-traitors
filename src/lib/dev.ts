import type { Game } from "./types";

/**
 * Whether the development harness is available at all.
 *
 * `NODE_ENV` is fixed when the bundle is built, so on a deployed build this is
 * `false` at compile time and every branch behind it is dead code. The harness
 * cannot be reached in production by guessing a URL, replaying a server action,
 * or setting a flag in the database.
 */
export const DEV_HARNESS = process.env.NODE_ENV !== "production";

/**
 * Whether a game may be opened without signing in.
 *
 * Two locks, not one. The build must be a development build *and* the game
 * must be a sandbox — a real game is still owner-only even on a laptop, and a
 * sandbox game is still owner-only once deployed. Sandbox games are only ever
 * created by the harness itself.
 */
export function devOpen(game: Pick<Game, "test_mode">): boolean {
  return DEV_HARNESS && game.test_mode;
}

/** Refuse to run outside a development build. Every harness action calls this. */
export function assertDevHarness() {
  if (!DEV_HARNESS) throw new Error("The development harness is not available here.");
}
