"use client";

import { useState } from "react";
import { describeEvent } from "@/lib/describe";
import type { GameEvent } from "@/lib/types";

type Audience = "all" | "public" | "traitors" | "host" | "player";

const FILTERS: [Audience, string][] = [
  ["all", "All"],
  ["public", "Public"],
  ["traitors", "Traitors"],
  ["host", "Host"],
  ["player", "One player"],
];

/** PLAYER:<uuid> collapses to "player" — the id is the audience, not a label. */
function audienceOf(visibility: string): Exclude<Audience, "all"> {
  if (visibility.startsWith("PLAYER")) return "player";
  if (visibility === "TRAITORS") return "traitors";
  if (visibility === "HOST") return "host";
  return "public";
}

const LABEL: Record<Exclude<Audience, "all">, string> = {
  public: "Public",
  traitors: "Traitors",
  host: "Host",
  player: "One player",
};

/**
 * The event log is the product; this is a view over it. The audience tag is
 * the whole story — at a glance the host can see which lines the group can
 * and cannot see, which is the only way to run the game without slipping.
 */
export function HostLog({ events }: { events: GameEvent[] }) {
  const [filter, setFilter] = useState<Audience>("all");
  const shown = events.filter((e) => filter === "all" || audienceOf(e.visibility) === filter);

  return (
    <section className="card card-flush">
      <div className="card-h">
        <h2>Event log</h2>
        <div className="logfilter">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ul className="log">
        {shown.length === 0 ? (
          <li className="le">
            <span />
            <span className="lx muted">No events for this audience yet.</span>
          </li>
        ) : (
          shown.map((e) => {
            const aud = audienceOf(e.visibility);
            return (
              <li className="le" key={e.id}>
                <span className={`atag ${aud}`}>{LABEL[aud]}</span>
                <span className="lx">
                  {describeEvent(e)}
                  <div className="lm">
                    {e.round_no ? `Round ${e.round_no} · ` : ""}
                    {new Date(e.created_at).toLocaleString([], {
                      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                    })}
                  </div>
                </span>
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
