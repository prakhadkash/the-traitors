"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Stage } from "@/app/host/[token]/table/TableStage";
import { PHASE_ROOM } from "@/app/host/[token]/table/stage";
import type { TableSeat, TableState } from "@/lib/queries";
import type { Phase, Status } from "@/lib/types";

/** The order the real game runs in, which is the order the preview walks. */
const WALK: Phase[] = [
  "LOBBY", "MISSION", "DISCUSSION", "ROUND_TABLE", "REVEAL", "NIGHT", "ENDGAME", "FINISHED",
];

const CAST = [
  "Priya", "Marcus", "Ana", "Kash", "Wren", "Otto",
  "Delia", "Sam", "Nadia", "Bo", "Ines", "Ravi",
];

const MIN_SEATS = 5;
const MAX_SEATS = CAST.length;
const TALLY_PHASES: Phase[] = ["REVEAL", "ENDGAME", "FINISHED"];

/** Seats are built from a fixed list so the server and the client agree. */
function buildSeats(count: number): TableSeat[] {
  return CAST.slice(0, count).map((name, i) => ({
    id: `p${i}`,
    display_name: name,
    seat_no: i + 1,
    status: "ALIVE" as Status,
    has_voted: false,
  }));
}

/**
 * A plausible tally. Invented, but derived from the seats so the names on the
 * bars are names that are actually at the table.
 */
function fakeTally(seats: TableSeat[]) {
  const alive = seats.filter((s) => s.status === "ALIVE");
  if (alive.length < 2) return null;
  const picks = alive.slice(0, Math.min(3, alive.length));
  const votes = [Math.max(2, Math.ceil(alive.length / 2)), 2, 1];
  return picks.map((s, i) => ({
    target_id: s.id,
    name: s.display_name,
    votes: votes[i] ?? 1,
  }));
}

export function PreviewStage() {
  const [count, setCount] = useState(9);
  const [seats, setSeats] = useState<TableSeat[]>(() => buildSeats(9));
  const [phase, setPhase] = useState<Phase>("ROUND_TABLE");
  const [playing, setPlaying] = useState(false);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [pot, setPot] = useState(4820);
  const [briefed, setBriefed] = useState(true);

  const alive = useMemo(() => seats.filter((s) => s.status === "ALIVE"), [seats]);

  // The clock is set on the client only: a timestamp baked on the server would
  // disagree with the one the browser renders and trip hydration.
  useEffect(() => {
    if (phase !== "DISCUSSION") return;
    setEndsAt(new Date(Date.now() + 8 * 60_000).toISOString());
  }, [phase]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setPhase((p) => WALK[(WALK.indexOf(p) + 1) % WALK.length]);
    }, 7000);
    return () => clearInterval(id);
  }, [playing]);

  const resize = useCallback((next: number) => {
    const n = Math.min(MAX_SEATS, Math.max(MIN_SEATS, next));
    setCount(n);
    setSeats(buildSeats(n));
  }, []);

  const castOne = useCallback(() => {
    setSeats((prev) => {
      const next = prev.find((s) => s.status === "ALIVE" && !s.has_voted);
      if (!next) return prev;
      return prev.map((s) => (s.id === next.id ? { ...s, has_voted: true } : s));
    });
  }, []);

  /** Take out the last living seat, so the wall fills up from the far end. */
  const strike = useCallback((how: Status) => {
    setSeats((prev) => {
      const living = prev.filter((s) => s.status === "ALIVE");
      if (living.length <= 1) return prev;
      const victim = living[living.length - 1];
      return prev.map((s) => (s.id === victim.id ? { ...s, status: how } : s));
    });
  }, []);

  const state: TableState = {
    game: {
      id: "preview",
      name: "Sprint 42",
      phase,
      round_no: 3,
      pot,
      outcome: phase === "FINISHED" ? "The faithful hold the pot." : null,
      discussion_ends_at: phase === "DISCUSSION" ? endsAt : null,
    },
    seats,
    tally: TALLY_PHASES.includes(phase) ? fakeTally(seats) : null,
    mission: briefed
      ? { title: "The long lunch", brief: "Fill the table by one o'clock. Every empty chair costs the pot £250." }
      : null,
  };

  const votesIn = alive.filter((s) => s.has_voted).length;

  return (
    <Stage state={state}>
      {/* The only controls on any stage surface, kept in the corner the
          centred chrome never uses so they cannot sit on the pot or on a
          near seat's name plate. */}
      <div className="preview-rig">
        <div className="preview-row">
          <a className="preview-chip" href="/">← home</a>

          <span className="preview-label">Phase</span>
          <select
            className="preview-select"
            value={phase}
            onChange={(e) => { setPlaying(false); setPhase(e.target.value as Phase); }}
          >
            {WALK.map((p) => (
              <option key={p} value={p}>
                {p.replace("_", " ").toLowerCase()} · {PHASE_ROOM[p]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={playing ? "preview-chip is-on" : "preview-chip"}
            onClick={() => setPlaying((v) => !v)}
          >
            {playing ? "◼ stop" : "▶ walk it"}
          </button>

          <span className="preview-label">Seats</span>
          <button type="button" className="preview-chip" onClick={() => resize(count - 1)}>−</button>
          <span className="preview-read">{count}</span>
          <button type="button" className="preview-chip" onClick={() => resize(count + 1)}>+</button>

          <span className="preview-label">Votes</span>
          <button type="button" className="preview-chip" onClick={castOne}>cast one</button>
          <span className="preview-read">{votesIn}/{alive.length}</span>

          <span className="preview-label">Fates</span>
          <button type="button" className="preview-chip" onClick={() => strike("BANISHED")}>banish</button>
          <button type="button" className="preview-chip" onClick={() => strike("MURDERED")}>murder</button>

          <span className="preview-label">Brief</span>
          <button
            type="button"
            className={briefed ? "preview-chip is-on" : "preview-chip"}
            onClick={() => setBriefed((v) => !v)}
          >
            {briefed ? "briefed" : "none"}
          </button>

          <span className="preview-label">Pot</span>
          <button type="button" className="preview-chip" onClick={() => setPot((p) => p + 500)}>+500</button>

          <button type="button" className="preview-chip" onClick={() => { resize(count); setPot(4820); }}>
            reset
          </button>
        </div>

        <p className="preview-note">
          Every player here is invented. Nothing on this page reads or writes a game.
        </p>
      </div>
    </Stage>
  );
}
