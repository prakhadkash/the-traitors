"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import {
  devAdvance, devBrief, devCreateGame, devDeal, devDelete, devGame,
  devMurder, devRecordMission, devVote, devVoteAll,
} from "@/lib/dev-actions";
import type { DevGame } from "@/lib/dev-actions";
import { legalMoves } from "@/lib/phases";
import type { Phase } from "@/lib/types";

type Listed = { name: string; host_token: string; phase: Phase };

export function DevPanel({ games }: { games: Listed[] }) {
  const [list, setList] = useState(games);
  const [token, setToken] = useState<string | null>(games[0]?.host_token ?? null);
  const [game, setGame] = useState<DevGame | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const [name, setName] = useState("Sandbox");
  const [seats, setSeats] = useState(6);
  const [traitors, setTraitors] = useState(2);

  const load = useCallback(async (t: string | null) => {
    if (!t) { setGame(null); return; }
    setGame(await devGame(t));
  }, []);

  useEffect(() => { void load(token); }, [token, load]);

  /** Every button goes through here so one failure never leaves a dead screen. */
  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    start(async () => {
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message || "That did not work.");
      }
      await load(token);
    });
  };

  const alive = game?.seats.filter((s) => s.status === "ALIVE") ?? [];
  const traitorSeats = alive.filter((s) => s.role === "TRAITOR");
  const next = game ? legalMoves(game) : [];

  return (
    <main className="dev-wrap">
      <header className="dev-top">
        <h1>Dev harness</h1>
        <p>
          Sandbox games only. Every console opens by link with no sign-in, and the
          buttons below act as whoever you choose. A deployed build serves this
          page as a 404 and refuses every action behind it.
        </p>
      </header>

      {error && <div className="dev-error">{error}</div>}

      <section className="dev-card">
        <h2>New sandbox</h2>
        <div className="dev-row">
          <label>Name <input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Seats
            <input
              type="number" min={2} max={12} value={seats}
              onChange={(e) => setSeats(Number(e.target.value) || 6)}
            />
          </label>
          <button
            className="dev-go"
            disabled={pending}
            onClick={() => run(async () => {
              const t = await devCreateGame(name, seats, 0);
              setList((prev) => [{ name, host_token: t, phase: "LOBBY" }, ...prev]);
              setToken(t);
            })}
          >
            Create
          </button>
        </div>
      </section>

      {list.length > 0 && (
        <section className="dev-card">
          <h2>Sandboxes</h2>
          <div className="dev-row dev-wrap-row">
            {list.map((g) => (
              <button
                key={g.host_token}
                className={g.host_token === token ? "dev-chip is-on" : "dev-chip"}
                onClick={() => setToken(g.host_token)}
              >
                {g.name} · {g.phase.replace("_", " ").toLowerCase()}
              </button>
            ))}
          </div>
        </section>
      )}

      {game && (
        <>
          <section className="dev-card">
            <h2>
              {game.name}
              <span className="dev-meta">
                round {game.round_no} · {game.phase.replace("_", " ").toLowerCase()} · pot {game.pot}
              </span>
            </h2>

            <div className="dev-row dev-wrap-row">
              <a className="dev-link" href={`/host/${game.host_token}`} target="_blank" rel="noopener">
                Host console ↗
              </a>
              <a className="dev-link" href={`/host/${game.host_token}/table`} target="_blank" rel="noopener">
                Table view ↗
              </a>
              <button
                className="dev-chip"
                disabled={pending}
                onClick={() => run(async () => {
                  await devDelete(game.host_token);
                  setList((prev) => prev.filter((g) => g.host_token !== game.host_token));
                  setToken(null);
                })}
              >
                Delete sandbox
              </button>
            </div>

            {game.outcome && <p className="dev-outcome">{game.outcome}</p>}
          </section>

          <section className="dev-card">
            <h2>Flow</h2>
            <div className="dev-row dev-wrap-row">
              {game.phase === "LOBBY" && (
                <>
                  <label>Traitors
                    <input
                      type="number" min={1} max={Math.max(1, Math.floor(game.seats.length / 2) - 1)}
                      value={traitors}
                      onChange={(e) => setTraitors(Number(e.target.value) || 2)}
                    />
                  </label>
                  <button className="dev-go" disabled={pending}
                    onClick={() => run(() => devDeal(game.host_token, traitors))}>
                    Deal roles
                  </button>
                </>
              )}

              {next.map((to) => (
                <button
                  key={to}
                  className="dev-chip"
                  disabled={pending}
                  onClick={() => run(() => devAdvance(game.host_token, to))}
                >
                  → {to.replace("_", " ").toLowerCase()}
                </button>
              ))}
            </div>

            {game.phase === "MISSION" && (
              <div className="dev-row dev-wrap-row" style={{ marginTop: 10 }}>
                <button className="dev-chip" disabled={pending}
                  onClick={() => run(() => devBrief(game.host_token, {
                    title: "The long lunch",
                    brief: "Fill the table by one o'clock. Every empty chair costs the pot £250.",
                    traitorBrief: "Make sure two chairs stay empty. Do not be the one who empties them.",
                  }))}>
                  Brief a sample mission
                </button>
                <button className="dev-chip" disabled={pending}
                  onClick={() => run(() => devRecordMission(game.host_token, {
                    title: "The long lunch",
                    potDelta: 500,
                    shieldTo: alive[0]?.id ?? null,
                  }))}>
                  Record +500 &amp; shield {alive[0]?.name ?? "—"}
                </button>
              </div>
            )}
          </section>

          <section className="dev-card">
            <h2>
              Seats
              <span className="dev-meta">
                roles shown because this is the harness — the real consoles still filter
              </span>
            </h2>

            <table className="dev-table">
              <thead>
                <tr>
                  <th>Seat</th><th>Role</th><th>State</th><th>Console</th>
                  <th>{game.phase === "NIGHT" ? "Murder" : "Vote for"}</th>
                </tr>
              </thead>
              <tbody>
                {game.seats.map((s) => (
                  <tr key={s.id} className={s.status === "ALIVE" ? "" : "is-out"}>
                    <td>{s.seat_no}. {s.name}</td>
                    <td className={s.role === "TRAITOR" ? "is-traitor" : ""}>{s.role ?? "—"}</td>
                    <td>{s.status.toLowerCase()}</td>
                    <td>
                      <a className="dev-link" href={`/play/${s.token}`} target="_blank" rel="noopener">
                        open ↗
                      </a>
                    </td>
                    <td>
                      {game.phase === "ROUND_TABLE" && s.status === "ALIVE" && (
                        <select
                          className="dev-select"
                          value=""
                          disabled={pending}
                          onChange={(e) => {
                            const target = e.target.value;
                            if (target) run(() => devVote(s.token, target));
                          }}
                        >
                          <option value="">vote…</option>
                          {alive.filter((t) => t.id !== s.id).map((t) => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      )}
                      {game.phase === "NIGHT" && s.role === "TRAITOR" && s.status === "ALIVE" && (
                        <select
                          className="dev-select"
                          value=""
                          disabled={pending}
                          onChange={(e) => {
                            const target = e.target.value;
                            if (target) run(() => devMurder(s.token, target));
                          }}
                        >
                          <option value="">kill…</option>
                          {alive.filter((t) => t.role !== "TRAITOR").map((t) => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {game.phase === "ROUND_TABLE" && alive.length > 1 && (
              <div className="dev-row dev-wrap-row" style={{ marginTop: 12 }}>
                <span className="dev-meta">Everyone votes for</span>
                {alive.map((t) => (
                  <button key={t.id} className="dev-chip" disabled={pending}
                    onClick={() => run(() => devVoteAll(game.host_token, t.id))}>
                    {t.name}
                  </button>
                ))}
              </div>
            )}

            {game.phase === "NIGHT" && traitorSeats.length === 0 && (
              <p className="dev-meta" style={{ marginTop: 10 }}>
                No living traitors — deal roles first.
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
