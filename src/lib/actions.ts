"use server";

import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { games, missions, murders, players, rounds, shields, votes } from "./schema";
import { appendEvent } from "./events";
import { canAdvance } from "./phases";
import { hostViewer, playerViewer, counts, activeShield, countVotes } from "./queries";
import { assertGameOwner, assertSeatOwner, requireHostSession } from "./auth/session";
import type { Game, Phase } from "./types";

const token = () => randomBytes(9).toString("base64url");

/**
 * Gate every host action. The web passes no `trusted` flag, so the caller must
 * be the signed-in owner of this game. The Discord bot passes `trusted` — it
 * has already authenticated the host through Discord and carries no web session.
 */
async function requireHost(hostToken: string, trusted = false): Promise<Game> {
  const found = await hostViewer(hostToken);
  if (!found) throw new Error("Not a valid host link.");
  if (!trusted) await assertGameOwner(found.game);
  return found.game;
}

async function currentRoundId(gameId: string, roundNo: number) {
  const [r] = await db
    .select({ id: rounds.id })
    .from(rounds)
    .where(and(eq(rounds.game_id, gameId), eq(rounds.number, roundNo)));
  if (!r) throw new Error("No round is open.");
  return r.id;
}

/* ------------------------------- setup -------------------------------- */

export async function createGame(name: string, hostDiscordId?: string, startingPot = 0) {
  const t = token();
  const invite = token();
  const [game] = await db
    .insert(games)
    .values({
      name: name || "The Traitors",
      host_token: t,
      invite_token: invite,
      host_discord_id: hostDiscordId ?? null,
      pot: Math.max(0, Math.trunc(startingPot)),
    })
    .returning();
  await appendEvent(db, { gameId: game.id, type: "GAME_CREATED", visibility: "HOST" });
  return { hostToken: t, inviteToken: invite };
}

/**
 * A signed-in Discord user claims a seat via a game's invite link. Idempotent:
 * opening the link again returns the same seat. Only open before roles are dealt.
 */
export async function joinGame(inviteToken: string): Promise<{ playerToken: string }> {
  const me = await requireHostSession(); // any signed-in Discord user
  const [game] = await db.select().from(games).where(eq(games.invite_token, inviteToken));
  if (!game) throw new Error("That invite link isn't valid.");

  const [existing] = await db
    .select({ token: players.token })
    .from(players)
    .where(and(eq(players.game_id, game.id), eq(players.discord_user_id, me.discord_user_id)));
  if (existing) return { playerToken: existing.token };

  if (game.phase !== "LOBBY") throw new Error("This game has already started — joins are closed.");

  const t = token();
  await db.transaction(async (tx) => {
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${players.seat_no}), 0) + 1` })
      .from(players)
      .where(eq(players.game_id, game.id));
    await tx.insert(players).values({
      game_id: game.id,
      display_name: me.username,
      token: t,
      seat_no: next,
      discord_user_id: me.discord_user_id,
    });
    await appendEvent(tx, {
      gameId: game.id, type: "PLAYER_JOINED", visibility: "HOST",
      payload: { name: me.username },
    });
  });
  revalidatePath(`/host/${game.host_token}`);
  return { playerToken: t };
}

export async function addPlayer(hostToken: string, displayName: string, trusted = false) {
  const game = await requireHost(hostToken, trusted);
  if (game.phase !== "LOBBY") throw new Error("Players can only be added before roles are dealt.");
  const [{ next }] = await db
    .select({ next: sql<number>`coalesce(max(${players.seat_no}), 0) + 1` })
    .from(players)
    .where(eq(players.game_id, game.id));
  await db.insert(players).values({
    game_id: game.id,
    display_name: displayName.trim(),
    token: token(),
    seat_no: next,
  });
  revalidatePath(`/host/${hostToken}`);
}

export async function removePlayer(hostToken: string, playerId: string, trusted = false) {
  const game = await requireHost(hostToken, trusted);
  if (game.phase !== "LOBBY") throw new Error("Use withdraw instead once the game has started.");
  await db.delete(players).where(and(eq(players.id, playerId), eq(players.game_id, game.id)));
  revalidatePath(`/host/${hostToken}`);
}

/**
 * Randomised so you can honestly tell the group you didn't pick. Roughly 20%
 * traitors: 2 at 8–12 players, 3 at 13+, 1 below 8 (where the game is fragile
 * anyway and ends in about three rounds).
 */
export async function assignRoles(hostToken: string, traitorCount?: number, trusted = false) {
  const game = await requireHost(hostToken, trusted);
  if (game.phase !== "LOBBY") throw new Error("Roles have already been dealt.");

  const seated = await db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.game_id, game.id));
  if (seated.length < 5) throw new Error("You need at least 5 players.");

  const n = traitorCount ?? (seated.length >= 13 ? 3 : seated.length >= 8 ? 2 : 1);
  const shuffled = [...seated];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomBytes(4).readUInt32BE(0) % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const traitors = shuffled.slice(0, n).map((p) => p.id);

  await db.transaction(async (tx) => {
    await tx.update(players).set({ role: "FAITHFUL" }).where(eq(players.game_id, game.id));
    await tx.update(players).set({ role: "TRAITOR" }).where(inArray(players.id, traitors));
    await tx.insert(rounds).values({ game_id: game.id, number: 1 });
    await tx.update(games).set({ phase: "MISSION", round_no: 1 }).where(eq(games.id, game.id));
    await appendEvent(tx, {
      gameId: game.id, roundNo: 1, type: "ROLES_ASSIGNED",
      visibility: "PUBLIC", payload: { count: seated.length, traitors: n },
    });
  });
  revalidatePath(`/host/${hostToken}`);
}

/* ------------------------------ missions ------------------------------ */

/**
 * Hand the mission out.
 *
 * The counterpart to recordMission: that one writes down what a mission was
 * worth once it is over, this one tells the room what the mission *is* while
 * they can still go and do it. Without it the app knows about missions only
 * in the past tense, and the host has to brief the task by shouting it.
 *
 * The traitors' orders ride on the same call and the same round, but on their
 * own event, so the visibility column does the keeping-quiet — exactly as it
 * does for a murder. Leave them empty and everybody simply gets the one brief.
 */
export async function briefMission(
  hostToken: string,
  args: { title: string; brief: string; traitorBrief?: string | null },
  trusted = false,
) {
  const game = await requireHost(hostToken, trusted);
  if (game.phase !== "MISSION") throw new Error("Missions are briefed during the mission phase.");

  const title = args.title.trim();
  const text = args.brief.trim();
  if (!title) throw new Error("Give the mission a name.");
  if (!text) throw new Error("Write the brief — this is what the room is told to do.");
  const secret = args.traitorBrief?.trim() || null;

  const roundId = await currentRoundId(game.id, game.round_no);

  await db.transaction(async (tx) => {
    // One mission per round. Briefing twice corrects the brief rather than
    // handing out a second task.
    const [already] = await tx
      .select({ id: missions.id })
      .from(missions)
      .where(eq(missions.round_id, roundId));

    if (already) {
      await tx
        .update(missions)
        .set({ title, brief: text, traitor_brief: secret })
        .where(eq(missions.id, already.id));
    } else {
      await tx.insert(missions).values({
        round_id: roundId, title, brief: text, traitor_brief: secret, pot_delta: 0,
      });
    }

    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "MISSION_BRIEFED",
      visibility: "PUBLIC", payload: { title, brief: text },
    });

    if (secret) {
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "MISSION_BRIEFED_TRAITORS",
        visibility: "TRAITORS", payload: { title, brief: secret },
      });
    }
  });

  revalidatePath(`/host/${hostToken}`);
}

export async function recordMission(
  hostToken: string,
  args: { title: string; potDelta: number; shieldTo?: string | null },
  trusted = false,
) {
  const game = await requireHost(hostToken, trusted);
  if (game.phase !== "MISSION") throw new Error("Missions are recorded during the mission phase.");
  const roundId = await currentRoundId(game.id, game.round_no);

  await db.transaction(async (tx) => {
    // A briefed mission already has its row. Fill in what it turned out to be
    // worth rather than filing a second mission for the same round.
    const [already] = await tx
      .select({ id: missions.id })
      .from(missions)
      .where(eq(missions.round_id, roundId));

    if (already) {
      await tx
        .update(missions)
        .set({ title: args.title, pot_delta: args.potDelta, shield_to: args.shieldTo ?? null })
        .where(eq(missions.id, already.id));
    } else {
      await tx.insert(missions).values({
        round_id: roundId,
        title: args.title,
        pot_delta: args.potDelta,
        shield_to: args.shieldTo ?? null,
      });
    }
    await tx
      .update(games)
      .set({ pot: sql`${games.pot} + ${args.potDelta}` })
      .where(eq(games.id, game.id));
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "MISSION_COMPLETED",
      visibility: "PUBLIC", payload: { title: args.title, pot_delta: args.potDelta },
    });

    if (args.shieldTo) {
      await tx
        .insert(shields)
        .values({ round_id: roundId, player_id: args.shieldTo })
        .onConflictDoNothing({ target: [shields.round_id, shields.player_id] });
      const [sp] = await tx
        .select({ display_name: players.display_name })
        .from(players)
        .where(eq(players.id, args.shieldTo));
      // Publicly: a shield exists. Privately: who holds it. That gap is the
      // whole mechanic — a survivor with no explanation looks like a traitor.
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "SHIELD_AWARDED", visibility: "PUBLIC",
      });
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "SHIELD_AWARDED_TO",
        visibility: `PLAYER:${args.shieldTo}`,
        payload: { player_id: args.shieldTo, name: sp?.display_name },
      });
    }
  });
  revalidatePath(`/host/${hostToken}`);
}

/* ---------------------------- discussion ------------------------------ */

/**
 * A countdown both consoles can watch during DISCUSSION. Display only — the
 * game still moves when the host advances, never when the clock runs out.
 * Lives in `games.config` so it needs no table of its own.
 */
export async function setDiscussionTimer(
  hostToken: string,
  minutes: number | null,
  trusted = false,
) {
  const game = await requireHost(hostToken, trusted);
  const endsAt =
    minutes === null
      ? null
      : new Date(Date.now() + Math.max(1, Math.trunc(minutes)) * 60_000).toISOString();

  await db
    .update(games)
    .set({ config: sql`coalesce(${games.config}, '{}'::jsonb) || ${JSON.stringify({ discussion_ends_at: endsAt })}::jsonb` })
    .where(eq(games.id, game.id));
  revalidatePath(`/host/${hostToken}`);
}

/* ------------------------------- voting ------------------------------- */

export async function castVote(playerToken: string, targetId: string, trusted = false) {
  const found = await playerViewer(playerToken);
  if (!found) throw new Error("Not a valid player link.");
  const { game, viewer } = found;
  if (viewer.kind !== "player") throw new Error("Not a player.");
  const me = viewer.player;
  if (!trusted && !game.test_mode) await assertSeatOwner(me);

  if (game.phase !== "ROUND_TABLE") throw new Error("Voting isn't open.");
  if (me.status !== "ALIVE") throw new Error("Dead players don't vote.");
  if (targetId === me.id) throw new Error("You can't vote for yourself.");

  const [target] = await db
    .select({ status: players.status })
    .from(players)
    .where(and(eq(players.id, targetId), eq(players.game_id, game.id)));
  if (!target || target.status !== "ALIVE") throw new Error("That player isn't in the game.");

  const roundId = await currentRoundId(game.id, game.round_no);
  await db.transaction(async (tx) => {
    // Locks on submit. No changing your mind once it's in.
    await tx
      .insert(votes)
      .values({ round_id: roundId, voter_id: me.id, target_id: targetId })
      .onConflictDoNothing({ target: [votes.round_id, votes.voter_id] });
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "VOTE_CAST",
      visibility: "HOST", actorId: me.id, payload: { voter: me.display_name },
    });
  });
  revalidatePath(`/play/${playerToken}`);
}

export async function submitMurder(playerToken: string, targetId: string, trusted = false) {
  const found = await playerViewer(playerToken);
  if (!found) throw new Error("Not a valid player link.");
  const { game, viewer } = found;
  if (viewer.kind !== "player") throw new Error("Not a player.");
  const me = viewer.player;
  if (!trusted && !game.test_mode) await assertSeatOwner(me);

  if (me.role !== "TRAITOR" || me.status !== "ALIVE") throw new Error("Not available to you.");
  if (game.phase !== "NIGHT") throw new Error("It isn't night.");

  const [target] = await db
    .select({
      display_name: players.display_name,
      role: players.role,
      status: players.status,
    })
    .from(players)
    .where(and(eq(players.id, targetId), eq(players.game_id, game.id)));
  if (!target || target.status !== "ALIVE") throw new Error("That player isn't in the game.");
  if (target.role === "TRAITOR") throw new Error("Traitors don't murder each other.");

  const roundId = await currentRoundId(game.id, game.round_no);
  await db.transaction(async (tx) => {
    await tx
      .insert(murders)
      .values({ round_id: roundId, target_id: targetId })
      .onConflictDoUpdate({
        target: murders.round_id,
        set: { target_id: targetId, decided_at: new Date() },
      });
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "MURDER_SUBMITTED",
      visibility: "TRAITORS", actorId: me.id, payload: { name: target.display_name },
    });
  });
  revalidatePath(`/play/${playerToken}`);
}

/* --------------------------- phase machine ---------------------------- */

/**
 * Resolutions run inside the same transaction as the event append, so the
 * log can never disagree with the state.
 */
export async function advancePhase(
  hostToken: string,
  to: Phase,
  opts?: { tieBreak?: string },
  trusted = false,
) {
  const game = await requireHost(hostToken, trusted);
  if (!canAdvance(game, to)) {
    throw new Error(`Can't move from ${game.phase} to ${to}.`);
  }

  // A timer belongs to one discussion. Leaving the phase retires it.
  await db
    .update(games)
    .set({ config: sql`coalesce(${games.config}, '{}'::jsonb) || '{"discussion_ends_at":null}'::jsonb` })
    .where(eq(games.id, game.id));

  if (game.phase === "ROUND_TABLE" && to === "REVEAL") {
    await resolveBanishment(game, opts?.tieBreak);
  } else if (game.phase === "NIGHT" && to === "MISSION") {
    await resolveNight(game);
  } else {
    await db.transaction(async (tx) => {
      await tx.update(games).set({ phase: to }).where(eq(games.id, game.id));
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "PHASE_ADVANCED",
        visibility: "PUBLIC", payload: { to },
      });
    });
  }

  await checkWin(game.id, hostToken);
  revalidatePath(`/host/${hostToken}`);
}

/**
 * The tied names, and only the tied names. The host can't see the tally, so
 * when an advance is refused for a tie this is the one fact they need to
 * resolve it — not the counts, not who voted for whom.
 */
export async function tieBreakOptions(hostToken: string, trusted = false) {
  const game = await requireHost(hostToken, trusted);
  const rows = await countVotes(game);
  if (rows.length === 0) return [];
  const top = rows[0].votes;
  const tied = rows.filter((r) => r.votes === top);
  return tied.length > 1 ? tied.map((r) => ({ id: r.target_id, name: r.name })) : [];
}

async function resolveBanishment(game: Game, tieBreak?: string) {
  const rows = await countVotes(game);

  if (rows.length === 0) throw new Error("Nobody voted. Hold the round table open.");

  const top = rows[0].votes;
  const tied = rows.filter((r) => r.votes === top);
  let banishedId: string;

  if (tied.length > 1) {
    if (!tieBreak) throw new Error("Tied vote. Pick who goes.");
    if (!tied.some((r) => r.target_id === tieBreak)) throw new Error("That player isn't tied.");
    banishedId = tieBreak;
  } else {
    banishedId = rows[0].target_id;
  }

  await db.transaction(async (tx) => {
    const [p] = await tx
      .update(players)
      .set({ status: "BANISHED" })
      .where(eq(players.id, banishedId))
      .returning({ display_name: players.display_name, role: players.role });
    await tx.update(games).set({ phase: "REVEAL" }).where(eq(games.id, game.id));
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "VOTES_LOCKED", visibility: "PUBLIC",
    });
    if (tied.length > 1) {
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "TIE_BROKEN", visibility: "PUBLIC",
      });
    }
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "BANISHED", visibility: "PUBLIC",
      actorId: banishedId, payload: { name: p.display_name, role: p.role },
    });
  });
}

async function resolveNight(game: Game) {
  const roundId = await currentRoundId(game.id, game.round_no);
  const [murder] = await db
    .select({ target_id: murders.target_id })
    .from(murders)
    .where(eq(murders.round_id, roundId));
  const shield = await activeShield(game);
  const next = game.round_no + 1;

  await db.transaction(async (tx) => {
    if (!murder) {
      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "NO_DEATH", visibility: "PUBLIC",
      });
    } else {
      const [target] = await tx
        .select({ display_name: players.display_name })
        .from(players)
        .where(eq(players.id, murder.target_id));
      const blocked = shield?.player_id === murder.target_id;

      await appendEvent(tx, {
        gameId: game.id, roundNo: game.round_no, type: "MURDER_ATTEMPTED",
        visibility: "TRAITORS", payload: { name: target.display_name },
      });

      if (blocked) {
        await tx.update(murders).set({ blocked: true }).where(eq(murders.round_id, roundId));
        await tx
          .update(shields)
          .set({ consumed_at: new Date() })
          .where(eq(shields.round_id, roundId));
        // Host sees why. The shield holder is never told they were targeted —
        // they'd play differently, and the confusion is the best part.
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "MURDER_BLOCKED",
          visibility: "HOST", payload: { name: target.display_name },
        });
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "NO_DEATH", visibility: "PUBLIC",
        });
      } else {
        await tx
          .update(players)
          .set({ status: "MURDERED" })
          .where(eq(players.id, murder.target_id));
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "MURDERED", visibility: "PUBLIC",
          actorId: murder.target_id, payload: { name: target.display_name },
        });
      }
    }

    await tx.update(rounds).set({ ended_at: new Date() }).where(eq(rounds.id, roundId));
    await tx.insert(rounds).values({ game_id: game.id, number: next });
    await tx
      .update(games)
      .set({ phase: "MISSION", round_no: next })
      .where(eq(games.id, game.id));
  });
}

/**
 * Traitors win the moment they can't be outvoted. That's earlier than most
 * people expect, and it's why the endgame greed vote exists.
 */
async function checkWin(gameId: string, hostToken: string) {
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (game.phase === "FINISHED") return;
  const c = await counts(game);

  let outcome: string | null = null;
  if (c.traitors === 0) outcome = "the faithful found every traitor";
  else if (c.traitors >= c.faithful) outcome = "the traitors can no longer be outvoted";

  if (outcome) {
    await db.transaction(async (tx) => {
      await tx.update(games).set({ phase: "FINISHED", outcome }).where(eq(games.id, gameId));
      await appendEvent(tx, {
        gameId, roundNo: game.round_no, type: "GAME_ENDED",
        visibility: "PUBLIC", payload: { outcome },
      });
    });
  } else if (c.alive <= 4 && game.phase !== "ENDGAME") {
    await db.update(games).set({ phase: "ENDGAME" }).where(eq(games.id, gameId));
  }
  revalidatePath(`/host/${hostToken}`);
}

/* ------------------------------ overrides ----------------------------- */

/** You will need these. Someone always quits or goes on leave mid-game. */
export async function hostOverride(
  hostToken: string,
  args:
    | { kind: "withdraw"; playerId: string }
    | { kind: "revive"; playerId: string }
    | { kind: "recruit"; playerId: string }
    | { kind: "shield"; playerId: string }
    | { kind: "unshield"; playerId: string }
    | { kind: "setPot"; pot: number }
    | { kind: "setPhase"; phase: Phase },
  trusted = false,
) {
  const game = await requireHost(hostToken, trusted);
  // The shield lives on the open round, so it needs one before it can move.
  const roundId =
    args.kind === "shield" || args.kind === "unshield"
      ? await currentRoundId(game.id, game.round_no)
      : null;

  await db.transaction(async (tx) => {
    let detail = "";
    switch (args.kind) {
      case "withdraw": {
        const [p] = await tx
          .update(players)
          .set({ status: "WITHDRAWN" })
          .where(eq(players.id, args.playerId))
          .returning({ display_name: players.display_name });
        detail = `${p.display_name} withdrew`;
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "WITHDRAWN",
          visibility: "PUBLIC", payload: { name: p.display_name },
        });
        break;
      }
      case "revive": {
        const [p] = await tx
          .update(players)
          .set({ status: "ALIVE" })
          .where(eq(players.id, args.playerId))
          .returning({ display_name: players.display_name });
        detail = `${p.display_name} restored to the game`;
        break;
      }
      case "recruit": {
        const [p] = await tx
          .update(players)
          .set({ role: "TRAITOR" })
          .where(eq(players.id, args.playerId))
          .returning({ display_name: players.display_name });
        detail = `${p.display_name} recruited`;
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "RECRUITED",
          visibility: "TRAITORS", payload: { name: p.display_name },
        });
        break;
      }
      case "shield": {
        // One shield per round. Move it rather than stacking a second one.
        await tx.delete(shields).where(eq(shields.round_id, roundId!));
        await tx.insert(shields).values({ round_id: roundId!, player_id: args.playerId });
        const [p] = await tx
          .select({ display_name: players.display_name })
          .from(players)
          .where(eq(players.id, args.playerId));
        detail = `${p.display_name} was given the shield`;
        // Same asymmetry as a mission shield: the group learns one exists,
        // only the holder learns they hold it.
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "SHIELD_AWARDED", visibility: "PUBLIC",
        });
        await appendEvent(tx, {
          gameId: game.id, roundNo: game.round_no, type: "SHIELD_AWARDED_TO",
          visibility: `PLAYER:${args.playerId}`,
          payload: { player_id: args.playerId, name: p.display_name },
        });
        break;
      }
      case "unshield": {
        await tx
          .delete(shields)
          .where(and(eq(shields.round_id, roundId!), eq(shields.player_id, args.playerId)));
        const [p] = await tx
          .select({ display_name: players.display_name })
          .from(players)
          .where(eq(players.id, args.playerId));
        detail = `the shield was taken from ${p.display_name}`;
        break;
      }
      case "setPot":
        await tx.update(games).set({ pot: args.pot }).where(eq(games.id, game.id));
        detail = `pot set to ${args.pot}`;
        break;
      case "setPhase":
        await tx.update(games).set({ phase: args.phase }).where(eq(games.id, game.id));
        detail = `phase forced to ${args.phase}`;
        break;
    }
    await appendEvent(tx, {
      gameId: game.id, roundNo: game.round_no, type: "HOST_OVERRIDE",
      visibility: "HOST", payload: { detail },
    });
  });

  await checkWin(game.id, hostToken);
  revalidatePath(`/host/${hostToken}`);
}
