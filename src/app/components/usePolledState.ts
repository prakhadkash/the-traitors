"use client";

import { useEffect, useState } from "react";
import type { GameState } from "@/lib/queries";

export function usePolledState(token: string, as: "host" | "player", initial: GameState) {
  const [state, setState] = useState(initial);

  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const res = await fetch(`/api/state?t=${token}&as=${as}`, { cache: "no-store" });
        if (res.ok && live) setState(await res.json());
      } catch {
        // Offline for a moment is fine. Keep showing the last good state.
      }
    };
    const id = setInterval(tick, 5000);
    return () => { live = false; clearInterval(id); };
  }, [token, as]);

  return [state, setState] as const;
}
