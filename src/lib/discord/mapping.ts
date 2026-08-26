import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "../db";
import { games, players } from "../schema";
import type { Game, Player } from "../types";

/**
 * One live game per guild. A game is "live" until FINISHED; the newest
 * non-finished game in the guild is the one commands act on.
 */
export async function activeGameForGuild(guildId: string): Promise<Game | null> {
  const [game] = await db
    .select()
    .from(games)
    .where(and(eq(games.guild_id, guildId), ne(games.phase, "FINISHED")))
    .orderBy(desc(games.created_at))
    .limit(1);
  return game ?? null;
}

export async function playerByDiscord(
  gameId: string,
  discordUserId: string,
): Promise<Player | null> {
  const [p] = await db
    .select()
    .from(players)
    .where(and(eq(players.game_id, gameId), eq(players.discord_user_id, discordUserId)));
  return p ?? null;
}

/** Host = the creator's Discord id, or any guild admin (checked by caller). */
export function isHost(game: Game & { host_discord_id?: string | null }, discordUserId: string) {
  return game.host_discord_id === discordUserId;
}

/** Bind a Discord guild/channel/creator to a game right after createGame(). */
export async function bindGuild(
  gameId: string,
  args: { guildId: string; channelId: string; hostDiscordId: string },
) {
  await db
    .update(games)
    .set({
      guild_id: args.guildId,
      channel_id: args.channelId,
      host_discord_id: args.hostDiscordId,
    })
    .where(eq(games.id, gameId));
}

/** Host maps a seat to a Discord account. Returns the updated player name. */
export async function linkPlayer(
  gameId: string,
  playerId: string,
  discordUserId: string,
): Promise<{ display_name: string } | null> {
  const [p] = await db
    .update(players)
    .set({ discord_user_id: discordUserId })
    .where(and(eq(players.id, playerId), eq(players.game_id, gameId)))
    .returning({ display_name: players.display_name });
  return p ?? null;
}

/** Everyone in the game the host might want to @-mention or DM. */
export async function seatRoster(gameId: string) {
  return db
    .select({
      id: players.id,
      display_name: players.display_name,
      seat_no: players.seat_no,
      discord_user_id: players.discord_user_id,
    })
    .from(players)
    .where(eq(players.game_id, gameId))
    .orderBy(players.seat_no);
}
