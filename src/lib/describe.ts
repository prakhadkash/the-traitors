import { PHASE_COPY } from "./phases";
import type { GameEvent, Phase } from "./types";

/**
 * Human-readable lines for the timeline. Keep the tone flat and factual.
 * `selfView` renders private lines in the second person for the one player the
 * line belongs to; every other surface (host log, Discord DM) names them.
 */
export function describeEvent(e: GameEvent, opts?: { selfView?: boolean }): string {
  const p = e.payload as Record<string, string | number>;
  switch (e.type) {
    case "GAME_CREATED":     return "Game created.";
    case "ROLES_ASSIGNED":   return `Roles dealt to ${p.count} players.`;
    case "PHASE_ADVANCED":
      return `Phase moved to ${PHASE_COPY[p.to as Phase]?.label ?? p.to}.`;
    case "MISSION_BRIEFED":  return `Mission: ${p.title} — ${p.brief}`;
    case "MISSION_BRIEFED_TRAITORS":
                             return `Traitors' orders for ${p.title}: ${p.brief}`;
    case "MISSION_COMPLETED":
      return `Mission "${p.title}" added ${p.pot_delta} to the pot.`;
    case "SHIELD_AWARDED":   return "A shield was won.";
    case "SHIELD_AWARDED_TO":
      return opts?.selfView
        ? "You won the shield. It protects you tonight."
        : `${p.name ?? "A player"} won the shield — protected tonight.`;
    case "PLAYER_JOINED":    return `${p.name} joined the lobby.`;
    case "VOTE_CAST":        return `${p.voter} voted.`;
    case "VOTES_LOCKED":     return "Voting closed.";
    case "BANISHED":         return `${p.name} was banished. They were a ${p.role}.`;
    case "TIE_BROKEN":       return `Tied vote — the host broke it.`;
    case "MURDER_SUBMITTED": return `Traitors chose ${p.name}.`;
    case "MURDER_ATTEMPTED": return `The murder of ${p.name} was attempted.`;
    case "MURDER_BLOCKED":   return `${p.name} was shielded. The murder failed.`;
    case "MURDERED":         return `${p.name} was murdered.`;
    case "NO_DEATH":         return "Nobody was murdered last night.";
    case "RECRUITED":        return `${p.name} was recruited by the traitors.`;
    case "WITHDRAWN":        return `${p.name} withdrew from the game.`;
    case "HOST_OVERRIDE":    return `Host override: ${p.detail}`;
    case "GAME_ENDED":       return `Game over — ${p.outcome}.`;
    default:                 return e.type.toLowerCase().replace(/_/g, " ");
  }
}
