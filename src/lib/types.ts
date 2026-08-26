export type Phase =
  | "LOBBY" | "MISSION" | "DISCUSSION" | "ROUND_TABLE"
  | "REVEAL" | "NIGHT" | "ENDGAME" | "FINISHED";

export type Role = "FAITHFUL" | "TRAITOR";
export type Status = "ALIVE" | "MURDERED" | "BANISHED" | "WITHDRAWN";

export type Game = {
  id: string; name: string; phase: Phase; round_no: number;
  pot: number; host_token: string; invite_token: string | null;
  test_mode: boolean; outcome: string | null;
  // Discord binding — null until a game is created from a guild.
  host_discord_id: string | null;
  guild_id: string | null;
  channel_id: string | null;
  /** Loose host settings. `discussion_ends_at` drives the display-only timer. */
  config: { discussion_ends_at?: string | null } | null;
};

export type Player = {
  id: string; game_id: string; display_name: string; token: string;
  role: Role | null; status: Status; seat_no: number;
  discord_user_id: string | null;
};

/** What a viewer is allowed to see about another player. */
export type PublicPlayer = {
  id: string; display_name: string; status: Status; seat_no: number;
  role?: Role | null;        // host always; players only after a reveal
  is_traitor_ally?: boolean; // only ever true inside a traitor's own view
  has_voted?: boolean;       // host only, during ROUND_TABLE
  token?: string;            // host only, for handing out player links
};

export type GameEvent = {
  id: string; type: string; visibility: string; round_no: number | null;
  payload: Record<string, unknown>;
  /** A Date straight from the driver; a string once /api/state has JSON'd it. */
  created_at: string | Date;
};

export type User = {
  discord_user_id: string; username: string; avatar: string | null; created_at: string;
};

export type Viewer =
  | { kind: "host"; game_id: string }
  | { kind: "player"; game_id: string; player: Player };
