"use server";

import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { games, players as playersTable } from "./schema";
import {
  addPlayer, advancePhase, assignRoles, briefMission, castVote,
  createGame, recordMission, submitMurder,
} from "./actions";
import { assertDevHarness } from "./dev";
import type { Phase, Role, Status } from "./types";

/**
 * The development harness.
 *
 * Driving this game by hand means six browsers and six Discord accounts, which
 * is enough friction that nobody checks the interesting states — a tied vote, a
 * shielded murder, the endgame. These run the same actions the real consoles
 * run, as whoever you like, so one person can walk a whole game in a minute.
 *
 * Every action here calls assertDevHarness() for itself. A server action is a
 * real endpoint: guarding only the page that renders the buttons would leave
 * these callable by anyone who knows the action id.
 */

const CAST = [
  "Asha", "Bikash", "Chetan", "Dipa", "Eshan", "Fiona",
  "Gita", "Hari", "Ira", "Jai", "Kiran", "Lata",
];

export type DevSeat = {
  id: string;
  name: string;
  token: string;
  role: Role | null;
  status: Status;
  seat_no: number;
};

export type DevGame = {
  id: string;
  name: string;
  phase: Phase;
  round_no: number;
  pot: number;
  host_token: string;
  outcome: string | null;
  seats: DevSeat[];
};

/**
 * A game nobody has to sign in to touch: `test_mode` lifts the seat-owner check
 * on the player consoles, and on a development build it lifts the owner check
 * on the host console and the projected screen too.
 */
export async function devCreateGame(name: string, seats: number, pot: number) {
  assertDevHarness();
  const count = Math.max(2, Math.min(CAST.length, Math.trunc(seats)));
  const { hostToken } = await createGame(name || "Sandbox", undefined, pot);
  await db.update(games).set({ test_mode: true }).where(eq(games.host_token, hostToken));
  for (const person of CAST.slice(0, count)) await addPlayer(hostToken, person, true);
  return hostToken;
}

export async function devListGames(): Promise<{ name: string; host_token: string; phase: Phase }[]> {
  assertDevHarness();
  const rows = await db
    .select({ name: games.name, host_token: games.host_token, phase: games.phase })
    .from(games)
    .where(eq(games.test_mode, true))
    .orderBy(desc(games.created_at))
    .limit(12);
  return rows as { name: string; host_token: string; phase: Phase }[];
}

/** Everything the panel needs, including the roles — this is the harness. */
export async function devGame(hostToken: string): Promise<DevGame | null> {
  assertDevHarness();
  const [game] = await db.select().from(games).where(eq(games.host_token, hostToken));
  if (!game) return null;
  const seats = await db
    .select({
      id: playersTable.id,
      name: playersTable.display_name,
      token: playersTable.token,
      role: playersTable.role,
      status: playersTable.status,
      seat_no: playersTable.seat_no,
    })
    .from(playersTable)
    .where(eq(playersTable.game_id, game.id))
    .orderBy(asc(playersTable.seat_no));

  return {
    id: game.id,
    name: game.name,
    phase: game.phase as Phase,
    round_no: game.round_no,
    pot: game.pot,
    host_token: game.host_token,
    outcome: game.outcome,
    seats: seats as DevSeat[],
  };
}

export async function devDeal(hostToken: string, traitors: number) {
  assertDevHarness();
  await assignRoles(hostToken, traitors, true);
}

export async function devAdvance(hostToken: string, to: Phase, tieBreak?: string) {
  assertDevHarness();
  return advancePhase(hostToken, to, tieBreak ? { tieBreak } : undefined, true);
}

export async function devBrief(
  hostToken: string,
  args: { title: string; brief: string; traitorBrief?: string | null },
) {
  assertDevHarness();
  await briefMission(hostToken, args, true);
}

export async function devRecordMission(
  hostToken: string,
  args: { title: string; potDelta: number; shieldTo?: string | null },
) {
  assertDevHarness();
  await recordMission(hostToken, args, true);
}

export async function devVote(playerToken: string, targetId: string) {
  assertDevHarness();
  await castVote(playerToken, targetId, true);
}

export async function devMurder(playerToken: string, targetId: string) {
  assertDevHarness();
  await submitMurder(playerToken, targetId, true);
}

/**
 * Every living player votes at once, one target aside. The fastest way to reach
 * a reveal — pass two targets the same number of votes to land on a tie.
 */
export async function devVoteAll(hostToken: string, targetId: string) {
  assertDevHarness();
  const game = await devGame(hostToken);
  if (!game) throw new Error("No such sandbox game.");
  for (const seat of game.seats) {
    if (seat.status !== "ALIVE" || seat.id === targetId) continue;
    try {
      await castVote(seat.token, targetId, true);
    } catch {
      // Already voted, or dead since we read the roster. Keep going.
    }
  }
}

/** Drop a sandbox game entirely. Only ever a sandbox: the filter is in the query. */
export async function devDelete(hostToken: string) {
  assertDevHarness();
  await db.delete(games).where(and(eq(games.host_token, hostToken), eq(games.test_mode, true)));
}
