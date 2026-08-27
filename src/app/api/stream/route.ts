import { changeToken, gameState, hostViewer, playerViewer, tableState } from "@/lib/queries";
import { isGameOwner } from "@/lib/auth/session";
import { devOpen } from "@/lib/dev";
import type { Game, Viewer } from "@/lib/types";

export const dynamic = "force-dynamic";
/** Vercel cuts the function here; EventSource reconnects on its own. */
export const maxDuration = 300;

/** How often the server looks for a change. The client is told the moment it finds one. */
const WATCH_MS = 1000;
/** Proxies drop a silent connection; a comment line keeps it open. */
const BEAT_MS = 20_000;

/**
 * Live game state, pushed.
 *
 * Not a database push: the deploy runs against a pooled Postgres connection,
 * and LISTEN/NOTIFY does not survive a transaction-mode pooler. So the server
 * holds the connection and watches the event log — one tiny query a second,
 * shared by every screen on that game — and sends a payload only when the log
 * has actually moved. The client stops polling either way.
 *
 * Falling back is the client's job: /api/state and /api/table still work, and
 * the hook returns to them if the stream cannot be opened.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("t");
  const as = url.searchParams.get("as");
  if (!token) return new Response("Missing token.", { status: 400 });
  if (as !== "host" && as !== "player" && as !== "table") {
    return new Response("Unknown viewer.", { status: 400 });
  }

  const found = as === "player" ? await playerViewer(token) : await hostViewer(token);
  if (!found) return new Response("Unknown link.", { status: 404 });

  // The host console and the projected table are both owner-only; the token in
  // the URL has not been a credential on its own since sign-in landed.
  if (as !== "player" && !devOpen(found.game) && !(await isGameOwner(found.game))) {
    return new Response("Not your game.", { status: 403 });
  }

  const gameId = found.game.id;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (payload: unknown) => {
        if (!open) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const close = () => {
        if (!open) return;
        open = false;
        clearInterval(watch);
        clearInterval(beat);
        try {
          controller.close();
        } catch {
          // Already closed by the runtime. Nothing to do.
        }
      };

      req.signal.addEventListener("abort", close);

      let seen = "";
      const push = async () => {
        if (!open) return;
        try {
          const now = await changeToken(gameId);
          if (now === seen) return;
          seen = now;
          // Re-resolve every time. The rows read when the connection opened are
          // a snapshot of a game that has since moved — which is the only
          // reason anyone is being sent anything — and a player's own row can
          // change under them too, when they are murdered or banished.
          const fresh = as === "player" ? await playerViewer(token) : await hostViewer(token);
          if (!fresh) return close();
          send(await payloadFor(as, fresh.viewer, fresh.game));
        } catch {
          // A blip on one tick is not worth tearing the screen down. The next
          // tick tries again, and the client still holds the last good state.
        }
      };

      const watch = setInterval(push, WATCH_MS);
      // A named event, not a bare comment: the client can hear this one, and
      // uses it to tell "nothing has happened yet" apart from "this stream is
      // dead and nobody told me".
      const beat = setInterval(() => {
        if (open) controller.enqueue(encoder.encode("event: ping\ndata: {}\n\n"));
      }, BEAT_MS);

      await push();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      // Nginx-style proxies buffer streamed bodies unless told not to.
      "x-accel-buffering": "no",
    },
  });
}

/**
 * The same payloads the polling routes return, chosen the same way. The table
 * view keeps its own, which is the one that carries no roles.
 */
function payloadFor(as: "host" | "player" | "table", viewer: Viewer, game: Game) {
  return as === "table" ? tableState(game) : gameState(viewer, game);
}
