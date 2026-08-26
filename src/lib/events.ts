import { and, desc, eq, or, sql } from "drizzle-orm";
import { db } from "./db";
import type { DbOrTx } from "./db";
import { events } from "./schema";
import type { GameEvent, Viewer } from "./types";

export type Visibility = "PUBLIC" | "TRAITORS" | "HOST" | `PLAYER:${string}`;

/** The columns a timeline needs. `id` is a bigint in Postgres; callers want a string. */
const timelineColumns = {
  id: events.id,
  type: events.type,
  visibility: events.visibility,
  round_no: events.round_no,
  payload: events.payload,
  created_at: events.created_at,
};

type TimelineRow = {
  id: number;
  type: string;
  visibility: string;
  round_no: number | null;
  payload: Record<string, unknown>;
  created_at: Date;
};

const toEvent = (r: TimelineRow): GameEvent => ({ ...r, id: String(r.id) } as GameEvent);

/**
 * Every state change appends here. `visibility` is the single column that
 * drives the timeline on both dashboards — write the filter once, in
 * eventsFor(), and never filter in a component.
 */
export async function appendEvent(
  tx: DbOrTx,
  args: {
    gameId: string;
    roundNo?: number | null;
    type: string;
    visibility?: Visibility;
    actorId?: string | null;
    payload?: Record<string, unknown>;
  },
) {
  await tx.insert(events).values({
    game_id: args.gameId,
    round_no: args.roundNo ?? null,
    type: args.type,
    visibility: args.visibility ?? "PUBLIC",
    actor_id: args.actorId ?? null,
    payload: args.payload ?? {},
  });
}

/**
 * The whole point of the visibility column. A blocked murder writes three
 * rows — MURDER_ATTEMPTED (TRAITORS), MURDER_BLOCKED (HOST), NO_DEATH (PUBLIC)
 * — so the traitors know they tried, the shield holder never learns they were
 * targeted, and the group only sees that nobody died.
 */
export async function eventsFor(viewer: Viewer, limit = 200): Promise<GameEvent[]> {
  if (viewer.kind === "host") {
    const rows = await db
      .select(timelineColumns)
      .from(events)
      .where(eq(events.game_id, viewer.game_id))
      .orderBy(desc(events.id))
      .limit(limit);
    return rows.map(toEvent);
  }

  const p = viewer.player;
  const isTraitor = p.role === "TRAITOR" && p.status === "ALIVE";

  const rows = await db
    .select(timelineColumns)
    .from(events)
    .where(
      and(
        eq(events.game_id, viewer.game_id),
        or(
          eq(events.visibility, "PUBLIC"),
          // A dead traitor stops receiving the traitors' channel.
          isTraitor ? eq(events.visibility, "TRAITORS") : sql`false`,
          eq(events.visibility, `PLAYER:${p.id}`),
        ),
      ),
    )
    .orderBy(desc(events.id))
    .limit(limit);
  return rows.map(toEvent);
}

/** Undelivered rows for a game, oldest first — the Discord notifier's queue. */
export async function undeliveredEvents(gameId: string): Promise<GameEvent[]> {
  const rows = await db
    .select(timelineColumns)
    .from(events)
    .where(and(eq(events.game_id, gameId), sql`${events.delivered_at} is null`))
    .orderBy(events.id);
  return rows.map(toEvent);
}

export async function markDelivered(eventId: string) {
  await db
    .update(events)
    .set({ delivered_at: new Date() })
    .where(eq(events.id, Number(eventId)));
}
