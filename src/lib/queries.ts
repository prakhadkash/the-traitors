import { and, asc, count, desc, eq, exists, isNull, sql } from "drizzle-orm";
import { db } from "./db";
import { eventsFor } from "./events";
import { games, players, rounds, shields, murders, votes } from "./schema";
import type { Game, GameEvent, Player, PublicPlayer, Viewer } from "./types";

/* ------------------------------------------------------------------ *
 * Auth is a single opaque token in the URL. DM it once, they bookmark
 * it. For a three-week office game, signup friction would kill adoption
 * harder than anything this threat model deserves.
 * ------------------------------------------------------------------ */

export async function hostViewer(token: string): Promise<{ game: Game; viewer: Viewer } | null> {
  const [game] = await db.select().from(games).where(eq(games.host_token, token));
  if (!game) return null;
  return { game, viewer: { kind: "host", game_id: game.id } };
}

export async function playerViewer(token: string): Promise<{ game: Game; viewer: Viewer } | null> {
  const [player] = await db.select().from(players).where(eq(players.token, token));
  if (!player) return null;
  const [game] = await db.select().from(games).where(eq(games.id, player.game_id));
  if (!game) return null;
  return { game, viewer: { kind: "player", game_id: game.id, player } };
}

/* ------------------------------------------------------------------ *
 * Reads. Every one of these filters server-side. The tempting shortcut
 * — ship the full roster including `role` and hide it in the component
 * — is how this dies on day two, in an office full of developers.
 * ------------------------------------------------------------------ */

export async function rosterFor(viewer: Viewer, game: Game): Promise<PublicPlayer[]> {
  if (viewer.kind === "host") {
    return db
      .select({
        id: players.id,
        display_name: players.display_name,
        status: players.status,
        seat_no: players.seat_no,
        role: players.role,
        token: players.token,
        has_voted: sql<boolean>`${exists(
          db
            .select({ one: sql`1` })
            .from(votes)
            .innerJoin(rounds, eq(rounds.id, votes.round_id))
            .where(
              and(
                eq(votes.voter_id, players.id),
                eq(rounds.game_id, game.id),
                eq(rounds.number, game.round_no),
              ),
            ),
        )}`,
      })
      .from(players)
      .where(eq(players.game_id, game.id))
      .orderBy(asc(players.seat_no));
  }

  const me = viewer.player;
  const revealAll = game.phase === "FINISHED";
  const iAmTraitor = me.role === "TRAITOR";

  const rows = await db
    .select({
      id: players.id,
      display_name: players.display_name,
      status: players.status,
      seat_no: players.seat_no,
      role: players.role,
    })
    .from(players)
    .where(eq(players.game_id, game.id))
    .orderBy(asc(players.seat_no));

  return rows.map((r) => ({
    id: r.id,
    display_name: r.display_name,
    seat_no: r.seat_no,
    status: r.status,
    // Roles surface to players only when the game is over, or for the
    // player themselves. Banishment reveals go through the event log.
    role: revealAll || r.id === me.id ? r.role : undefined,
    // A traitor sees their co-traitors. This is the only place the
    // traitor roster is ever rendered.
    is_traitor_ally: iAmTraitor && r.role === "TRAITOR" && r.id !== me.id ? true : undefined,
  }));
}

/**
 * Tally is refused until the reveal — checked against the DB, not a client
 * flag, and refused to the host too. The host runs this on a screen share; a
 * live tally on that screen is the same leak as a live tally in the API.
 * Who has voted is a separate, safe fact and lives on the roster.
 */
export async function tallyFor(viewer: Viewer, game: Game) {
  const revealed = ["REVEAL", "ENDGAME", "FINISHED"].includes(game.phase);
  if (!revealed) return null;
  return countVotes(game);
}

/** Raw per-target counts for the current round, highest first. */
async function countVotes(game: Game) {
  return db
    .select({
      target_id: votes.target_id,
      name: players.display_name,
      votes: count().as("votes"),
    })
    .from(votes)
    .innerJoin(rounds, eq(rounds.id, votes.round_id))
    .innerJoin(players, eq(players.id, votes.target_id))
    .where(and(eq(rounds.game_id, game.id), eq(rounds.number, game.round_no)))
    .groupBy(votes.target_id, players.display_name)
    .orderBy(desc(count()), asc(players.display_name));
}

export { countVotes };

export async function myVote(viewer: Viewer, game: Game): Promise<string | null> {
  if (viewer.kind !== "player") return null;
  const [row] = await db
    .select({ target_id: votes.target_id })
    .from(votes)
    .innerJoin(rounds, eq(rounds.id, votes.round_id))
    .where(
      and(
        eq(rounds.game_id, game.id),
        eq(rounds.number, game.round_no),
        eq(votes.voter_id, viewer.player.id),
      ),
    );
  return row?.target_id ?? null;
}

export async function pendingMurder(game: Game) {
  const [row] = await db
    .select({ target_id: murders.target_id, name: players.display_name })
    .from(murders)
    .innerJoin(rounds, eq(rounds.id, murders.round_id))
    .innerJoin(players, eq(players.id, murders.target_id))
    .where(and(eq(rounds.game_id, game.id), eq(rounds.number, game.round_no)));
  return row ?? null;
}

export async function activeShield(game: Game) {
  const [row] = await db
    .select({ player_id: shields.player_id, name: players.display_name })
    .from(shields)
    .innerJoin(rounds, eq(rounds.id, shields.round_id))
    .innerJoin(players, eq(players.id, shields.player_id))
    .where(
      and(
        eq(rounds.game_id, game.id),
        eq(rounds.number, game.round_no),
        isNull(shields.consumed_at),
      ),
    );
  return row ?? null;
}

/**
 * Whether *you* hold this round's shield. Scoped to the asking player, so it
 * can never answer the far more interesting question of who else holds one.
 */
export async function myShield(viewer: Viewer, game: Game): Promise<boolean> {
  if (viewer.kind !== "player") return false;
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(shields)
    .innerJoin(rounds, eq(rounds.id, shields.round_id))
    .where(
      and(
        eq(rounds.game_id, game.id),
        eq(rounds.number, game.round_no),
        eq(shields.player_id, viewer.player.id),
        isNull(shields.consumed_at),
      ),
    );
  return Boolean(row);
}

export async function counts(game: Game) {
  const [row] = await db
    .select({
      alive: sql<number>`count(*) filter (where ${players.status} = 'ALIVE')::int`,
      traitors: sql<number>`count(*) filter (where ${players.status} = 'ALIVE' and ${players.role} = 'TRAITOR')::int`,
      faithful: sql<number>`count(*) filter (where ${players.status} = 'ALIVE' and ${players.role} = 'FAITHFUL')::int`,
    })
    .from(players)
    .where(eq(players.game_id, game.id));
  return row;
}

/** One assembled payload per dashboard. The route and the page share this. */
export async function gameState(viewer: Viewer, game: Game) {
  const [roster, tally, vote, timeline, shield, murder, count, mine] = await Promise.all([
    rosterFor(viewer, game),
    tallyFor(viewer, game),
    myVote(viewer, game),
    eventsFor(viewer),
    viewer.kind === "host" ? activeShield(game) : Promise.resolve(null),
    viewer.kind === "host" ? pendingMurder(game) : Promise.resolve(null),
    viewer.kind === "host" ? counts(game) : Promise.resolve(null),
    myShield(viewer, game),
  ]);

  return {
    game: {
      id: game.id, name: game.name, phase: game.phase,
      round_no: game.round_no, pot: game.pot, outcome: game.outcome,
      // The invite link is host-only — never expose it in a player payload.
      invite_token: viewer.kind === "host" ? game.invite_token : null,
      // Display-only countdown. Safe for everyone: it says when talk is meant
      // to stop, nothing about who anybody is.
      discussion_ends_at: game.config?.discussion_ends_at ?? null,
    },
    me: viewer.kind === "player" ? {
      id: viewer.player.id,
      display_name: viewer.player.display_name,
      role: viewer.player.role,
      status: viewer.player.status,
      // Your own shield only — never anyone else's.
      has_shield: mine,
    } : null,
    roster,
    tally,
    my_vote: vote,
    timeline: timeline as GameEvent[],
    host: viewer.kind === "host" ? { shield, murder, counts: count } : null,
  };
}

export type GameState = Awaited<ReturnType<typeof gameState>>;

/** Resolve a game by its shareable invite token. */
export async function gameByInvite(inviteToken: string): Promise<Game | null> {
  const [game] = await db.select().from(games).where(eq(games.invite_token, inviteToken));
  return game ?? null;
}

/** The play token for a Discord user's seat in a game, if they hold one. */
export async function seatTokenFor(gameId: string, discordUserId: string): Promise<string | null> {
  const [row] = await db
    .select({ token: players.token })
    .from(players)
    .where(and(eq(players.game_id, gameId), eq(players.discord_user_id, discordUserId)));
  return row?.token ?? null;
}

/** Games a host owns, newest first — the web dashboard. */
export async function gamesForHost(discordUserId: string) {
  return db
    .select({
      id: games.id,
      name: games.name,
      phase: games.phase,
      host_token: games.host_token,
      created_at: games.created_at,
    })
    .from(games)
    .where(eq(games.host_discord_id, discordUserId))
    .orderBy(desc(games.created_at));
}

/** How many seats are taken. The join page shows this before you commit. */
export async function seatCount(gameId: string): Promise<number> {
  const [row] = await db
    .select({ seats: count() })
    .from(players)
    .where(eq(players.game_id, gameId));
  return row?.seats ?? 0;
}

export type { Player };
