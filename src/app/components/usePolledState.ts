"use client";

import type { GameState } from "@/lib/queries";
import { useLiveState } from "./useLiveState";

/**
 * The console dashboards. Named for how it used to work; it now takes a live
 * stream and only falls back to polling when one cannot be opened.
 */
export function usePolledState(token: string, as: "host" | "player", initial: GameState) {
  return useLiveState<GameState>(
    `/api/stream?t=${token}&as=${as}`,
    `/api/state?t=${token}&as=${as}`,
    initial,
  );
}
