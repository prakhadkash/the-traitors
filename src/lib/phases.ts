import type { Phase } from "./types";

/**
 * The only legal moves. Every transition is host-triggered — nothing advances
 * on a timer, because you will always want to hold a phase open while two
 * people are still arguing by the coffee machine.
 */
export const LEGAL_TRANSITIONS: Record<Phase, Phase[]> = {
  LOBBY: ["MISSION"],
  MISSION: ["DISCUSSION"],
  DISCUSSION: ["ROUND_TABLE"],
  ROUND_TABLE: ["REVEAL"],
  REVEAL: ["NIGHT", "ENDGAME", "FINISHED"],
  NIGHT: ["MISSION", "ENDGAME", "FINISHED"],
  ENDGAME: ["FINISHED"],
  FINISHED: [],
};

/** Everything a legal move depends on. Deliberately not the whole game row. */
export type Standing = { phase: Phase; round_no: number };

/**
 * Round one has nothing to discuss. Nobody has been murdered, no tally has
 * been read out, and the only shared fact is who turned up — so a discussion
 * held there is twenty minutes of people saying they have a good feeling
 * about each other. The first mission goes straight to the round table, and
 * discussion earns its place from round two, once there is a body to argue
 * about.
 */
export function legalMoves(at: Standing): Phase[] {
  if (at.phase === "MISSION" && at.round_no <= 1) return ["ROUND_TABLE"];
  return LEGAL_TRANSITIONS[at.phase];
}

export function canAdvance(at: Standing, to: Phase) {
  return legalMoves(at).includes(to);
}

/** The next phase in the ordinary loop, ignoring win conditions. */
export function nextPhase(at: Standing): Phase | null {
  return legalMoves(at)[0] ?? null;
}

/**
 * The phases a given round actually walks through, for the "phase n of m"
 * counter. Round one is a phase shorter than the rest.
 */
export function roundLoop(round_no: number): Phase[] {
  const loop: Phase[] = ["MISSION", "DISCUSSION", "ROUND_TABLE", "REVEAL", "NIGHT"];
  return round_no <= 1 ? loop.filter((p) => p !== "DISCUSSION") : loop;
}

type PhaseCopy = { label: string; host: string; player: string };

export const PHASE_COPY: Record<Phase, PhaseCopy> = {
  LOBBY: {
    label: "Before the game",
    host: "Add every player, then assign roles. Roles are randomised — you don't pick.",
    player: "You're in. Roles haven't been dealt yet.",
  },
  MISSION: {
    label: "Mission",
    host: "Run the task, record what it added to the pot, and award the shield.",
    player: "Turn up for the task. The pot only grows if enough of you do.",
  },
  DISCUSSION: {
    label: "Discussion",
    host: "Nothing to do here. Let it run as long as it's still producing arguments.",
    player: "Talk to people. Compare stories. The app has nothing for you right now.",
  },
  ROUND_TABLE: {
    label: "Round table",
    host: "Waiting on votes. Nobody can see the tally, including you on screen share.",
    player: "Cast your vote. It locks once submitted and stays hidden until the reveal.",
  },
  REVEAL: {
    label: "Reveal",
    host: "Read the tally out loud, then reveal the banished player's true role.",
    player: "The votes are in.",
  },
  NIGHT: {
    label: "Night",
    host: "Waiting on the traitors to choose. Confirm to resolve against any shield.",
    player: "Go home. You'll find out in the morning.",
  },
  ENDGAME: {
    label: "Endgame",
    host: "Four left. Run the greed vote: end the game, or banish once more.",
    player: "Four of you left. End it and split the pot, or banish one more time.",
  },
  FINISHED: {
    label: "Finished",
    host: "That's the game.",
    player: "That's the game.",
  },
};
