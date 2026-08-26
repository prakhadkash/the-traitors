import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "../db";
import { games, players } from "../schema";
import {
  createGame, addPlayer, assignRoles, recordMission,
  advancePhase, castVote, submitMurder, hostOverride,
} from "../actions";
import { nextPhase } from "../phases";
import type { Game, Phase, Player } from "../types";
import { flushDiscord } from "./deliver";
import { activeGameForGuild, playerByDiscord, isHost, bindGuild, linkPlayer, seatRoster } from "./mapping";

/* ------------------------------ Discord wire types ---------------------- */

export type Interaction = {
  type: number; // 1 PING, 2 COMMAND, 3 COMPONENT
  id: string;
  token: string;
  guild_id?: string;
  channel_id?: string;
  member?: { user: { id: string; username: string }; permissions?: string };
  user?: { id: string; username: string };
  data?: {
    name?: string; // command name
    custom_id?: string; // component id
    options?: { name: string; value: string | number | boolean }[];
  };
};

export type Reply = { content: string; components?: unknown[]; ephemeral?: boolean };

const ADMIN = 0x8n; // ADMINISTRATOR permission bit

/* ------------------------------ helpers --------------------------------- */

function actor(i: Interaction) {
  const u = i.member?.user ?? i.user;
  return { id: u?.id ?? "", name: u?.username ?? "someone" };
}

function isGuildAdmin(i: Interaction) {
  const perms = i.member?.permissions;
  return perms ? (BigInt(perms) & ADMIN) === ADMIN : false;
}

function opt(i: Interaction, name: string) {
  return i.data?.options?.find((o) => o.name === name)?.value;
}

async function requireGame(i: Interaction): Promise<Game> {
  if (!i.guild_id) throw new Error("Run this in a server channel.");
  const game = await activeGameForGuild(i.guild_id);
  if (!game) throw new Error("No game here yet. A host runs **/newgame** first.");
  return game;
}

function requireHostRole(i: Interaction, game: Game) {
  const me = actor(i).id;
  if (!isHost(game, me) && !isGuildAdmin(i)) {
    throw new Error("Only the host (or a server admin) can do that.");
  }
}

async function aliveButtons(gameId: string, prefix: string, exclude?: string, faithfulOnly = false) {
  const rows = await db
    .select({ id: players.id, display_name: players.display_name, role: players.role })
    .from(players)
    .where(and(eq(players.game_id, gameId), eq(players.status, "ALIVE")))
    .orderBy(players.seat_no);
  const targets = rows.filter(
    (r) => r.id !== exclude && (!faithfulOnly || r.role !== "TRAITOR"),
  );
  // Discord: max 5 buttons per action row, max 5 rows.
  const rowsOut: unknown[] = [];
  for (let n = 0; n < targets.length && rowsOut.length < 5; n += 5) {
    rowsOut.push({
      type: 1,
      components: targets.slice(n, n + 5).map((t) => ({
        type: 2, style: 1, label: t.display_name, custom_id: `${prefix}:${t.id}`,
      })),
    });
  }
  return rowsOut;
}

/* ------------------------------ dispatch -------------------------------- */

export async function handleInteraction(i: Interaction): Promise<Reply> {
  if (i.type === 3) return handleComponent(i);
  const name = i.data?.name ?? "";
  switch (name) {
    case "newgame":  return cmdNewGame(i);
    case "addplayer": return cmdAddPlayer(i);
    case "link":     return cmdLink(i);
    case "deal":     return cmdDeal(i);
    case "roles":    return cmdRoles(i);
    case "simvote":  return cmdSimVote(i);
    case "simmurder": return cmdSimMurder(i);
    case "mission":  return cmdMission(i);
    case "advance":  return cmdAdvance(i);
    case "me":       return cmdMe(i);
    case "vote":     return cmdVote(i);
    case "murder":   return cmdMurder(i);
    case "state":    return cmdState(i);
    case "withdraw": return cmdWithdraw(i);
    default:         return { content: `Unknown command: ${name}`, ephemeral: true };
  }
}

/* --------------------------------- host --------------------------------- */

async function cmdNewGame(i: Interaction): Promise<Reply> {
  if (!i.guild_id || !i.channel_id) throw new Error("Run this in a server channel.");
  const existing = await activeGameForGuild(i.guild_id);
  if (existing) throw new Error("A game is already running here. Finish it first.");

  const name = String(opt(i, "name") ?? "The Traitors");
  const { hostToken } = await createGame(name);
  const [game] = await db.select().from(games).where(eq(games.host_token, hostToken));
  await bindGuild(game.id, {
    guildId: i.guild_id, channelId: i.channel_id, hostDiscordId: actor(i).id,
  });
  await flushDiscord(game.id);
  return {
    content: `🏰 **${name}** created. You are the host.\n` +
      `Add seats with **/addplayer**, map each to a Discord user with **/link**, then **/deal**.`,
    ephemeral: true,
  };
}

async function cmdAddPlayer(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const name = String(opt(i, "name") ?? "").trim();
  if (!name) throw new Error("Give the seat a name.");
  await addPlayer(game.host_token, name, true);
  const roster = await seatRoster(game.id);
  const seat = roster.find((r) => r.display_name === name);
  return {
    content: `➕ Added **${name}** (seat ${seat?.seat_no}). ` +
      `Map them with **/link seat:${seat?.seat_no} user:@them**.`,
    ephemeral: true,
  };
}

async function cmdLink(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const seatNo = Number(opt(i, "seat"));
  const userId = String(opt(i, "user"));
  const [seat] = await db
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.game_id, game.id), eq(players.seat_no, seatNo)));
  if (!seat) throw new Error(`No seat ${seatNo}.`);
  const linked = await linkPlayer(game.id, seat.id, userId);
  return { content: `🔗 Seat ${seatNo} (**${linked?.display_name}**) is now <@${userId}>.`, ephemeral: true };
}

async function cmdDeal(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const test = opt(i, "test") === true;
  if (!test) {
    const unmapped = await db
      .select({ display_name: players.display_name })
      .from(players)
      .where(and(eq(players.game_id, game.id), isNull(players.discord_user_id)));
    if (unmapped.length) {
      throw new Error(`Map everyone first, or use \`/deal test:true\`. Unmapped: ${unmapped.map((u) => u.display_name).join(", ")}`);
    }
  }
  await assignRoles(game.host_token, undefined, true);
  await flushDiscord(game.id);
  return {
    content: test
      ? "🧪 Roles dealt in **test mode**. Unlinked seats got no DM — use **/roles** to see them and **/simvote** / **/simmurder** to drive them."
      : "🎭 Roles dealt. Each player got their role by DM. Mission phase is open.",
    ephemeral: true,
  };
}

/* --------------------------- solo test helpers -------------------------- */

async function seatPlayer(gameId: string, seatNo: number): Promise<Player> {
  const [p] = await db
    .select()
    .from(players)
    .where(and(eq(players.game_id, gameId), eq(players.seat_no, seatNo)));
  if (!p) throw new Error(`No seat ${seatNo}.`);
  return p;
}

async function cmdRoles(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const rows = await db
    .select({
      seat_no: players.seat_no,
      display_name: players.display_name,
      role: players.role,
      status: players.status,
    })
    .from(players)
    .where(eq(players.game_id, game.id))
    .orderBy(players.seat_no);
  if (!rows.length) return { content: "No players yet.", ephemeral: true };
  const lines = rows.map((r) =>
    `${r.seat_no}. **${r.display_name}** — ${r.role ?? "—"}${r.status === "ALIVE" ? "" : ` (${r.status})`}`,
  );
  return { content: `🎭 Roles (host only):\n${lines.join("\n")}`, ephemeral: true };
}

async function cmdSimVote(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const voter = await seatPlayer(game.id, Number(opt(i, "seat")));
  const target = await seatPlayer(game.id, Number(opt(i, "target")));
  await castVote(voter.token, target.id, true);
  await flushDiscord(game.id);
  return { content: `🗳️ Seat ${voter.seat_no} (${voter.display_name}) voted for ${target.display_name}.`, ephemeral: true };
}

async function cmdSimMurder(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const killer = await seatPlayer(game.id, Number(opt(i, "seat")));
  const target = await seatPlayer(game.id, Number(opt(i, "target")));
  await submitMurder(killer.token, target.id, true);
  await flushDiscord(game.id);
  return { content: `🗡️ Seat ${killer.seat_no} (${killer.display_name}) targeted ${target.display_name}.`, ephemeral: true };
}

async function cmdMission(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const title = String(opt(i, "title") ?? "Mission");
  const pot = Number(opt(i, "pot") ?? 0);
  const shieldUser = opt(i, "shield") ? String(opt(i, "shield")) : null;
  let shieldTo: string | null = null;
  if (shieldUser) {
    const p = await playerByDiscord(game.id, shieldUser);
    if (!p) throw new Error("That shield winner isn't a mapped player.");
    shieldTo = p.id;
  }
  await recordMission(game.host_token, { title, potDelta: pot, shieldTo }, true);
  await flushDiscord(game.id);
  return { content: `🎯 Recorded "${title}" (+${pot}).${shieldTo ? " Shield awarded privately." : ""}`, ephemeral: true };
}

async function cmdAdvance(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const to = (opt(i, "to") ? String(opt(i, "to")) : nextPhase(game.phase)) as Phase | null;
  if (!to) throw new Error("Nothing to advance to.");
  const tieBreakUser = opt(i, "tiebreak") ? String(opt(i, "tiebreak")) : undefined;
  let tieBreak: string | undefined;
  if (tieBreakUser) {
    const p = await playerByDiscord(game.id, tieBreakUser);
    tieBreak = p?.id;
  }
  await advancePhase(game.host_token, to, tieBreak ? { tieBreak } : undefined, true);
  await flushDiscord(game.id);
  return { content: `⏭️ Advanced to **${to}**.`, ephemeral: true };
}

async function cmdWithdraw(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  requireHostRole(i, game);
  const userId = String(opt(i, "user"));
  const p = await playerByDiscord(game.id, userId);
  if (!p) throw new Error("Not a mapped player.");
  await hostOverride(game.host_token, { kind: "withdraw", playerId: p.id }, true);
  await flushDiscord(game.id);
  return { content: `👋 <@${userId}> withdrawn.`, ephemeral: true };
}

/* -------------------------------- player -------------------------------- */

async function requirePlayer(i: Interaction): Promise<{ game: Game; me: Player }> {
  const game = await requireGame(i);
  const me = await playerByDiscord(game.id, actor(i).id);
  if (!me) throw new Error("You're not in this game.");
  return { game, me };
}

async function cmdMe(i: Interaction): Promise<Reply> {
  const { game, me } = await requirePlayer(i);
  if (!me.role) return { content: "Roles haven't been dealt yet.", ephemeral: true };
  let extra = "";
  if (me.role === "TRAITOR") {
    const allies = await db
      .select({ display_name: players.display_name })
      .from(players)
      .where(
        and(
          eq(players.game_id, game.id),
          eq(players.role, "TRAITOR"),
          ne(players.id, me.id),
          eq(players.status, "ALIVE"),
        ),
      );
    extra = allies.length
      ? `\nYour fellow traitors: ${allies.map((a) => a.display_name).join(", ")}.`
      : "\nYou are the last traitor standing.";
  }
  return { content: `You are a **${me.role}**.${extra}`, ephemeral: true };
}

async function cmdVote(i: Interaction): Promise<Reply> {
  const { game, me } = await requirePlayer(i);
  if (game.phase !== "ROUND_TABLE") throw new Error("Voting isn't open.");
  if (me.status !== "ALIVE") throw new Error("Dead players don't vote.");
  const components = await aliveButtons(game.id, "vote", me.id);
  return { content: "Cast your vote — it locks once you tap.", components, ephemeral: true };
}

async function cmdMurder(i: Interaction): Promise<Reply> {
  const { game, me } = await requirePlayer(i);
  if (me.role !== "TRAITOR" || me.status !== "ALIVE") throw new Error("Not available to you.");
  if (game.phase !== "NIGHT") throw new Error("It isn't night.");
  const components = await aliveButtons(game.id, "murder", me.id, true);
  return { content: "Choose tonight's target.", components, ephemeral: true };
}

async function cmdState(i: Interaction): Promise<Reply> {
  const game = await requireGame(i);
  const [c] = await db
    .select({ alive: count() })
    .from(players)
    .where(and(eq(players.game_id, game.id), eq(players.status, "ALIVE")));
  return {
    content: `**${game.name}** — phase **${game.phase}**, round ${game.round_no}, ` +
      `pot ${game.pot}, ${c.alive} alive.`,
    ephemeral: true,
  };
}

/* ------------------------------ components ------------------------------ */

async function handleComponent(i: Interaction): Promise<Reply> {
  const id = i.data?.custom_id ?? "";
  const [kind, targetId] = id.split(":");
  const { game, me } = await requirePlayer(i);

  if (kind === "vote") {
    await castVote(me.token, targetId, true);
    await flushDiscord(game.id);
    return { content: "🗳️ Vote locked.", ephemeral: true };
  }
  if (kind === "murder") {
    await submitMurder(me.token, targetId, true);
    await flushDiscord(game.id);
    return { content: "🗡️ Target submitted.", ephemeral: true };
  }
  return { content: "Unknown action.", ephemeral: true };
}
