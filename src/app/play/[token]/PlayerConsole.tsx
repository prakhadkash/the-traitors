"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { uiCastVote, uiSubmitMurder } from "@/lib/ui-actions";
import type { Result } from "@/lib/ui-actions";
import { usePolledState } from "@/app/components/usePolledState";
import {
  DaggerIcon, LockIcon, Motif, Seal, ShieldIcon, initials,
} from "@/app/components/ui";
import { describeEvent } from "@/lib/describe";
import type { GameState } from "@/lib/queries";
import type { GameEvent, Phase, PublicPlayer } from "@/lib/types";

const PHASE_NAME: Record<Phase, string> = {
  LOBBY: "Before the game",
  MISSION: "Mission",
  DISCUSSION: "Discussion",
  ROUND_TABLE: "Round table",
  REVEAL: "Reveal",
  NIGHT: "Night",
  ENDGAME: "Endgame",
  FINISHED: "Finished",
};

function whatFor(phase: Phase, traitor: boolean) {
  switch (phase) {
    case "LOBBY":
      return "You're seated. Roles haven't been dealt — right now nobody is anything.";
    case "MISSION":
      return "Do the mission with your team. A shield is somewhere in play — the holder was told in private.";
    case "DISCUSSION":
      return "Talk. Accuse. Defend. The app stays quiet — nothing to submit right now.";
    case "ROUND_TABLE":
      return "Cast your one banishment vote below. It locks the instant you submit — no changing it.";
    case "REVEAL":
      return "The banishment is being read out at the table. Watch the timeline.";
    case "NIGHT":
      return traitor
        ? "Choose your target. Any traitor can change it until the host resolves the night."
        : "Sleep. The traitors are choosing in the dark. You will find out at dawn.";
    case "ENDGAME":
      return "Four of you left. End it and split the pot, or banish one more time for a bigger share.";
    case "FINISHED":
      return "That's the game. Every role is open below.";
  }
}

export function PlayerConsole({ token, initial }: { token: string; initial: GameState }) {
  const [state, , refresh] = usePolledState(token, "player", initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const { game, me, roster, my_vote, timeline } = state;
  if (!me) return null;

  const phase = game.phase as Phase;
  const traitor = me.role === "TRAITOR";
  const iAmOut = me.status !== "ALIVE";
  const others = roster.filter((p) => p.status === "ALIVE" && p.id !== me.id);
  const allies = roster.filter((p) => p.is_traitor_ally);

  /** Casting a vote should lock the ballot in front of you at once, not when
      the next push happens to arrive. */
  const run = (fn: () => Promise<Result<unknown>>) => {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) { setError(r.message); return; }
      await refresh();
    });
  };

  /**
   * Most phases hand the player a card of their own — a ballot, a brief, a
   * countdown. The two that don't get a plain one, so the screen is never
   * silent about what is happening in the room.
   */
  const speaksForItself =
    phase === "MISSION" || phase === "DISCUSSION" || phase === "ROUND_TABLE" ||
    phase === "REVEAL" || phase === "NIGHT" || (phase === "FINISHED" && Boolean(game.outcome));

  const left = <>
    {iAmOut && <Fate status={me.status} />}

    {/* The mission is the only thing a player is asked to go and *do* in the
        real world, so it takes the top of the screen and the gold. Everything
        else on this page is dark; this is the one card that isn't. */}
    {!iAmOut && phase === "MISSION" && (
      <div className="card mission-card">
        <p className="klabel">Your mission</p>
        {state.mission ? (
          <>
            <p className="mission-title">{state.mission.title}</p>
            <p className="mission-brief">{state.mission.brief}</p>

            {/* Only ever present in a living traitor's payload — the server
                leaves the field out of everyone else's. */}
            {state.mission.traitor_brief && (
              <div className="brief-secret">
                <LockIcon />
                <div>
                  <b>Your orders</b>
                  <p style={{ whiteSpace: "pre-wrap" }}>{state.mission.traitor_brief}</p>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="mission-title">Awaiting the brief</p>
            <p className="mission-brief">
              Run the real-world task with your team to grow the pot. One player secretly
              holds the shield — nobody knows who.
            </p>
          </>
        )}
        <div className="mission-foot">
          <span>Pot at stake</span>
          <b>{game.pot}</b>
        </div>
      </div>
    )}

    {!iAmOut && !speaksForItself && (
      <div className="card">
        <p className="klabel">{PHASE_NAME[phase]}</p>
        <p className="phase-what" style={{ margin: 0 }}>{whatFor(phase, traitor)}</p>
      </div>
    )}

    {!iAmOut && phase === "DISCUSSION" && (
      <DiscussionCard endsAt={game.discussion_ends_at} />
    )}

    {!iAmOut && me.role && <IdentityCard traitor={traitor} allies={allies} />}

    {!iAmOut && me.has_shield && (
      <div className="card shield-card">
        <div className="row" style={{ gap: 13 }}>
          <div className="shield-ico"><ShieldIcon /></div>
          <div>
            <h3>You hold the shield</h3>
            <p>
              If the traitors move against you tonight, it silently fails — and
              you&apos;ll never be told. Tell no one you hold it.
            </p>
          </div>
        </div>
      </div>
    )}

    {!iAmOut && phase === "ROUND_TABLE" && (
      my_vote ? (
        <div className="card ballot">
          <p className="klabel">Your ballot</p>
          <div className="locked">
            <LockIcon />
            <div>
              <b>Your vote is locked.</b>
              <p>
                Nobody can see who you chose — not the host, not on a screen share, not
                the other players. It cannot be changed.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="card ballot">
          <p className="klabel">Banish someone — one vote</p>
          {others.map((p) => (
            <button
              key={p.id}
              type="button"
              className={picked === p.id ? "opt sel" : "opt"}
              onClick={() => setPicked(p.id)}
            >
              <span className="mk" />
              <span className="av" style={{ width: 30, height: 30, fontSize: 12 }}>
                {initials(p.display_name)}
              </span>
              {p.display_name}
            </button>
          ))}
          <button
            className="btn btn-primary btn-block"
            disabled={pending || !picked}
            onClick={() => picked && run(() => uiCastVote(token, picked))}
          >
            Lock in my vote
          </button>
          <p className="ballot-note">Locks on submit · cannot be changed</p>
          {error && <p className="error">{error}</p>}
        </div>
      )
    )}

    {!iAmOut && phase === "REVEAL" && (
      <RevealCard timeline={timeline} round={game.round_no} />
    )}

    {!iAmOut && phase === "NIGHT" && (
      traitor ? (
        <div className="card role-card traitor">
          <p className="klabel" style={{ color: "var(--accent)", marginBottom: 6 }}>Your move</p>
          <p className="phase-name" style={{ fontSize: 24, color: "var(--accent)" }}>
            Choose in the dark
          </p>
          <p className="role-sub" style={{ marginBottom: 14 }}>
            You and your allies pick a target. Any of you can change it until the host
            resolves the night — and you alone will learn whether a shield stopped it.
          </p>
          {others.filter((p) => !p.is_traitor_ally).map((p) => (
            <button
              key={p.id}
              type="button"
              className={picked === p.id ? "opt sel" : "opt"}
              onClick={() => setPicked(p.id)}
            >
              <span className="mk" />
              <span className="av" style={{ width: 30, height: 30, fontSize: 12 }}>
                {initials(p.display_name)}
              </span>
              {p.display_name}
            </button>
          ))}
          <button
            className="btn btn-primary btn-block"
            disabled={pending || !picked}
            onClick={() => picked && run(() => uiSubmitMurder(token, picked))}
          >
            Move against them
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      ) : (
        <div className="card">
          <p className="klabel">Night falls</p>
          <p className="phase-what" style={{ margin: 0 }}>
            The traitors are choosing. Sleep. If you reach dawn, the timeline will tell
            you who didn&apos;t.
          </p>
        </div>
      )
    )}

    {state.tally && state.tally.length > 0 && (
      <div className="card">
        <p className="klabel">The vote, opened</p>
        <div className="tally">
          {state.tally.map((t) => {
            const max = Math.max(...state.tally!.map((x) => x.votes), 0);
            return (
              <div className={`tr${t.votes === max ? " top" : ""}`} key={t.target_id}>
                <span className="who">{t.name}</span>
                <span className="tb"><i style={{ width: max ? `${(t.votes / max) * 100}%` : 0 }} /></span>
                <span className="tn">{t.votes}</span>
              </div>
            );
          })}
        </div>
      </div>
    )}

    {game.outcome && (
      <div className={`win ${game.outcome.includes("traitors can no longer") ? "TRAITORS" : "FAITHFUL"}`}>
        <h2>
          {game.outcome.includes("traitors can no longer")
            ? "The Traitors win"
            : "The Faithful win"}
        </h2>
        <p>Because {game.outcome}.</p>
      </div>
    )}

    <div className="card pot-card">
      <div>
        <p className="klabel" style={{ margin: 0 }}>The pot</p>
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
          Real prize on the line
        </div>
      </div>
      <div className="amt">{game.pot}</div>
    </div>
  </>;

  const right = <>
    <Gallery roster={roster} meId={me.id} />
    <div className="card">
      <p className="klabel">What&apos;s happened</p>
      <ul className="tl">
        {timeline.length === 0 ? (
          <li><div><div className="t">Nothing yet.</div></div></li>
        ) : (
          timeline.slice(0, 12).map((e) => (
            <li key={e.id}>
              <div>
                <div className="t">{describeEvent(e, { selfView: true })}</div>
                <div className="m">
                  {e.round_no ? `Round ${e.round_no} · ` : ""}
                  {new Date(e.created_at).toLocaleString([], {
                    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                  })}
                </div>
              </div>
            </li>
          ))
        )}
      </ul>
    </div>
  </>;

  return (
    <>
      <Motif variant="player" />
      <div className="phone">
        <div className="devtop">
          <span className="seat-label">
            Seat {String(roster.find((p) => p.id === me.id)?.seat_no ?? 0).padStart(2, "0")} ·{" "}
            {me.display_name}
          </span>
          <span className="live"><span className="d" /> Live · every 5s</span>
        </div>

        <div className="head">
          <Seal />
          <div>
            <b>The Traitors</b>
            <span>{game.name}{game.round_no > 0 ? ` · Round ${game.round_no}` : ""}</span>
          </div>
        </div>

        <div className="cols">
          <div className="col-left">{left}</div>
          <div className="col-right">{right}</div>
        </div>
      </div>
    </>
  );
}

/* -------------------------------- pieces ------------------------------- */

/** Long enough that a brush of the screen never opens it. */
const HOLD_MS = 450;

/**
 * Identity, under a seal.
 *
 * Closed, every player's card is the same card: same words, same colours,
 * same height. That is the whole point — a phone left face-up on a desk, or
 * glanced at over a shoulder in a queue, gives nothing away, and no traitor
 * ever has to angle their screen away from the room in a way that is itself
 * a tell. The role appears only while a thumb is held on it, and goes back
 * under the moment that thumb lifts.
 */
function IdentityCard({ traitor, allies }: { traitor: boolean; allies: PublicPlayer[] }) {
  const [open, setOpen] = useState(false);
  const [arming, setArming] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const press = () => {
    if (open || timer.current) return;
    setArming(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setArming(false);
      setOpen(true);
    }, HOLD_MS);
  };

  const release = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setArming(false);
    setOpen(false);
  };

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  /* The role class is only ever applied while open, so the closed card cannot
     be told apart by anything on the page — including by reading its markup. */
  const cls = [
    "card", "role-card", "id-card",
    open ? `is-open ${traitor ? "traitor" : "faithful"}` : "",
    arming ? "is-arming" : "",
  ].filter(Boolean).join(" ");

  return (
    <button
      type="button"
      className={cls}
      aria-expanded={open}
      aria-label="Your identity — press and hold to reveal"
      onPointerDown={press}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onBlur={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(); }
      }}
      onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") release(); }}
    >
      {open ? (
        <>
          <div className="role-emblem">{traitor ? <DaggerIcon /> : <ShieldIcon check />}</div>
          <p className="role-title">You are {traitor ? "a Traitor" : "Faithful"}</p>
          <p className="role-sub">
            {traitor
              ? "Survive until traitors equal the faithful. Blend in. No one else knows — except your allies."
              : "Root out every traitor. You do not know anyone's role — trust is all you have, and it is dangerous."}
          </p>

          {traitor && (
            <div className="allies">
              <p className="klabel">
                Your fellow traitor{allies.length === 1 ? "" : "s"}
              </p>
              {allies.length === 0 ? (
                <p className="role-sub" style={{ margin: 0 }}>You are the last traitor standing.</p>
              ) : (
                allies.map((a) => (
                  <div className="ally" key={a.id}>
                    <span className="av">{initials(a.display_name)}</span>
                    <b>{a.display_name}</b>
                    <span className="st">
                      {a.status === "ALIVE" ? "Still in" : a.status.toLowerCase()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
          <p className="id-hint">Let go to seal it again</p>
        </>
      ) : (
        <>
          <div className="id-seal"><Seal /></div>
          <p className="role-title">Your identity</p>
          <p className="role-sub">
            Sealed. Hold this card down to read it — and check who is behind you first.
          </p>
          <p className="id-hint">Press and hold</p>
          <span className="id-fill" />
        </>
      )}
    </button>
  );
}

/** The banishment, as the table hears it. Public — the log already carries it. */
function RevealCard({ timeline, round }: { timeline: GameEvent[]; round: number }) {
  const banished = timeline.find((e) => e.type === "BANISHED" && e.round_no === round);

  if (!banished) {
    return (
      <div className="card">
        <p className="klabel">Reveal</p>
        <p className="phase-what" style={{ margin: 0 }}>
          The banishment is being read at the table. The verdict lands here the moment
          the host opens the tally.
        </p>
      </div>
    );
  }

  const name = String(banished.payload.name);
  const role = String(banished.payload.role);

  return (
    <div
      className="card"
      style={{ textAlign: "center", borderColor: "color-mix(in oklch, var(--accent) 45%, var(--border))" }}
    >
      <p className="klabel" style={{ marginBottom: 10 }}>Banished at the round table</p>
      <div
        className="gt-ph"
        style={{
          width: 96, aspectRatio: "3/4", margin: "0 auto 12px",
          boxShadow: "inset 0 0 0 2px var(--accent)",
          background: "linear-gradient(160deg, oklch(0.36 0.12 24), oklch(0.17 0.04 24))",
        }}
      >
        <span className="gt-mono">{initials(name)}</span>
      </div>
      <p className="phase-name" style={{ fontSize: 26, color: "var(--accent)" }}>{name}</p>
      <p className="role-sub" style={{ marginTop: 6 }}>
        Their true role was{" "}
        <b style={{ color: role === "TRAITOR" ? "var(--accent)" : "var(--gold)" }}>{role}</b>
      </p>
    </div>
  );
}

/**
 * The wall of players. Deliberately says nothing about anyone's role: an ally
 * ring here would hand over, at a glance, exactly what the sealed identity
 * card is holding back. A traitor reads their allies off that card instead.
 */
function Gallery({ roster, meId }: { roster: PublicPlayer[]; meId: string }) {
  const aliveCount = roster.filter((p) => p.status === "ALIVE").length;
  return (
    <div className="card">
      <p className="klabel">The players · {aliveCount} still in</p>
      <div className="gallery">
        {roster.map((p, i) => {
          const dead = p.status !== "ALIVE";
          const isMe = p.id === meId;
          const h = 18 + ((i * 13) % 66);
          return (
            <div className={`gt${dead ? ` dead ${p.status}` : ""}`} key={p.id}>
              <div
                className="gt-ph"
                style={{
                  boxShadow: isMe ? "inset 0 0 0 2px var(--gold)" : undefined,
                  background: `linear-gradient(160deg, oklch(0.36 0.09 ${h}), oklch(0.17 0.03 ${h}))`,
                }}
              >
                <span className="gt-mono">{initials(p.display_name)}</span>
                {dead && (
                  <svg className="gt-x" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <line x1="12" y1="12" x2="88" y2="88" />
                    <line x1="88" y1="12" x2="12" y2="88" />
                  </svg>
                )}
                {isMe ? (
                  <span className="gt-tag you">You</span>
                ) : dead ? (
                  <span className="gt-tag out">{p.status.toLowerCase()}</span>
                ) : null}
              </div>
              <div className="gt-name">{p.display_name.split(" ")[0]}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Fate({ status }: { status: string }) {
  const copy: Record<string, { head: string; sub: string; icon: React.ReactNode }> = {
    MURDERED: {
      head: "You have been murdered.",
      sub: "The traitors came for you in the night. Your game ends here — but say nothing that helps them.",
      icon: <><path d="M12 3l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" /><path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /></>,
    },
    BANISHED: {
      head: "You were banished.",
      sub: "The table voted you out. Your true role is now public.",
      icon: <path d="M18 6L6 18M6 6l12 12" />,
    },
    WITHDRAWN: {
      head: "You withdrew.",
      sub: "You have left the game. The host can revive or recruit you later.",
      icon: <path d="M10 9V5l-7 7 7 7v-4h8V9z" />,
    },
  };
  const c = copy[status] ?? copy.BANISHED;

  return (
    <div className={`card fate ${status}`}>
      <div className="fico">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          {c.icon}
        </svg>
      </div>
      <h2>{c.head}</h2>
      <p>{c.sub}</p>
      <p className="fate-rule">
        No discussing, no hinting, no reacting. You know too much.
      </p>
    </div>
  );
}

function DiscussionCard({ endsAt }: { endsAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  if (!endsAt) {
    return (
      <div className="card">
        <p className="klabel">Discussion</p>
        <p className="phase-what" style={{ margin: 0 }}>
          Deliberate dead air — argue it out in person. The host may put a timer on the
          clock; none is running yet.
        </p>
      </div>
    );
  }

  const ms = new Date(endsAt).getTime() - now;
  const over = ms <= 0;
  const s = Math.round(Math.max(0, ms) / 1000);
  const label = `${Math.floor(s / 60)}:${s % 60 < 10 ? "0" : ""}${s % 60}`;

  return (
    <div className="card" style={{ textAlign: "center", borderColor: "color-mix(in oklch, var(--gold) 34%, var(--border))" }}>
      <p className="klabel" style={{ marginBottom: 4 }}>
        {over ? "Time's up" : "Discussion ends in"}
      </p>
      <div className="countdown" style={{ fontSize: 54, color: over ? "var(--accent)" : "var(--gold)" }}>
        {label}
      </div>
      <p className="mono" style={{ fontSize: 11, color: "var(--muted)", margin: "8px 0 0" }}>
        Talk now — the host opens the vote when ready.
      </p>
    </div>
  );
}
