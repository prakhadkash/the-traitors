/**
 * The small shared vocabulary of the design: the wax seal, the shield, the
 * padlock that means "locked and unseeable". Everything here is presentational
 * — no data ever reaches these that hasn't already been filtered server-side.
 */

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function ShieldIcon({ check = false }: { check?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M12 3l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" />
      {check && <path d="M9 12l2 2 4-4" />}
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}

export function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M12 9v4M12 17h.01M10.3 4l-7 12a2 2 0 001.7 3h14a2 2 0 001.7-3l-7-12a2 2 0 00-3.4 0z" />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 012-2h10" />
    </svg>
  );
}

export function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.24.5a14 14 0 0 1 4.3 2.2 18.4 18.4 0 0 0-13 0A14 14 0 0 1 10.8 3.5L10.6 3A19.8 19.8 0 0 0 5.7 4.4 20.6 20.6 0 0 0 2 18.6a20 20 0 0 0 6 3l.6-.9a13 13 0 0 1-2.06-1l.5-.4a14.3 14.3 0 0 0 12 0l.5.4a13 13 0 0 1-2.06 1l.6.9a20 20 0 0 0 6-3 20.6 20.6 0 0 0-3.72-14.2ZM9 15.3c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z" />
    </svg>
  );
}

export function DaggerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4 4l7 7M20 4l-7 7M12 11v9M8 20h8" />
      <path d="M3 4h4M17 4h4" />
    </svg>
  );
}

export function Seal({ large = false, check = false }: { large?: boolean; check?: boolean }) {
  return (
    <span className={large ? "seal seal-lg" : "seal"} aria-hidden="true">
      <ShieldIcon check={check} />
    </span>
  );
}

/** The dagger, angled differently per surface. Invisible without the asset. */
export function Motif({ variant }: { variant?: "host" | "player" | "join" | "setup" }) {
  return <div className={variant ? `motif motif-${variant}` : "motif"} aria-hidden="true" />;
}

export function Masthead({
  sub,
  right,
}: {
  sub?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className="masthead">
      <div className="container masthead-in">
        <div className="brand">
          <Seal />
          <span className="brand-name">
            The <b>Traitors</b> · Office Edition
            {sub && <span className="brand-sub">{sub}</span>}
          </span>
        </div>
        {right}
      </div>
    </header>
  );
}
