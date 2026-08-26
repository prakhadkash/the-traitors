"use client";

import { useEffect, useState, useTransition } from "react";
import {
  uiAddPlayer, uiAdvance, uiAssignRoles, uiOverride, uiRecordMission,
  uiRemovePlayer, uiSetDiscussionTimer,
} from "@/lib/ui-actions";
import type { Result } from "@/lib/ui-actions";
import { HostLog } from "@/app/components/HostLog";
import { usePolledState } from "@/app/components/usePolledState";
import { CopyIcon, LockIcon, Motif, Seal, ShieldIcon, initials } from "@/app/components/ui";
import { LEGAL_TRANSITIONS } from "@/lib/phases";
import type { GameState } from "@/lib/queries";
import type { Phase, PublicPlayer } from "@/lib/types";

/** The five phases of the loop, in order, for the "PHASE n / 5" counter. */
const LOOP: Phase[] = ["MISSION", "DISCUSSION", "ROUND_TABLE", "REVEAL", "NIGHT"];

const STAGE: Record<Phase, { name: string; what: string; aud: string }> = {
  LOBBY: {
    name: "Before the game",
    what: "Hand out the invite link and seat everyone. Five minimum. Deal when the table is full — after that nobody else can join.",
    aud: "Nothing dealt yet",
  },
  MISSION: {
    name: "Mission",
    what: "The group runs a real-world task. Record what it added to the pot, then award the shield to one player — only they will know they hold it.",
    aud: "Shield stays secret",
  },
  DISCUSSION: {
    name: "Discussion",
    what: "Deliberate dead air. People argue at their desks. The app does nothing here — advance when the room is ready.",
    aud: "App is silent",
  },
  ROUND_TABLE: {
    name: "Round table",
    what: "Every alive player casts one banishment vote. Votes lock on submit. You see only who has voted — never the tally, never the choice.",
    aud: "Tally hidden from all",
  },
  REVEAL: {
    name: "Reveal",
    what: "The tally is open. Read it out, then let the banished player's true role land in front of everyone.",
    aud: "Public reckoning",
  },
  NIGHT: {
    name: "Night",
    what: "The traitors choose someone to murder. If the target holds the shield, it silently fails — and no one is told why.",
    aud: "Traitors only",
  },
  ENDGAME: {
    name: "Endgame",
    what: "Four remain. Run the greed vote: end it here and split the pot, or send them back to the round table to banish once more.",
    aud: "The greed vote",
  },
  FINISHED: {
    name: "Finished",
    what: "That's the game. The log below is the whole truth of it — every secret, in the order it was kept.",
    aud: "All secrets open",
  },
};

export function HostConsole({ token, initial, origin }: {
  token: string; initial: GameState; origin: string;
}) {
  const [state] = usePolledState(token, "host", initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [tied, setTied] = useState<{ id: string; name: string }[]>([]);
  const [menu, setMenu] = useState<string | null>(null);

  const { game, roster, host, tally, timeline } = state;
  const phase = game.phase as Phase;
  const alive = roster.filter((p) => p.status === "ALIVE");
  const next = LEGAL_TRANSITIONS[phase] ?? [];
  const stage = STAGE[phase];
  const loopIx = LOOP.indexOf(phase);

  const run = (fn: () => Promise<Result<unknown>>) => {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.message);
    });
  };

  /**
   * Opening the tally either advances, or comes back with the tied names for
   * the host to break by hand. Those names are the only vote information the
   * host is ever shown before the reveal.
   */
  const openTally = (tieBreak?: string) => {
    setError(null);
    start(async () => {
      const r = await uiAdvance(token, "REVEAL", tieBreak);
      if (!r.ok) { setError(r.message); return; }
      setTied(r.value.tied);
    });
  };

  return (
    <>
      <Motif variant="host" />

      <header className="topbar">
        <div className="topbar-in">
          <div className="brand">
            <Seal />
            <div>
              <b className="brand-name" style={{ fontSize: 14 }}>The Traitors</b>
              <span className="brand-sub">{game.name} · Host</span>
            </div>
          </div>
          <div className="top-spacer" />
          {game.round_no > 0 && (
            <span className="roundtag">Round <b>{game.round_no}</b></span>
          )}
          <span className="phasechip"><span className="dot" />{stage.name}</span>
          <CopyButton
            label="Copy host link"
            value={`${origin}/host/${token}`}
          />
          {next.length > 0 && (
            <button
              className="btn btn-primary"
              disabled={pending || phase === "LOBBY"}
              onClick={() => run(() => uiAdvance(token, next[0]))}
            >
              Advance phase →
            </button>
          )}
        </div>
      </header>

      {/* Click-away for the override menus. A backdrop rather than a document
          listener: under the App Router React delegates from `document` too,
          so listener order there is not ours to rely on. */}
      {menu && <div className="menu-backdrop" onClick={() => setMenu(null)} />}

      <main className="host-wrap">
        {/* ---------------------------- roster ---------------------------- */}
        <section className="card card-flush">
          <div className="card-h">
            <h2>The round table</h2>
            <span className="sub">True roles · host only</span>
          </div>

          {host?.counts && (
            <div className="census">
              <span className="c faith"><b>{host.counts.faithful}</b> Faithful</span>
              <span className="c trait"><b>{host.counts.traitors}</b> Traitors</span>
              <span className="c out"><b>{roster.length - host.counts.alive}</b> Out</span>
            </div>
          )}

          {roster.length === 0 ? (
            <div className="card-b">
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                Nobody has taken a seat yet. Share the invite link in the panel opposite.
              </p>
            </div>
          ) : (
            <ul className="roster">
              {roster.map((p) => (
                <RosterRow
                  key={p.id}
                  p={p}
                  phase={phase}
                  shieldedId={host?.shield?.player_id ?? null}
                  open={menu === p.id}
                  onToggle={() => setMenu(menu === p.id ? null : p.id)}
                  onAct={(kind) => {
                    setMenu(null);
                    if (kind === "remove") return run(() => uiRemovePlayer(token, p.id));
                    run(() => uiOverride(token, { kind, playerId: p.id }));
                  }}
                />
              ))}
            </ul>
          )}
        </section>

        {/* --------------------------- right rail -------------------------- */}
        <div className="stack" style={{ gap: 22 }}>
          {game.outcome && (
            <div className={`win ${game.outcome.includes("traitors can no longer") ? "TRAITORS" : "FAITHFUL"}`}>
              <h2>
                {game.outcome.includes("traitors can no longer")
                  ? "The Traitors win"
                  : "The Faithful win"}
              </h2>
              <p>Because {game.outcome}. The pot stands at {game.pot}.</p>
            </div>
          )}

          <section className="card card-flush">
            <div className="card-h">
              <div>
                <p className="stage-idx">
                  {loopIx >= 0 ? `PHASE ${loopIx + 1} / 5` : stage.name.toUpperCase()}
                </p>
                <h2 className="stage-name">{stage.name}</h2>
              </div>
              <span className="sub">{stage.aud}</span>
            </div>
            <div className="card-b">
              <p className="stage-what">{stage.what}</p>
              <div className="stage-body">
                <Stage
                  token={token}
                  state={state}
                  pending={pending}
                  tied={tied}
                  origin={origin}
                  run={run}
                  openTally={openTally}
                />
                {error && <p className="error">{error}</p>}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="potline">
              <div>
                <div className="lbl">The pot</div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                  Real prize · keep it real or missions become homework
                </div>
              </div>
              <div className="amt">{game.pot}</div>
            </div>
          </section>

          <HostLog events={timeline} />
        </div>
      </main>
    </>
  );
}

/* ------------------------------ roster row ----------------------------- */

type Override = "withdraw" | "revive" | "recruit" | "shield" | "unshield" | "remove";

function RosterRow({ p, phase, shieldedId, open, onToggle, onAct }: {
  p: PublicPlayer;
  phase: Phase;
  shieldedId: string | null;
  open: boolean;
  onToggle: () => void;
  onAct: (kind: Override) => void;
}) {
  const dead = p.status !== "ALIVE";
  const shielded = shieldedId === p.id;
  const voting = phase === "ROUND_TABLE";
  const dealt = Boolean(p.role);

  return (
    <li className={`p${p.role === "TRAITOR" ? " trait" : ""}${dead ? " dead" : ""}`}>
      <span className="av">{initials(p.display_name)}</span>

      <span className="pname">
        <b>{p.display_name}</b>
        <span className="meta">
          {shielded && !dead ? (
            <span className="shield"><ShieldIcon /> Shield</span>
          ) : dead ? (
            p.status.charAt(0) + p.status.slice(1).toLowerCase()
          ) : p.role === "TRAITOR" ? (
            "Knows the other traitors"
          ) : p.role === "FAITHFUL" ? (
            "Believes everyone"
          ) : (
            `Seat ${String(p.seat_no).padStart(2, "0")}`
          )}
        </span>
      </span>

      <span className="badges">
        {dead ? (
          <span className={`statustag ${p.status}`}>{p.status.toLowerCase()}</span>
        ) : voting ? (
          <span className={`vstate ${p.has_voted ? "locked" : "waiting"}`}>
            {p.has_voted ? "Vote locked" : "Waiting"}
          </span>
        ) : dealt ? (
          <span className={`role ${p.role}`}>{p.role?.toLowerCase()}</span>
        ) : (
          <span className="vstate waiting">Seated</span>
        )}
      </span>

      <button
        className="kebab"
        aria-label={`Override ${p.display_name}`}
        onClick={onToggle}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <circle cx="12" cy="5" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="12" cy="19" r="1.6" />
        </svg>
      </button>

      {open && (
        <div className="menu open">
          <div className="mlabel">Override · {p.display_name}</div>
          {phase === "LOBBY" ? (
            <button className="danger" onClick={() => onAct("remove")}>Remove this seat</button>
          ) : !dead ? (
            <>
              <button className="danger" onClick={() => onAct("withdraw")}>Withdraw from game</button>
              {p.role === "FAITHFUL" && (
                <button onClick={() => onAct("recruit")}>Recruit into traitors</button>
              )}
              {shielded ? (
                <button onClick={() => onAct("unshield")}>Remove the shield</button>
              ) : (
                <button onClick={() => onAct("shield")}>Grant the shield</button>
              )}
            </>
          ) : (
            <button onClick={() => onAct("revive")}>Revive into game</button>
          )}
        </div>
      )}
    </li>
  );
}

/* -------------------------------- stages ------------------------------- */

function Stage({ token, state, pending, tied, origin, run, openTally }: {
  token: string;
  state: GameState;
  pending: boolean;
  tied: { id: string; name: string }[];
  origin: string;
  run: (fn: () => Promise<Result<unknown>>) => void;
  openTally: (tieBreak?: string) => void;
}) {
  const { game, roster, host, tally } = state;
  const phase = game.phase as Phase;
  const alive = roster.filter((p) => p.status === "ALIVE");

  if (phase === "LOBBY") {
    return <LobbyStage token={token} state={state} pending={pending} origin={origin} run={run} />;
  }

  if (phase === "MISSION") {
    return <MissionStage token={token} alive={alive} pending={pending} run={run} />;
  }

  if (phase === "DISCUSSION") {
    return (
      <DiscussionStage
        token={token}
        endsAt={game.discussion_ends_at}
        pending={pending}
        run={run}
      />
    );
  }

  if (phase === "ROUND_TABLE") {
    const waiting = alive.filter((p) => !p.has_voted);
    const voted = alive.length - waiting.length;
    const pct = alive.length ? Math.round((voted / alive.length) * 100) : 0;
    return (
      <div>
        <div className="vp-head">
          <span className="vp-count"><b>{voted}</b> / {alive.length} locked</span>
        </div>
        <div className="vbar"><i style={{ width: `${pct}%` }} /></div>
        <div className="pending">
          {waiting.length ? (
            waiting.map((p) => <span className="pill" key={p.id}>{p.display_name}</span>)
          ) : (
            <span className="pill" style={{ borderStyle: "solid", color: "var(--gold)" }}>
              All votes locked
            </span>
          )}
        </div>
        <div className="secret-note" style={{ marginTop: 14 }}>
          <LockIcon />
          <span>
            You see only <b>who</b> has voted — never the tally, and never who they
            picked. Not even on a screen share.
          </span>
        </div>

        {tied.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div className="verdict">
              <div className="k">Tied at the top</div>
              <div className="who" style={{ fontSize: 22, color: "var(--gold)" }}>
                You must break it
              </div>
              <div className="role-was">Choose which of the tied players is banished.</div>
            </div>
            <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              {tied.map((t) => (
                <button
                  key={t.id}
                  className="btn btn-sm"
                  disabled={pending}
                  onClick={() => openTally(t.id)}
                >
                  Banish {t.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          className="btn btn-primary"
          style={{ marginTop: 16, alignSelf: "flex-start" }}
          disabled={pending}
          onClick={() => openTally()}
        >
          Open the tally →
        </button>
      </div>
    );
  }

  if (phase === "REVEAL" || phase === "ENDGAME" || phase === "FINISHED") {
    // The banishment already happened on the way in; this is the reading of it.
    const banished = state.timeline.find(
      (e) => e.type === "BANISHED" && e.round_no === game.round_no,
    );
    const role = String(banished?.payload.role ?? "");
    return (
      <div>
        {banished && (
          <div className="verdict" style={{ marginBottom: 16 }}>
            <div className="k">Banished by vote</div>
            <div className="who">{String(banished.payload.name)}</div>
            <div className="role-was">
              Their true role was <b className={role}>{role}</b>
            </div>
          </div>
        )}
        {tally && tally.length > 0 && <Tally rows={tally} />}
        {phase === "ENDGAME" && (
          <div className="note" style={{ marginTop: 16 }}>
            Four remain. Put it to them: <b>end the game and split the pot</b>, or go back
            to the round table and banish once more. Advance to whichever they choose.
          </div>
        )}
        {phase === "REVEAL" && (
          <div className="note" style={{ marginTop: 16 }}>
            Read the tally out loud before you advance. The banishment and the true role
            are already public in the log — the drama is in the reading, not the app.
          </div>
        )}
      </div>
    );
  }

  if (phase === "NIGHT") {
    const blocked =
      host?.murder && host?.shield && host.murder.target_id === host.shield.player_id;
    return (
      <div>
        {host?.murder ? (
          blocked ? (
            <div className="verdict silent">
              <div className="k">Three truths, one night</div>
              <div className="who">Nobody will die</div>
              <div className="role-was" style={{ color: "var(--muted)", maxWidth: "44ch", margin: "6px auto 0" }}>
                {host.murder.name} holds the shield — the attempt will fail silently. The
                traitors will think it worked. {host.murder.name} will never know they were
                targeted.
              </div>
            </div>
          ) : (
            <div className="verdict">
              <div className="k">The traitors have chosen</div>
              <div className="who" style={{ color: "var(--accent)" }}>{host.murder.name}</div>
              <div className="role-was">
                Advancing resolves it against the shield and opens the next round.
              </div>
            </div>
          )
        ) : (
          <div className="note">
            No target submitted yet. The traitors pick from their own consoles — any of
            them can change it until you advance.
          </div>
        )}

        {host?.shield && !blocked && (
          <div className="secret-note" style={{ marginTop: 14 }}>
            <ShieldIcon />
            <span>
              <b>{host.shield.name}</b> holds the shield this round. Nobody else knows.
            </span>
          </div>
        )}
      </div>
    );
  }

  return null;
}

/* -------------------------------- lobby -------------------------------- */

function LobbyStage({ token, state, pending, origin, run }: {
  token: string;
  state: GameState;
  pending: boolean;
  origin: string;
  run: (fn: () => Promise<Result<unknown>>) => void;
}) {
  const [name, setName] = useState("");
  const { game, roster } = state;
  const inviteUrl = game.invite_token ? `${origin}/join/${game.invite_token}` : null;

  const n = roster.length;
  const traitors = n < 5 ? 0 : n >= 13 ? 3 : n >= 8 ? 2 : 1;
  const faithful = n - traitors;
  const ready = n >= 5;

  return (
    <div className="stack" style={{ gap: 16 }}>
      {inviteUrl && (
        <div className="field">
          <label>The invite link</label>
          <div className="linkbox">
            <span className="lk">{inviteUrl}</span>
            <CopyRaw value={inviteUrl} />
          </div>
          <span className="deal-note">
            Send this once. Each person signs in with Discord and takes a seat. It stops
            working the moment you deal.
          </span>
        </div>
      )}

      <div className="field-row">
        <div className="field">
          <label htmlFor="seat">Or add a seat by hand</label>
          <input
            id="seat"
            value={name}
            placeholder="Player name"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button
          className="btn"
          disabled={pending || !name.trim()}
          onClick={() => run(async () => { const r = await uiAddPlayer(token, name); if (r.ok) setName(""); return r; })}
        >
          Add seat
        </button>
      </div>

      <div className="deal">
        <div className="deal-head">
          <span>The deal · at random</span>
          <span>
            {ready
              ? `${traitors} ${traitors === 1 ? "traitor" : "traitors"} / ${faithful} faithful`
              : "need 5+"}
          </span>
        </div>
        <div className="deal-bar" aria-hidden="true">
          <div className="f" style={{ flex: ready ? faithful : 1 }} />
          <div className="t" style={{ flex: traitors }} />
        </div>
        <div className="deal-legend">
          <span className="k f">Faithful <b>{ready ? faithful : 0}</b></span>
          <span className="k t">Traitors <b>{traitors}</b></span>
        </div>
        <p className="deal-note">
          Traitors win the moment they equal the faithful — sooner than most expect.
        </p>
      </div>

      <button
        className="btn btn-primary btn-block"
        disabled={pending || !ready}
        onClick={() => run(() => uiAssignRoles(token))}
      >
        {ready ? `Deal the roles to ${n} players →` : "Seat at least 5 players to deal"}
      </button>
      <p className="deal-note" style={{ margin: 0 }}>
        Randomised — you don&apos;t pick, and you can say so honestly. After this nobody
        else can join.
      </p>
    </div>
  );
}

/* ------------------------------- mission ------------------------------- */

function MissionStage({ token, alive, pending, run }: {
  token: string;
  alive: PublicPlayer[];
  pending: boolean;
  run: (fn: () => Promise<Result<unknown>>) => void;
}) {
  const [title, setTitle] = useState("");
  const [pot, setPot] = useState("");
  const [shield, setShield] = useState("");

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="field">
        <label htmlFor="task">What was the task?</label>
        <input
          id="task"
          value={title}
          placeholder="e.g. Carried the all-hands deck across the floor"
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="potAdd">Add to the pot</label>
          <input
            id="potAdd"
            type="number"
            min="0"
            step="10"
            value={pot}
            placeholder="0"
            onChange={(e) => setPot(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="shieldSel">Award the shield to</label>
          <select id="shieldSel" value={shield} onChange={(e) => setShield(e.target.value)}>
            <option value="">No shield this round</option>
            {alive.map((p) => (
              <option key={p.id} value={p.id}>{p.display_name}</option>
            ))}
          </select>
        </div>
      </div>

      <button
        className="btn btn-gold"
        disabled={pending || !title.trim()}
        onClick={() =>
          run(async () => {
            const r = await uiRecordMission(token, {
              title,
              potDelta: Number(pot) || 0,
              shieldTo: shield || null,
            });
            if (r.ok) { setTitle(""); setPot(""); setShield(""); }
            return r;
          })
        }
      >
        Record the mission
      </button>

      <div className="note">
        The group is told a shield <b>exists</b> — only the holder is told they hold it.
        That gap is the whole mechanic: a survivor with no explanation looks like a traitor.
      </div>
    </div>
  );
}

/* ------------------------------ discussion ----------------------------- */

function DiscussionStage({ token, endsAt, pending, run }: {
  token: string;
  endsAt: string | null;
  pending: boolean;
  run: (fn: () => Promise<Result<unknown>>) => void;
}) {
  const [minutes, setMinutes] = useState("5");
  const left = useCountdown(endsAt);

  if (endsAt) {
    const over = left <= 0;
    return (
      <div className="stack" style={{ gap: 12 }}>
        <div className="note" style={{ textAlign: "center" }}>
          <div className="klabel" style={{ margin: 0 }}>
            {over ? "Time's up — advance when ready" : "Discussion timer running"}
          </div>
          <div className="countdown" style={{ color: over ? "var(--accent)" : "var(--gold)" }}>
            {fmt(left)}
          </div>
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            Players see this same countdown on their phones
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn btn-sm"
            disabled={pending}
            onClick={() => run(() => uiSetDiscussionTimer(token, Math.ceil(Math.max(0, left) / 60000) + 1))}
          >
            +1 minute
          </button>
          <button
            className="btn btn-sm"
            disabled={pending}
            onClick={() => run(() => uiSetDiscussionTimer(token, null))}
          >
            Clear timer
          </button>
        </div>
        <div className="note">
          Deliberate dead air, by design. The timer is only a nudge —{" "}
          <b>the game moves when you advance</b>, never on the clock.
        </div>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="field-row">
        <div className="field">
          <label htmlFor="mins">Discussion timer (minutes)</label>
          <input
            id="mins"
            type="number"
            min="1"
            max="60"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </div>
        <button
          className="btn btn-gold"
          disabled={pending}
          onClick={() => run(() => uiSetDiscussionTimer(token, Number(minutes) || 5))}
        >
          Start timer
        </button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        {[3, 5, 10].map((m) => (
          <button
            key={m}
            className="btn btn-sm"
            disabled={pending}
            onClick={() => run(() => uiSetDiscussionTimer(token, m))}
          >
            {m} min
          </button>
        ))}
      </div>
      <div className="note">
        Optional. Start a countdown players can watch on their phones. When talk runs its
        course, hit <b>Advance phase</b> — the clock never advances the game for you.
      </div>
    </div>
  );
}

/* -------------------------------- pieces ------------------------------- */

function Tally({ rows }: { rows: { target_id: string; name: string; votes: number }[] }) {
  const max = Math.max(...rows.map((r) => r.votes), 0);
  return (
    <div className="tally">
      {rows.map((r) => (
        <div className={`tr${r.votes === max && max > 0 ? " top" : ""}`} key={r.target_id}>
          <span className="who">{r.name}</span>
          <span className="tb"><i style={{ width: max ? `${(r.votes / max) * 100}%` : 0 }} /></span>
          <span className="tn">{r.votes}</span>
        </div>
      ))}
    </div>
  );
}

function CopyButton({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={copied ? "hostlink copied" : "hostlink"}
      title={label}
      onClick={() => {
        navigator.clipboard?.writeText(value).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      <CopyIcon />
      <span>{copied ? "Link copied ✓" : label}</span>
    </button>
  );
}

function CopyRaw({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={copied ? "copied" : undefined}
      onClick={() => {
        navigator.clipboard?.writeText(value).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copied ✓" : "Copy"}
    </button>
  );
}

/** Ticks once a second for display. It never advances anything. */
function useCountdown(endsAt: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt ? new Date(endsAt).getTime() - now : 0;
}

export function fmt(ms: number) {
  const s = Math.round(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}
