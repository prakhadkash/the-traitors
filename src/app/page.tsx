import { redirect } from "next/navigation";
import { createGame } from "@/lib/actions";
import { readSession, requireHostSession } from "@/lib/auth/session";
import { gamesForHost } from "@/lib/queries";
import { PHASE_COPY } from "@/lib/phases";
import type { Phase } from "@/lib/types";
import { DiscordIcon, Masthead, Motif, WarnIcon } from "@/app/components/ui";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const session = await readSession();

  if (!session) return <SignedOut authError={error === "auth"} />;

  const games = await gamesForHost(session.discord_user_id);

  async function start(formData: FormData) {
    "use server";
    const me = await requireHostSession();
    const name = String(formData.get("name") ?? "").trim();
    const pot = Number(formData.get("pot") ?? 0) || 0;
    const { hostToken } = await createGame(name, me.discord_user_id, pot);
    redirect(`/host/${hostToken}`);
  }

  return (
    <>
      <Motif variant="setup" />
      <Masthead
        right={
          <span className="row" style={{ gap: 12 }}>
            <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
              {session.username}
            </span>
            <a className="backlink" href="/api/auth/logout">Sign out →</a>
          </span>
        }
      />

      <main className="container">
        <div className="setup-wrap">
          <section>
            <p className="eyebrow">New game · host setup</p>
            <h1 style={{ marginTop: 14, fontSize: "clamp(42px,5.6vw,66px)" }}>
              Set the <em style={{ fontStyle: "italic", color: "var(--accent)" }}>table.</em>
            </h1>
            <p className="lead">
              Name the game, put a real prize in the pot, and seat your players. The app
              deals the traitors at random — you never choose who betrays.
            </p>

            <ol className="steps">
              <li>
                <span className="n">01</span>
                <div>
                  <b>Seat everyone</b>
                  <p>Hand out the invite link. Five minimum. Each person signs in with Discord and takes a seat.</p>
                </div>
              </li>
              <li>
                <span className="n">02</span>
                <div>
                  <b>The app deals in secret</b>
                  <p>Traitors scale with the table: 1 under 8, 2 at 8–12, 3 at 13+. Only your console shows the truth.</p>
                </div>
              </li>
              <li>
                <span className="n">03</span>
                <div>
                  <b>You take the console</b>
                  <p>Deal the roles and the control room opens — roster, phases, votes, the audience-tagged log.</p>
                </div>
              </li>
            </ol>
          </section>

          <section className="stack" style={{ gap: 22 }}>
            <div className="card">
              <h2>Create the game</h2>
              <p className="muted" style={{ fontSize: 14, margin: "3px 0 22px" }}>
                You can rename the pot or withdraw anyone later from the console.
              </p>

              <form action={start} className="stack">
                <div className="field">
                  <label htmlFor="name">
                    Game name <span className="req">*</span>
                  </label>
                  <input id="name" name="name" placeholder="e.g. Fourth Floor Betrayal" required />
                </div>

                <div className="two">
                  <div className="field">
                    <label htmlFor="host">Host</label>
                    <input id="host" value={session.username} readOnly disabled />
                  </div>
                  <div className="field">
                    <label htmlFor="pot">Starting pot</label>
                    <input id="pot" name="pot" type="number" min="0" step="10" defaultValue={0} />
                  </div>
                </div>

                <button className="btn btn-primary btn-block" type="submit" style={{ marginTop: 8 }}>
                  Create the game &amp; open my console →
                </button>
              </form>
            </div>

            <div>
              <p className="klabel">Your games</p>
              {games.length === 0 ? (
                <p className="muted" style={{ fontSize: 14 }}>
                  None yet. Create one above, or run{" "}
                  <span className="mono" style={{ color: "var(--gold)" }}>/newgame</span> in Discord.
                </p>
              ) : (
                <div className="stack" style={{ gap: 9 }}>
                  {games.map((g) => (
                    <a key={g.id} className="gamerow" href={`/host/${g.host_token}`}>
                      <span>{g.name}</span>
                      <span className="chip host">
                        {PHASE_COPY[g.phase as Phase]?.label ?? g.phase}
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}

function SignedOut({ authError }: { authError: boolean }) {
  return (
    <>
      <Motif />
      <Masthead />

      <main className="container">
        <div className="landing-wrap">
          <section>
            <p className="eyebrow">Host access</p>
            <h1 style={{ marginTop: 16 }}>
              Step into the{" "}
              <em style={{ fontStyle: "italic", color: "var(--accent)" }}>control room.</em>
            </h1>
            <p className="lead">
              The host is neutral, all-seeing, and never a player. Behind this door: every
              true role, the phase machine, live vote progress, and why a murder failed —
              the truths no one else can see.
            </p>

            <ul className="rules-list">
              <li>
                <span className="n">01</span>
                <div>
                  <b>Roles are dealt, not chosen.</b>
                  <p>The app rolls traitors in secret. You&apos;ll see the truth in your console — no one else will.</p>
                </div>
              </li>
              <li>
                <span className="n">02</span>
                <div>
                  <b>You hold one link per seat.</b>
                  <p>Each player claims a seat with Discord. Withdrawals, revives and recruits all run through you later.</p>
                </div>
              </li>
              <li>
                <span className="n">03</span>
                <div>
                  <b>The pot is real.</b>
                  <p>Missions add to a real prize — a lunch budget, a bar tab. The endgame is a greed vote over it.</p>
                </div>
              </li>
            </ul>
          </section>

          <section>
            <div className="card">
              <h2>Host sign-in</h2>
              <p className="muted" style={{ fontSize: 14, margin: "4px 0 24px" }}>
                Only the host holds this key. Sign in to open your control room.
              </p>

              <a className="btn btn-primary btn-block" href="/api/auth/discord/login">
                <DiscordIcon />
                Continue with Discord
              </a>

              {authError && <p className="error">Sign-in failed. Try again.</p>}

              <div className="divider"><span>players don&apos;t sign in here</span></div>

              <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
                Players open the invite link you hand them and take a seat. There is no
                account to make and nothing to install.
              </p>

              <div className="warn" style={{ marginTop: 22 }}>
                <WarnIcon />
                <span>
                  The host console reveals every true role, every vote in progress, and why
                  a murder failed. Never share this login.
                </span>
              </div>

              {/* The screen the room watches, on invented players. No sign-in,
                  because there is no game behind it to protect. */}
              <p className="muted" style={{ fontSize: 13, margin: "20px 0 0" }}>
                Curious what the room sees? <a className="backlink" href="/preview">Walk the table →</a>
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer className="pagefoot">
        <div className="container row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span>The Traitors · Office Edition</span>
          <span className="mono">
            Faithful win at 0 traitors · Traitors win the moment traitors ≥ faithful
          </span>
        </div>
      </footer>
    </>
  );
}
