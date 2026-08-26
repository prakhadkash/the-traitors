"use client";

import { useState } from "react";
import { DiscordIcon, WarnIcon } from "@/app/components/ui";

/**
 * The rules are the gate. Nobody claims a seat without ticking both boxes —
 * this is the only moment the whole table reads the same page, and half the
 * fairness of the game rides on everyone having agreed not to leak.
 */
export function JoinGate({
  signedIn,
  username,
  loginHref,
  onJoin,
}: {
  signedIn: boolean;
  username: string | null;
  loginHref: string;
  onJoin: () => Promise<void>;
}) {
  const [rules, setRules] = useState(false);
  const [policy, setPolicy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = rules && policy;

  return (
    <div className="card">
      <h2>Sign in &amp; take a seat</h2>
      <p className="muted" style={{ fontSize: 14, margin: "4px 0 22px" }}>
        You must accept both below before you&apos;re eligible to join. Roles are dealt
        only after the host begins.
      </p>

      {signedIn && (
        <p style={{ fontSize: 14, margin: "0 0 16px" }}>
          You&apos;ll join as <strong>{username}</strong>.
        </p>
      )}

      <label className={ready || rules ? "agree checked" : "agree"}>
        <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />
        <span className="box">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M20 6L9 17l-5-5" />
          </svg>
        </span>
        <span className="t">
          <b>I&apos;ve read and accept the game rules.</b> One locked vote per round, roles
          stay secret, and the host&apos;s word is final.
        </span>
      </label>

      <label className={policy ? "agree checked" : "agree"}>
        <input type="checkbox" checked={policy} onChange={(e) => setPolicy(e.target.checked)} />
        <span className="box">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M20 6L9 17l-5-5" />
          </svg>
        </span>
        <span className="t">
          <b>I accept the fair-play &amp; privacy policy.</b> I won&apos;t leak roles, votes,
          the shield, or the host link, and I&apos;ll keep the game in good faith.
        </span>
      </label>

      {signedIn ? (
        <button
          className="btn btn-primary btn-block"
          disabled={!ready || busy}
          onClick={async () => {
            setError(null);
            setBusy(true);
            try {
              await onJoin();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {ready ? (busy ? "Claiming your seat…" : "Take my seat →") : "Accept rules to continue"}
        </button>
      ) : (
        <a
          className="btn btn-primary btn-block"
          href={ready ? loginHref : undefined}
          aria-disabled={!ready}
          style={ready ? undefined : { opacity: 0.45, pointerEvents: "none" }}
        >
          <DiscordIcon />
          {ready ? "Continue with Discord" : "Accept rules to continue"}
        </a>
      )}

      <p className={ready ? "gate-note" : "gate-note blocked"}>
        {ready
          ? "You may now claim your seat."
          : "Both boxes must be checked before you can join."}
      </p>

      {error && <p className="error">{error}</p>}

      <div className="warn" style={{ marginTop: 20 }}>
        <WarnIcon />
        <span>
          Once you&apos;re in, your role is dealt at random and shown only to you.
          Screenshotting or leaking it ends your game — and spoils everyone&apos;s.
        </span>
      </div>
    </div>
  );
}
