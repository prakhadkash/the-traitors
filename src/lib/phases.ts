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

export function canAdvance(from: Phase, to: Phase) {
  return LEGAL_TRANSITIONS[from].includes(to);
}

/** The next phase in the ordinary loop, ignoring win conditions. */
export function nextPhase(from: Phase): Phase | null {
  return LEGAL_TRANSITIONS[from][0] ?? null;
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
