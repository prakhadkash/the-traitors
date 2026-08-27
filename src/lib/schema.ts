import {
  bigserial, boolean, index, integer, jsonb, pgEnum, pgTable, text,
  timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * The Traitors — office edition.
 *
 * This file is the source of truth for the database. `pnpm db:generate` turns
 * it into SQL under drizzle/, and `pnpm db:migrate` applies it. Column names
 * stay snake_case and match the TS field names one-for-one, so a row read
 * through Drizzle looks exactly like the row the app has always handled.
 */

export const gamePhase = pgEnum("game_phase", [
  "LOBBY", "MISSION", "DISCUSSION", "ROUND_TABLE",
  "REVEAL", "NIGHT", "ENDGAME", "FINISHED",
]);

export const playerRole = pgEnum("player_role", ["FAITHFUL", "TRAITOR"]);

export const playerStatus = pgEnum("player_status", [
  "ALIVE", "MURDERED", "BANISHED", "WITHDRAWN",
]);

/**
 * Host accounts. A host logs in with Discord; a row is upserted on each login.
 * Players never authenticate — they use play links — so they are not here.
 */
export const users = pgTable("users", {
  discord_user_id: text("discord_user_id").primaryKey(),
  username: text("username"),
  avatar: text("avatar"),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    phase: gamePhase("phase").notNull().default("LOBBY"),
    round_no: integer("round_no").notNull().default(0),
    pot: integer("pot").notNull().default(0),
    host_token: text("host_token").notNull().unique(),
    /**
     * Shareable game invite. Players open /join/<invite_token>, sign in with
     * Discord, and a seat is claimed for their account (LOBBY only).
     */
    invite_token: text("invite_token").unique(),
    /**
     * Test mode: play consoles open by link alone (no Discord login), so one
     * person can drive every seat. Never set this on a real game.
     */
    test_mode: boolean("test_mode").notNull().default(false),
    outcome: text("outcome"),
    /** Loose host settings. `discussion_ends_at` drives the display-only timer. */
    config: jsonb("config")
      .$type<{ discussion_ends_at?: string | null }>()
      .notNull()
      .default({}),
    // Discord binding. A game lives in one guild/channel; the host is the
    // Discord user who created it (guild admins are also treated as host).
    host_discord_id: text("host_discord_id"),
    guild_id: text("guild_id"),
    channel_id: text("channel_id"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Dashboard: a host's own games.
  (t) => [index("games_host_idx").on(t.host_discord_id)],
);

export const players = pgTable(
  "players",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    game_id: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    display_name: text("display_name").notNull(),
    token: text("token").notNull().unique(),
    role: playerRole("role"),
    status: playerStatus("status").notNull().default("ALIVE"),
    seat_no: integer("seat_no").notNull(),
    /** Set when the host maps this seat to a Discord account. Null until mapped. */
    discord_user_id: text("discord_user_id"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("players_game_id_seat_no_key").on(t.game_id, t.seat_no),
    unique("players_game_id_discord_user_id_key").on(t.game_id, t.discord_user_id),
    index("players_game_idx").on(t.game_id),
  ],
);

export const rounds = pgTable(
  "rounds",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    game_id: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    started_at: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    ended_at: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    unique("rounds_game_id_number_key").on(t.game_id, t.number),
    index("rounds_game_idx").on(t.game_id, t.number.desc()),
  ],
);

export const votes = pgTable(
  "votes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    round_id: uuid("round_id")
      .notNull()
      .references(() => rounds.id, { onDelete: "cascade" }),
    voter_id: uuid("voter_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    target_id: uuid("target_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    cast_at: timestamp("cast_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // One vote per voter per round — this is what makes a vote unchangeable.
  (t) => [unique("votes_round_id_voter_id_key").on(t.round_id, t.voter_id)],
);

export const shields = pgTable(
  "shields",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    round_id: uuid("round_id")
      .notNull()
      .references(() => rounds.id, { onDelete: "cascade" }),
    player_id: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    consumed_at: timestamp("consumed_at", { withTimezone: true }),
  },
  (t) => [unique("shields_round_id_player_id_key").on(t.round_id, t.player_id)],
);

export const murders = pgTable("murders", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  // One murder per round; re-submitting overwrites the target.
  round_id: uuid("round_id")
    .notNull()
    .unique()
    .references(() => rounds.id, { onDelete: "cascade" }),
  target_id: uuid("target_id")
    .notNull()
    .references(() => players.id, { onDelete: "cascade" }),
  blocked: boolean("blocked").notNull().default(false),
  decided_at: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
});

export const missions = pgTable("missions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  round_id: uuid("round_id")
    .notNull()
    .references(() => rounds.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  /**
   * What the room is being asked to do, written before they do it. Null on a
   * mission the host only recorded afterwards, which is how every mission
   * worked before briefing existed.
   */
  brief: text("brief"),
  /**
   * The traitors' own orders for the same mission. Never leaves the server for
   * anyone else — see missionFor().
   */
  traitor_brief: text("traitor_brief"),
  pot_delta: integer("pot_delta").notNull().default(0),
  shield_to: uuid("shield_to").references(() => players.id, { onDelete: "set null" }),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The event log is the product. `visibility` is the single column that decides
 * who may read a row: 'PUBLIC' | 'TRAITORS' | 'HOST' | 'PLAYER:<uuid>'.
 */
export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    game_id: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    round_no: integer("round_no"),
    type: text("type").notNull(),
    visibility: text("visibility").notNull().default("PUBLIC"),
    actor_id: uuid("actor_id").references(() => players.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** Null until the Discord notifier has fanned this row out to its audience. */
    delivered_at: timestamp("delivered_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("events_game_idx").on(t.game_id, t.id.desc()),
    // Fast scan for the notifier: undelivered rows for a game, in append order.
    index("events_undelivered_idx")
      .on(t.game_id, t.id)
      .where(sql`${t.delivered_at} is null`),
  ],
);
