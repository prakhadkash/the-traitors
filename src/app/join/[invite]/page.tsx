import { notFound, redirect } from "next/navigation";
import { joinGame } from "@/lib/actions";
import { readSession } from "@/lib/auth/session";
import { gameByInvite, seatCount, seatTokenFor } from "@/lib/queries";
import { Masthead, Motif } from "@/app/components/ui";
import { JoinGate } from "./JoinGate";

export const dynamic = "force-dynamic";

const LOOP = [
  ["01", "Mission", "Do a real task together. It grows a real pot — and hands one player a secret shield."],
  ["02", "Discussion", "Argue at your desks. Accuse. Defend. The app stays silent on purpose."],
  ["03", "Round table", "Everyone casts one vote to banish. It locks on submit. Nobody sees the tally."],
  ["04", "Reveal", "The top-voted player is banished and their true role is shown to all."],
  ["05", "Night", "The traitors murder in secret. A shield can stop it — silently, with no explanation."],
];

const RULES: [React.ReactNode, string, string][] = [
  [
    <><circle cx="12" cy="12" r="9" /><path d="M12 8v5l3 2" /></>,
    "Roles are dealt at random",
    "About one in five is a Traitor. Traitors know each other; nobody else knows anyone.",
  ],
  [
    <><path d="M12 3l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" /><path d="M9 12l2 2 4-4" /></>,
    "Two ways to win",
    "Faithful win by banishing every Traitor. Traitors win the moment they equal the Faithful.",
  ],
  [
    <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
    "Your vote is locked",
    "One vote per round table. It cannot be changed, and no one sees who you chose until the reveal.",
  ],
  [
    <path d="M12 3l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" />,
    "The shield is secret",
    "Only the holder knows they hold it. A blocked murder just reads as “nobody died.”",
  ],
  [
    <path d="M4 21v-7M4 14V4M4 4l10 3-10 3" />,
    "The pot is real",
    "Missions add to a real prize. At four players left, it's a greed vote: split it or banish once more.",
  ],
  [
    <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></>,
    "You survive, unexplained",
    "If you're targeted but shielded, you're never told. You just live — and start to look guilty.",
  ],
];

const DO = [
  "Talk it out in person or on Discord — accusations are the whole game.",
  "Cast your vote every round table before it locks.",
  "Stay in character. Bluffing, misdirection and paranoia are fair.",
  "Take “nobody died” at face value — no one owes you the truth.",
  "Lose gracefully. Banishment isn't personal.",
];

const DONT = [
  "Don't screenshot or share your role, shield, or console.",
  "Don't reveal the host link or try to peek at another seat.",
  "Don't claim proof you can't have — the app shows no tally.",
  "Don't announce you hold the shield. Ever.",
  "Don't carry the game into real grudges after it ends.",
];

export default async function JoinPage({ params }: { params: Promise<{ invite: string }> }) {
  const { invite } = await params;
  const game = await gameByInvite(invite);
  if (!game) notFound();

  const session = await readSession();

  // Already in this game? Straight to your console.
  if (session) {
    const existing = await seatTokenFor(game.id, session.discord_user_id);
    if (existing) redirect(`/play/${existing}`);
  }

  const seats = await seatCount(game.id);
  const closed = game.phase !== "LOBBY";

  async function join() {
    "use server";
    const { playerToken } = await joinGame(invite);
    redirect(`/play/${playerToken}`);
  }

  return (
    <>
      <Motif variant="join" />
      <Masthead />

      <main className="container container-md">
        <section className="join-hero">
          <p className="eyebrow">You have been invited</p>
          <h1>
            A seat at the{" "}
            <em style={{ fontStyle: "italic", color: "var(--accent)" }}>round table</em> is
            waiting.
          </h1>
          <p className="lead" style={{ margin: "20px auto 0", maxWidth: "52ch" }}>
            Someone you work with is about to become a liar — maybe you. Read how it works,
            accept the rules, and claim your seat. Your role is dealt in secret the moment
            the host begins.
          </p>
          <div className="invite-chips">
            <span className="chip-lg">Game · <b>{game.name}</b></span>
            <span className="chip-lg">Seats · <b>{seats}</b></span>
          </div>
        </section>

        <section className="blk">
          <div className="sec-head">
            <h2>How it plays</h2>
            <span className="n">Five phases · the host moves it by hand</span>
          </div>
          <div className="loop">
            {LOOP.map(([n, name, body]) => (
              <div className="step" key={n}>
                <div className="k">{n}</div>
                <h3>{name}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="blk">
          <div className="sec-head">
            <h2>The rules</h2>
            <span className="n">Know these before you sit down</span>
          </div>
          <ul className="rules-grid">
            {RULES.map(([icon, title, body]) => (
              <li key={title}>
                <span className="i">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                    {icon}
                  </svg>
                </span>
                <div>
                  <b>{title}</b>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="blk">
          <div className="sec-head">
            <h2>Do&apos;s &amp; don&apos;ts</h2>
            <span className="n">Fair play keeps the secrets worth keeping</span>
          </div>
          <div className="dd">
            <div className="dd-col do">
              <h3>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
                Do
              </h3>
              <ul>
                {DO.map((t) => (
                  <li key={t}><span className="m">✓</span><span>{t}</span></li>
                ))}
              </ul>
            </div>
            <div className="dd-col dont">
              <h3>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
                Don&apos;t
              </h3>
              <ul>
                {DONT.map((t) => (
                  <li key={t}><span className="m">✕</span><span>{t}</span></li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="blk" style={{ paddingBottom: 80 }}>
          <div className="sec-head">
            <h2>Claim your seat</h2>
            <span className="n">
              {closed ? "Joining is closed" : "Accept the rules to unlock join"}
            </span>
          </div>

          {closed ? (
            <div className="card">
              <h2>This game has already started.</h2>
              <p className="muted" style={{ margin: "8px 0 0", fontSize: 14 }}>
                Roles were dealt, so joining is closed. Ask your host to run the next one.
                {session && ` Signed in as ${session.username}.`}
              </p>
            </div>
          ) : (
            <JoinGate
              signedIn={Boolean(session)}
              username={session?.username ?? null}
              loginHref={`/api/auth/discord/login?next=/join/${invite}`}
              onJoin={join}
            />
          )}
        </section>
      </main>
    </>
  );
}
