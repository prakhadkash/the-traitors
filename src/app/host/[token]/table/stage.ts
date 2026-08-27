import type { Phase, Status } from "@/lib/types";

/**
 * The 3D scene borrows the CSS palette by hand: three.js wants sRGB hex, and
 * globals.css is authored in oklch. These are the same colours, converted once
 * — gold is the shield and the living flame, crimson is murder, slate is night.
 */
export const HUE = {
  bg: "#1a1210",
  wood: "#3a2a22",
  woodDark: "#241a15",
  rim: "#5a4130",
  gold: "#d9a441",
  goldHot: "#ffd98a",
  crimson: "#a33223",
  slate: "#8fa2c4",
  parchment: "#f0e0c4",
  ash: "#6b5c52",
  /* The two cloths. Darker than the colours they stand for: a shroud is lit by
     the same one lamp as everything else, and a bright sheet would out-shout
     the faces still on the wall. */
  shroudRed: "#7d2519",
  shroudAsh: "#726255",
} as const;

/** Seats sit on a ring that grows with the table, so twelve never crowd five. */
export function ringRadius(count: number) {
  return Math.max(3.1, 0.58 * Math.max(count, 5));
}

/**
 * Seat 0 is at the far side and the table runs clockwise from there — the same
 * order the console lists them in, so the host can read one and point at the
 * other.
 */
export function seatAngle(index: number, count: number) {
  return -Math.PI / 2 + (index / Math.max(count, 1)) * Math.PI * 2;
}

export function seatPosition(index: number, count: number): [number, number, number] {
  const a = seatAngle(index, count);
  const r = ringRadius(count);
  return [Math.cos(a) * r, 0, Math.sin(a) * r];
}

/**
 * How brightly a seat burns. This is the whole language of the screen: a
 * living player is a flame, a vote cast is a flame that steadies, and death
 * is a flame that goes out. Nothing here knows what a role is.
 */
export function flameTarget(
  seat: { status: Status; has_voted: boolean },
  phase: Phase,
): number {
  if (seat.status !== "ALIVE") return 0;
  switch (phase) {
    // The tense one. An unvoted seat gutters; casting steadies it. The room
    // can see who is still deciding without anyone learning what they chose.
    case "ROUND_TABLE": return seat.has_voted ? 1 : 0.2;
    case "NIGHT": return 0.24;
    case "LOBBY": return 0.66;
    case "FINISHED": return 1;
    default: return 0.82;
  }
}

/**
 * Light, colour and framing per phase. The room should know the phase from the
 * door. `lift` scales how far back the camera sits; `look` raises the point it
 * aims at, which drops the table down the frame — the phases that put a vote
 * tally on screen need that headroom so the panel never lands on a name.
 *
 * Both are multiples of the ring radius, never absolute distances. A five-seat
 * table and a twelve-seat one then project to the same size on the wall, and
 * the name plates land in the same band of the screen either way.
 */
export const MOOD: Record<Phase, {
  ambient: number; key: number; keyHue: string;
  fogNear: number; fogFar: number; lift: number; look: number;
}> = {
  LOBBY:       { ambient: 0.34, key: 0.85, keyHue: HUE.gold,    fogNear: 16, fogFar: 40, lift: 1,    look: 0.335 },
  MISSION:     { ambient: 0.40, key: 1.15, keyHue: HUE.gold,    fogNear: 18, fogFar: 44, lift: 1,    look: 0.335 },
  DISCUSSION:  { ambient: 0.30, key: 0.90, keyHue: HUE.gold,    fogNear: 15, fogFar: 38, lift: 1,    look: 0.335 },
  ROUND_TABLE: { ambient: 0.16, key: 0.55, keyHue: HUE.gold,    fogNear: 11, fogFar: 30, lift: 0.97, look: 0.335 },
  REVEAL:      { ambient: 0.22, key: 1.30, keyHue: HUE.crimson, fogNear: 12, fogFar: 32, lift: 1.02, look: 0.6 },
  NIGHT:       { ambient: 0.09, key: 0.34, keyHue: HUE.slate,   fogNear: 9,  fogFar: 26, lift: 1.04, look: 0.335 },
  ENDGAME:     { ambient: 0.30, key: 1.20, keyHue: HUE.gold,    fogNear: 14, fogFar: 34, lift: 1.02, look: 0.6 },
  FINISHED:    { ambient: 0.46, key: 1.35, keyHue: HUE.gold,    fogNear: 20, fogFar: 48, lift: 1.04, look: 0.6 },
};

/* ------------------------------------------------------------------ *
 * Rooms. The house is the phase machine: nobody navigates it. The game
 * moves the camera, so the host still touches nothing while a room of
 * people watches. Every room is a real job — a room with no job is just
 * walls, and walls are the one thing nobody needs to see from ten feet.
 * ------------------------------------------------------------------ */

export type RoomName = "table" | "gallery" | "vault";

/**
 * Which room each phase happens in. The gallery is the morning after: the
 * night has been and gone, and you find out who did not come down. It is
 * also where the game ends, with every fate on one wall.
 */
export const PHASE_ROOM: Record<Phase, RoomName> = {
  LOBBY: "table",
  MISSION: "vault",
  DISCUSSION: "table",
  ROUND_TABLE: "table",
  REVEAL: "table",
  NIGHT: "table",
  ENDGAME: "gallery",
  FINISHED: "gallery",
};

/**
 * Rooms are far enough apart that the fog swallows whatever is between
 * them. Moving the camera from one to the other costs nothing and reads
 * as a walk down a dark corridor, which is the transition we wanted.
 */
export const ROOM_ORIGIN: Record<RoomName, [number, number, number]> = {
  table: [0, 0, 0],
  gallery: [140, 0, 0],
  vault: [-140, 0, 0],
};

/**
 * A mission phase is two beats, not one: first the room learns who did not
 * come down to breakfast, then it goes and earns. So the screen lands in the
 * gallery when the phase turns and walks to the vault once that has landed.
 * Arriving at a mission already in progress goes straight to the vault —
 * there is no news to break to a room that has already heard it.
 */
export const MISSION_GALLERY_MS = 25_000;

/** The vault, authored around a single plinth with the pot piled on it. */
export const VAULT = {
  plinth: 2.15,
  /** Sets how fast the pile fills; see coinCount. */
  potScale: 3500,
  maxCoins: 64,
  coin: 0.3,
} as const;

/**
 * Where a coin sits on the pile. Sunflower packing — each coin a golden angle
 * round from the last — so the pile grows evenly and a coin never moves once
 * it has landed, however many arrive after it.
 */
export function coinSpot(index: number, total: number): [number, number, number] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const spread = Math.sqrt((index + 0.5) / Math.max(total, 1));
  const radius = spread * (VAULT.plinth - VAULT.coin * 1.2);
  const angle = index * golden;
  // Coins crowd toward the middle, so the middle of the pile stands highest.
  const height = 0.06 + (1 - spread) * (1 - spread) * 0.55;
  return [Math.cos(angle) * radius, height, Math.sin(angle) * radius];
}

/**
 * How many coins a pot is worth on the plinth.
 *
 * Not one coin per fixed sum: that either buries a big pot under a cap or
 * leaves a small one looking like nothing. This approaches the full pile
 * without ever reaching it, so the pile always grows when the pot does — a
 * payout is visible whether the game is on its first mission or its last —
 * while the exact figure stays where it belongs, written underneath.
 */
export function coinCount(pot: number) {
  if (pot <= 0) return 0;
  return Math.max(1, Math.round(VAULT.maxCoins * (1 - Math.exp(-pot / VAULT.potScale))));
}

/** The gallery is authored at a fixed radius; frames scale to the cast. */
export const GALLERY = {
  radius: 12,
  eye: 2.4,
  frameY: 2.5,
  /** Aim above the frames so they hang in the lower half, not the middle. */
  aim: 3.05,
} as const;

/** Frames fan across the view, never past its edge, however many are hung. */
export function frameSpread(count: number) {
  return Math.min(0.95, 0.09 * count + 0.2);
}

export function frameWidth(count: number) {
  return (frameSpread(count) * GALLERY.radius) / (Math.max(count, 1) * 1.15);
}

export function frameAngle(index: number, count: number) {
  const spread = frameSpread(count);
  const t = count > 1 ? index / (count - 1) - 0.5 : 0;
  return -Math.PI / 2 + spread * t;
}
