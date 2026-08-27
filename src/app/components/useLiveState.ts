"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** How long to give the stream before deciding it is never going to open. */
const OPEN_GRACE_MS = 6000;
/** No message and no keep-alive for this long means the stream is gone. */
const SILENCE_MS = 55_000;
const POLL_MS = 5000;

/**
 * State that arrives the moment it changes, with the old poll behind it.
 *
 * The stream is the normal path: the server holds the connection and sends a
 * payload when the game actually moves. If it cannot be opened, or opens and
 * later dies for good, this falls back to the polling endpoint that was here
 * before — the screen keeps working, just a few seconds behind, and never
 * needs a reload to catch up.
 *
 * `refresh` is for the moment right after you change something yourself: the
 * server actions return no state, so without it a host who adds a player
 * waits for the next push to see them.
 */
export function useLiveState<T>(streamUrl: string, pollUrl: string, initial: T) {
  const [state, setState] = useState(initial);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(pollUrl, { cache: "no-store" });
      if (res.ok && alive.current) setState(await res.json());
    } catch {
      // The stream or the next poll will catch up.
    }
  }, [pollUrl]);

  useEffect(() => {
    alive.current = true;
    let source: EventSource | null = null;
    let pollId: ReturnType<typeof setInterval> | null = null;
    let graceId: ReturnType<typeof setTimeout> | null = null;
    let silenceId: ReturnType<typeof setTimeout> | null = null;
    let streamed = false;

    const poll = async () => {
      try {
        const res = await fetch(pollUrl, { cache: "no-store" });
        if (res.ok && alive.current) setState(await res.json());
      } catch {
        // Offline for a moment is fine. Keep showing the last good state.
      }
    };

    const fallBack = () => {
      if (!alive.current || pollId) return;
      if (silenceId) clearTimeout(silenceId);
      source?.close();
      source = null;
      pollId = setInterval(poll, POLL_MS);
      void poll();
    };

    // Any traffic at all — a payload or a keep-alive — proves the stream is
    // still there. Silence for longer than the server's keep-alive means it
    // is not, however healthy the connection claims to look.
    const heard = () => {
      if (silenceId) clearTimeout(silenceId);
      silenceId = setTimeout(fallBack, SILENCE_MS);
    };

    if (typeof EventSource === "undefined") {
      fallBack();
    } else {
      source = new EventSource(streamUrl);
      heard();
      source.onmessage = (event) => {
        if (!alive.current) return;
        streamed = true;
        heard();
        try {
          setState(JSON.parse(event.data) as T);
        } catch {
          // A truncated frame is not worth a blank screen.
        }
      };
      source.addEventListener("ping", heard);
      // EventSource reconnects by itself on a dropped connection — including
      // the one the platform forces when a function hits its time limit — and
      // only reaches CLOSED when it has given up for good. Fall back then,
      // whether or not it ever managed to deliver anything.
      source.onerror = () => {
        if (source?.readyState === EventSource.CLOSED) fallBack();
      };
      graceId = setTimeout(() => {
        if (!streamed) fallBack();
      }, OPEN_GRACE_MS);
    }

    return () => {
      alive.current = false;
      source?.close();
      if (pollId) clearInterval(pollId);
      if (graceId) clearTimeout(graceId);
      if (silenceId) clearTimeout(silenceId);
    };
  }, [streamUrl, pollUrl]);

  return [state, setState, refresh] as const;
}
