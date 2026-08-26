import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { games, players } from "../schema";
import { markDelivered, undeliveredEvents } from "../events";
import type { Game, GameEvent } from "../types";
import { describeEvent } from "../describe";
import { postChannelMessage, sendDirectMessage } from "./rest";

/**
 * Push every undelivered event for a game out to its Discord audience, then
 * stamp it delivered. Called after any state-changing interaction — the
 * `visibility` column decides who hears about it, exactly as the web timeline
 * uses it. Idempotent enough: an event is only ever sent once because we mark
 * `delivered_at` after a successful send.
 */
export async function flushDiscord(gameId: string) {
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (!game || !game.channel_id) return;

  const pending = await undeliveredEvents(gameId);
  if (pending.length === 0) return;

  // Resolve the audiences these events might target, once.
  const aliveTraitors = await db
    .select({ discord_user_id: players.discord_user_id })
    .from(players)
    .where(
      and(
        eq(players.game_id, gameId),
        eq(players.role, "TRAITOR"),
        eq(players.status, "ALIVE"),
        isNotNull(players.discord_user_id),
      ),
    );
  const traitorIds = aliveTraitors.map((r) => r.discord_user_id!);

  for (const e of pending) {
    const text = discordLine(e);
    try {
      await route(game, e, text, traitorIds);
      await markDelivered(e.id);
    } catch (err) {
      // Leave delivered_at null so the next flush retries this row.
      console.error(`Discord delivery failed for event ${e.id}:`, err);
    }
  }
}

async function route(game: Game, e: GameEvent, text: string, traitorIds: string[]) {
  const vis = e.visibility;

  if (vis === "PUBLIC") {
    await postChannelMessage(game.channel_id!, text);
    return;
  }
  if (vis === "TRAITORS") {
    await Promise.all(traitorIds.map((id) => sendDirectMessage(id, `🗡️ ${text}`)));
    return;
  }
  if (vis === "HOST") {
    if (game.host_discord_id) await sendDirectMessage(game.host_discord_id, `🎛️ ${text}`);
    return;
  }
  if (vis.startsWith("PLAYER:")) {
    const playerId = vis.slice("PLAYER:".length);
    const [p] = await db
      .select({ discord_user_id: players.discord_user_id })
      .from(players)
      .where(eq(players.id, playerId));
    if (p?.discord_user_id) await sendDirectMessage(p.discord_user_id, `🔒 ${text}`);
    return;
  }
}

/** Prefix public lines with round context; reuse the shared describer. */
function discordLine(e: GameEvent): string {
  const body = describeEvent(e);
  return e.round_no ? `**Round ${e.round_no}** — ${body}` : body;
}
