# The Traitors — office edition

Discussion happens at desks. This app holds the parts that have to stay secret:
who is a traitor, who holds the shield, and how everybody voted before the reveal.

It is deliberately **not** a chat app. It's a phase machine, a ballot box, and an
event log.

## Deploy

Everything runs on one Vercel project: the web consoles, the Discord interaction
webhook, and the polling endpoint. There is no separate bot process to host.

### 1. Database

Create a Postgres instance — Neon, Supabase, or any Marketplace provider. Copy the
**pooled** connection string (the `-pooler` / pgbouncer host); the app runs on
serverless functions and opens a connection per invocation.

### 2. Push to Vercel

```bash
vercel link
vercel env add POSTGRES_URL        production   # the pooled string
vercel env add DISCORD_APP_ID      production
vercel env add DISCORD_PUBLIC_KEY  production
vercel env add DISCORD_BOT_TOKEN   production
vercel env add DISCORD_CLIENT_SECRET production
vercel env add SESSION_SECRET      production   # openssl rand -base64 32
vercel env add APP_URL             production   # https://<your-domain>, no trailing slash
vercel --prod
```

Leave `DISCORD_GUILD_ID` **unset** in production so slash commands register
globally. Set every variable for Preview too if you want preview deploys to work
— they share the same database.

`APP_URL` is the one variable you must revisit. Without it the app falls back to
Vercel's generated production domain — so the moment you attach a custom domain,
the OAuth `redirect_uri` still points at `<project>.vercel.app` and Discord
rejects the login as a mismatch. Set `APP_URL` to the domain you actually serve
from and redeploy; env changes only take effect on a new build. Verify what the
app really sends with:

```bash
curl -s -o /dev/null -w '%{redirect_url}\n' https://<your-domain>/api/auth/discord/login
```

Migrations run automatically: the `vercel-build` script executes
`scripts/migrate.mjs` before `next build`, so a deploy can never serve code
against a schema that has not caught up. Because every environment points at the
same `POSTGRES_URL`, a preview build migrates the production database — give
previews their own branch database if that matters to you.

### 3. Point Discord at the deployment

In the [Developer Portal](https://discord.com/developers/applications), same app
as the bot:

- **General Information → Interactions Endpoint URL**:
  `https://<your-domain>/api/discord/interactions`
  Discord probes this with a bad signature on save; it only accepts the URL if
  the endpoint correctly returns 401.
- **OAuth2 → Redirects**: `https://<your-domain>/api/auth/discord/callback`
- **Bot → Privileged Gateway Intents**: none needed.

Then register the slash commands against the production app:

```bash
vercel env pull .env.production.local --environment=production
node --env-file=.env.production.local scripts/register-commands.mjs
```

Global commands can take up to an hour to propagate.

### 4. Smoke test

Open the deployed URL, sign in with Discord, create a game, and keep the host
link. It is the only way back in and it shows every role.

### Local development

```bash
cp .env.example .env.local     # fill it in
pnpm install
pnpm db:migrate
pnpm dev
```

Discord cannot reach `localhost`. To exercise slash commands locally, tunnel
(`ngrok http 3000`) and point the Interactions Endpoint URL at the tunnel.

## Web login (host accounts)

Hosting a game on the web requires signing in with Discord; players never sign in
(they use the play link you hand them). Auth is a custom Discord OAuth2 flow with a
signed HTTP-only cookie — no auth library, no session table. A signed-in host is a
Discord user, so games you create on the web and games you start with `/newgame` in
Discord share one identity and both show on your dashboard.

**Setup (Discord Developer Portal, same app as the bot):**

1. OAuth2 → **Redirects** → add `https://<your-host>/api/auth/discord/callback`.
2. OAuth2 → copy the **Client Secret**.
3. Env (`.env.local`):

   ```
   DISCORD_CLIENT_SECRET="…"
   APP_URL="https://<your-host>"        # must match the redirect's origin exactly
   SESSION_SECRET="…"                   # 32+ random bytes: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

The OAuth `redirect_uri` is fixed to `APP_URL`, so test against that host (a tunnel
domain or the deploy), not `localhost`.

## Discord

The game can be played entirely inside a Discord server. The web engine is the
source of truth; Discord is a client that calls the same action layer over
Discord's **HTTP interactions** — no always-on gateway bot, so it runs on the
same serverless deploy. The `events.visibility` column decides who hears what:
`PUBLIC` posts to the game channel, `TRAITORS`/`HOST`/`PLAYER:*` are DMed.

**One-time setup (Discord Developer Portal → New Application):**

1. Copy the **Application ID** and **Public Key** (General Information), and a
   **Bot token** (Bot tab). Put them in `.env.local`:

   ```
   DISCORD_APP_ID="…"
   DISCORD_PUBLIC_KEY="…"
   DISCORD_BOT_TOKEN="…"
   DISCORD_GUILD_ID="…"   # your test server id — commands appear instantly
   ```

2. Register the slash commands:

   ```bash
   npm run discord:register
   ```

3. Invite the bot to your server (OAuth2 URL Generator → scopes `bot` +
   `applications.commands`; permissions: Send Messages).

4. Set the **Interactions Endpoint URL** (General Information) to
   `https://<your-host>/api/discord/interactions`. Discord verifies it live, so
   the app must be reachable — deploy first, or tunnel local dev:

   ```bash
   cloudflared tunnel --url http://localhost:3000   # or: ngrok http 3000
   ```

**Playing:**

- Host: `/newgame` → `/addplayer` (once per seat) → `/link seat:N user:@them`
  → `/deal`. Then each round: `/mission`, `/advance` (LOBBY→MISSION→DISCUSSION→
  ROUND_TABLE→REVEAL→NIGHT→…). `/withdraw` when someone quits.
- Players: `/me` (secret role), `/vote` (buttons at the round table), `/murder`
  (traitors, at night), `/state`.

## Run and test locally

You need a Postgres to point at. Fastest options:

```bash
# Docker
docker run -d --name traitors-pg -e POSTGRES_PASSWORD=pw -p 5432:5432 postgres:16
echo 'POSTGRES_URL="postgres://postgres:pw@localhost:5432/postgres?sslmode=disable"' > .env.local
```

Or create a free Neon or Supabase database and paste its pooled string into
`.env.local`. A `localhost` host or `sslmode=disable` turns TLS off
automatically; anything else requires it.

Then:

```bash
npm install
npm run db:migrate   # builds the schema from drizzle/
npm run db:reset     # drops everything, then migrates - destructive
npm run test:e2e     # drives a full game through the real action layer
npm run dev          # http://localhost:3000
```

### What the test covers

`npm run test:e2e` plays an eight-player game end to end and asserts on the
things that are expensive to get wrong:

- a faithful player's payload contains no other player's role
- a traitor sees exactly one ally, and still no raw roles
- the shield holder is told privately; the group is only told a shield exists
- the tally is refused to players *and the host* during ROUND_TABLE, and
  opens to everyone at REVEAL
- a submitted vote cannot be changed
- ROUND_TABLE cannot skip to NIGHT
- a blocked murder tells the traitors it was attempted, tells the host it was
  shielded, and tells the target nothing at all
- the game ends exactly when traitors can no longer be outvoted

If you change anything in `queries.ts`, run this before you deploy. The secrecy
assertions are the ones that matter.

### Testing by hand

`npm run dev`, create a game, add five or more players, deal roles. The host
page lists every player link under "Player links" - open a few in separate
private windows and you can drive a whole round yourself. The host console is
the only place true roles are ever shown.

## How it runs

Open `/` → name the game → you get `/host/<token>`.

Add every player, then **deal roles**. Assignment is randomised, so you can
honestly tell the group you didn't pick. Roughly 20% traitors: 1 below 8 players,
2 at 8–12, 3 at 13+. Player links appear under "Player links" — DM each person
theirs once; they bookmark it and that's their identity.

Then the loop, advanced by you and never on a timer:

```
MISSION → DISCUSSION → ROUND_TABLE → REVEAL → NIGHT → MISSION
```

- **Mission** — record the task, what it added to the pot, and who gets the
  shield. The group is told a shield was won, never who holds it.
- **Discussion** — the app does nothing. This happens at desks. You can put an
  optional countdown on the clock that both consoles show; it is a nudge only,
  and never advances the game for you.
- **Round table** — players vote in-app. Votes lock on submit. You see who
  hasn't voted yet; nobody sees the tally, you included — the host runs this on
  a screen share, so a tally on that screen leaks as badly as one in the API.
- **Reveal** — advancing tallies, banishes, and reveals that player's true role.
  Ties stop the transition and ask you to pick.
- **Night** — traitors submit a target. Advancing resolves it against the shield
  and opens the next round.

The game ends when traitors hit zero, or when they can no longer be outvoted
(`traitors >= faithful` — earlier than most people expect, which is why the
endgame greed vote exists at four players).

## Architecture

**The event log is the product.** Every state change appends to `events` with a
`visibility` column, and both dashboards are views over it:

```
PUBLIC | TRAITORS | HOST | PLAYER:<uuid>
```

A blocked murder writes three rows — `MURDER_ATTEMPTED` (TRAITORS),
`MURDER_BLOCKED` (HOST), `NO_DEATH` (PUBLIC). The traitors know they tried, the
shield holder is never told they were targeted, and the group only sees that
nobody died. That confusion is the best moment in the game and it falls out of
the data model for free.

Current state stays mutable (`games.phase`, `players.status`) rather than being
replayed from events — full event sourcing is overkill here. The log is for
history and visibility, not for deriving state.

### Files

```
src/lib/schema.ts      Drizzle tables, enums, indexes - the source of truth
drizzle/               generated migrations (db:generate writes them)
src/lib/db.ts          postgres client + Drizzle instance (prepare:false for pooling)
src/lib/phases.ts      the transition guard table + phase copy
src/lib/events.ts      appendEvent + eventsFor — the visibility filter lives here
src/lib/describe.ts    event → human sentence (client-safe, no db import)
src/lib/queries.ts     token resolution + every filtered read
src/lib/actions.ts     the phase machine, voting, resolutions, overrides
src/app/host/[token]/  host console
src/app/play/[token]/  player console
src/app/api/state/     polling endpoint (5s; no websockets needed)
```

### Schema changes

`src/lib/schema.ts` is the source of truth. Edit it, then:

```bash
npm run db:generate   # writes a new drizzle/NNNN_*.sql
npm run db:migrate    # applies it
```

Never hand-edit a migration that has already been applied anywhere. `npm run
db:studio` opens Drizzle Studio against the current database if you want to
poke at rows.

### The rule that matters

Visibility is filtered **server-side, in the query**. The tempting shortcut —
ship the full roster including `role` and hide it in the component — is how this
dies on day two, because you are running it in an office full of developers and
at least one of them will open the network tab. Same for votes: the API refuses
to return the tally until `phase` is `REVEAL` or later, checked against the
database and not against a flag the client sends.

If you extend this, that's the invariant to protect. Everything else is CRUD.

## Notes for running it

Don't play. Host has to be neutral — you hold every role and the shield.

Two or three round tables a week beats daily; daily burns people out inside a
week and suspicion never gets time to build.

Dead players are the problem this app can't solve. Give them a job — running and
scoring the missions works — and make the rule absolute: no discussing, no
hinting, no reacting.

Keep the pot real. A team lunch budget, a pooled contribution, winner picks the
next outing. If it's imaginary, missions become homework and people stop showing
up.
