"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TableSeat, TableState } from "@/lib/queries";
import type { Phase } from "@/lib/types";
import { useLiveState } from "@/app/components/useLiveState";
import { Scene, type LabelMap } from "./Scene";
import { MISSION_GALLERY_MS, PHASE_ROOM } from "./stage";
import type { RoomName } from "./stage";

/**
 * Room-facing copy. The console tells the host what to *do*; this tells the
 * room what is *happening*, in the fewest words that read from ten feet away.
 */
const COPY: Record<Phase, { title: string; line: string }> = {
  LOBBY:       { title: "Take a seat",     line: "Waiting for the table to fill." },
  MISSION:     { title: "The mission",     line: "Everything you earn goes into the pot." },
  DISCUSSION:  { title: "Discussion",      line: "Talk. Compare stories. Decide." },
  ROUND_TABLE: { title: "The round table", line: "One vote each. Nobody sees the tally — not even the host." },
  REVEAL:      { title: "The reveal",      line: "The votes are counted." },
  NIGHT:       { title: "Nightfall",       line: "The traitors are awake." },
  ENDGAME:     { title: "The final four",  line: "Share the pot, or take it." },
  FINISHED:    { title: "The end",         line: "Every secret is open." },
};

/**
 * A mission is the one phase that shows two rooms, so its words follow the
 * room rather than the phase. Everywhere else the two agree.
 */
const GALLERY_COPY = {
  title: "The gallery",
  line: "Who came down to breakfast, and who did not.",
};

const money = (n: number) => `£${n.toLocaleString("en-GB")}`;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(q.matches);
    sync();
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);
  return reduced;
}

/** WebGL can be missing or blocked. The screen still has a job when it is. */
function useWebGL() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const c = document.createElement("canvas");
      setOk(Boolean(c.getContext("webgl2") ?? c.getContext("webgl")));
    } catch {
      setOk(false);
    }
  }, []);
  return ok;
}

/**
 * The room's screen is the one that most needs to be current: a reveal that
 * lands five seconds after the host reads it out is a reveal that lands wrong.
 */
function useTableState(token: string, initial: TableState) {
  const [state] = useLiveState<TableState>(
    `/api/stream?t=${token}&as=table`,
    `/api/table?t=${token}`,
    initial,
  );
  return state;
}

/**
 * Which room the screen is standing in.
 *
 * Usually just the phase's own room. The exception is a mission, which is two
 * beats: the room first learns who did not come down to breakfast, then goes
 * and earns. So a phase change *into* MISSION lands in the gallery and walks
 * to the vault once that has had time to land. Opening the screen onto a
 * mission already in progress skips straight to the vault — there is no news
 * to break to a room that has already heard it.
 */
function useRoom(phase: Phase): RoomName {
  const [arrived, setArrived] = useState(false);
  const previous = useRef<Phase | null>(null);

  useEffect(() => {
    const entered = previous.current !== null && previous.current !== phase;
    previous.current = phase;
    if (phase !== "MISSION" || !entered) {
      setArrived(false);
      return;
    }
    setArrived(true);
    const id = setTimeout(() => setArrived(false), MISSION_GALLERY_MS);
    return () => clearTimeout(id);
  }, [phase]);

  return phase === "MISSION" && arrived ? "gallery" : PHASE_ROOM[phase];
}

/** The discussion countdown, ticking. Display only — it enforces nothing. */
function Countdown({ endsAt }: { endsAt: string }) {
  const [left, setLeft] = useState(() => Date.parse(endsAt) - Date.now());
  useEffect(() => {
    const id = setInterval(() => setLeft(Date.parse(endsAt) - Date.now()), 500);
    return () => clearInterval(id);
  }, [endsAt]);
  const done = left <= 0;
  const s = Math.max(0, Math.floor(left / 1000));
  return (
    <div className={done ? "stage-clock is-done" : "stage-clock"}>
      {done ? "Time" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}
    </div>
  );
}

/**
 * The live screen: polls, then renders. The rendering half is separate so the
 * preview route can drive the same surface from made-up state without a game,
 * a database or a Discord session behind it.
 */
export function TableStage({ token, initial }: { token: string; initial: TableState }) {
  const state = useTableState(token, initial);
  return <Stage state={state} exitHref={`/host/${token}`} exitLabel="← Console" />;
}

/**
 * Everything the room sees, and nothing about where the state came from.
 */
export function Stage({
  state, exitHref, exitLabel, children,
}: {
  state: TableState;
  exitHref?: string;
  exitLabel?: string;
  children?: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const webgl = useWebGL();
  const labels = useRef<LabelMap>({});
  const galleryLabels = useRef<LabelMap>({});
  const { game, seats, tally } = state;
  const room = useRoom(game.phase);
  const copy = room === "gallery" && game.phase === "MISSION" ? GALLERY_COPY : COPY[game.phase];

  const alive = useMemo(() => seats.filter((s) => s.status === "ALIVE"), [seats]);
  const voted = alive.filter((s) => s.has_voted).length;
  const topVotes = tally?.[0]?.votes ?? 0;

  return (
    <div className="stage" data-phase={game.phase}>
      {webgl && (
        <Scene
          seats={seats}
          phase={game.phase}
          room={room}
          pot={game.pot}
          labels={labels}
          galleryLabels={galleryLabels}
          reduced={reduced}
        />
      )}

      {/* Seat names ride on top of the canvas as real text — crisp on a
          projector, in the app's own typeface, and legible to a screen reader
          even though the geometry behind them is not. Each room keeps its own
          set: both are mounted so the camera can travel between them, and the
          one the camera is not in fades out rather than fighting for the same
          nodes. */}
      <div
        className={room === "table" ? "stage-labels" : "stage-labels is-away"}
        aria-label="Players at the table"
        aria-hidden={room !== "table"}
      >
        {seats.map((seat) => (
          <SeatLabel
            key={seat.id}
            seat={seat}
            phase={game.phase}
            flat={!webgl}
            ref={(node) => { labels.current[seat.id] = node; }}
          />
        ))}
      </div>

      {webgl && (
        <div
          className={room === "gallery" ? "stage-labels" : "stage-labels is-away"}
          aria-label="The portrait gallery"
          aria-hidden={room !== "gallery"}
        >
          {seats.map((seat) => (
            <SeatLabel
              key={seat.id}
              seat={seat}
              phase={game.phase}
              flat={false}
              ref={(node) => { galleryLabels.current[seat.id] = node; }}
            />
          ))}
        </div>
      )}

      <div className="stage-chrome">
        <header className="stage-top">
          <span className="stage-name">{game.name}</span>
          <span className="stage-round">
            {game.phase === "LOBBY" ? "Not yet begun" : `Round ${game.round_no}`}
          </span>
        </header>

        <div className="stage-mid">
          <h1 className="stage-title">{copy.title}</h1>
          <p className="stage-line">{copy.line}</p>

          {/* The vault is where the room is told what it is doing, so the brief
              belongs on the wall with the money it is worth. */}
          {room === "vault" && state.mission && (
            <div className="stage-brief">
              <p className="stage-brief-title">{state.mission.title}</p>
              <p className="stage-brief-body">{state.mission.brief}</p>
            </div>
          )}

          {game.phase === "DISCUSSION" && game.discussion_ends_at && (
            <Countdown endsAt={game.discussion_ends_at} />
          )}

          {game.phase === "ROUND_TABLE" && (
            <p className="stage-count">
              <b>{voted}</b> of <b>{alive.length}</b> votes cast
            </p>
          )}

          {tally && tally.length > 0 && (
            <ul className="stage-tally">
              {tally.map((row) => (
                <li key={row.target_id}>
                  <span className="t-name">{row.name}</span>
                  <span
                    className="t-bar"
                    style={{ ["--w" as string]: `${(row.votes / Math.max(topVotes, 1)) * 100}%` }}
                  />
                  <span className="t-n">{row.votes}</span>
                </li>
              ))}
            </ul>
          )}

          {game.outcome && game.phase === "FINISHED" && (
            <p className="stage-outcome">{game.outcome}</p>
          )}
        </div>

        <footer className="stage-bottom">
          <span className="stage-pot-label">The pot</span>
          <span className="stage-pot">{money(game.pot)}</span>
        </footer>
      </div>

      {exitHref && (
        <a className="stage-exit" href={exitHref}>{exitLabel ?? "← Back"}</a>
      )}

      {children}
    </div>
  );
}

/**
 * A name plate. Positioned by the scene each frame when there is a canvas
 * behind it; laid out as a plain ring of cards when there is not.
 */
const SeatLabel = function SeatLabel({
  seat, phase, flat, ref,
}: {
  seat: TableSeat;
  phase: Phase;
  flat: boolean;
  ref: (node: HTMLDivElement | null) => void;
}) {
  const dead = seat.status !== "ALIVE";
  const cls = [
    "seat-label",
    dead ? "is-out" : "",
    phase === "ROUND_TABLE" ? (seat.has_voted ? "is-voted" : "is-waiting") : "",
    flat ? "is-flat" : "",
  ].filter(Boolean).join(" ");

  return (
    <div ref={ref} className={cls}>
      <span className="seat-name">{seat.display_name}</span>
      {dead && (
        <span className="seat-fate">
          {seat.status === "MURDERED" ? "Murdered"
            : seat.status === "BANISHED" ? "Banished"
            : "Withdrew"}
        </span>
      )}
      {!dead && phase === "ROUND_TABLE" && (
        <span className="seat-fate">{seat.has_voted ? "Voted" : "Deciding"}</span>
      )}
    </div>
  );
};
