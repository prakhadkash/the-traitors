"use server";

import {
  addPlayer, advancePhase, assignRoles, briefMission, castVote, hostOverride, recordMission,
  removePlayer, setDiscussionTimer, submitMurder, tieBreakOptions,
} from "./actions";
import type { Phase } from "./types";

/**
 * Server actions that *return* their failure instead of throwing it.
 *
 * Next.js scrubs thrown error messages out of production server-action
 * responses, so a console that catches and renders `e.message` shows the user
 * "an error occurred" instead of "Nobody voted. Hold the round table open."
 * Every message in the action layer is written for the host to read, so the
 * consoles call these and the raw actions stay as they are for Discord and
 * the e2e test.
 */
export type Result<T = null> =
  | { ok: true; value: T }
  | { ok: false; message: string };

async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, message: (e as Error).message || "Something went wrong." };
  }
}

/* -------------------------------- host -------------------------------- */

export async function uiAddPlayer(hostToken: string, name: string) {
  return attempt(async () => { await addPlayer(hostToken, name); return null; });
}

export async function uiRemovePlayer(hostToken: string, playerId: string) {
  return attempt(async () => { await removePlayer(hostToken, playerId); return null; });
}

export async function uiAssignRoles(hostToken: string) {
  return attempt(async () => { await assignRoles(hostToken); return null; });
}

export async function uiBriefMission(
  hostToken: string,
  args: { title: string; brief: string; traitorBrief?: string | null },
) {
  return attempt(async () => { await briefMission(hostToken, args); return null; });
}

export async function uiRecordMission(
  hostToken: string,
  args: { title: string; potDelta: number; shieldTo?: string | null },
) {
  return attempt(async () => { await recordMission(hostToken, args); return null; });
}

export async function uiSetDiscussionTimer(hostToken: string, minutes: number | null) {
  return attempt(async () => { await setDiscussionTimer(hostToken, minutes); return null; });
}

/**
 * Advance, but check for a tie first. A tie has to be broken by hand, and the
 * tied names are the only vote information the host is ever shown before the
 * reveal — so this returns them rather than failing with a message about them.
 */
export async function uiAdvance(
  hostToken: string,
  to: Phase,
  tieBreak?: string,
): Promise<Result<{ tied: { id: string; name: string }[] }>> {
  return attempt(async () => {
    if (to === "REVEAL" && !tieBreak) {
      const tied = await tieBreakOptions(hostToken);
      if (tied.length > 1) return { tied };
    }
    await advancePhase(hostToken, to, { tieBreak });
    return { tied: [] };
  });
}

export async function uiOverride(
  hostToken: string,
  args:
    | { kind: "withdraw"; playerId: string }
    | { kind: "revive"; playerId: string }
    | { kind: "recruit"; playerId: string }
    | { kind: "shield"; playerId: string }
    | { kind: "unshield"; playerId: string },
) {
  return attempt(async () => { await hostOverride(hostToken, args); return null; });
}

/* ------------------------------- player ------------------------------- */

export async function uiCastVote(playerToken: string, targetId: string) {
  return attempt(async () => { await castVote(playerToken, targetId); return null; });
}

export async function uiSubmitMurder(playerToken: string, targetId: string) {
  return attempt(async () => { await submitMurder(playerToken, targetId); return null; });
}
