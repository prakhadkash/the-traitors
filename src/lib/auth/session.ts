import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { cookies } from "next/headers";

/**
 * Host sessions are a single signed cookie — no session table. The payload is
 * the Discord identity we got at login; the signature is HMAC-SHA256 over it
 * with SESSION_SECRET, so the cookie can't be forged client-side. Same no-dep
 * approach as the Discord interaction verifier.
 */
export const SESSION_COOKIE = "traitors_session";
export const STATE_COOKIE = "traitors_oauth_state";
export const NEXT_COOKIE = "traitors_oauth_next";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export type Session = { discord_user_id: string; username: string; avatar: string | null };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set.");
  return s;
}

function sign(data: string) {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

function serialize(payload: Session): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

function deserialize(token: string): Session | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
  } catch {
    return null;
  }
}

/** Current host, or null. Safe to call from Server Components and actions. */
export async function readSession(): Promise<Session | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  return raw ? deserialize(raw) : null;
}

/** Throw if not signed in. Use to guard host-only server actions. */
export async function requireHostSession(): Promise<Session> {
  const s = await readSession();
  if (!s) throw new Error("You must sign in with Discord first.");
  return s;
}

/** True if the current session owns this game. Null owner is owned by nobody. */
export async function isGameOwner(game: { host_discord_id: string | null }): Promise<boolean> {
  const s = await readSession();
  return !!s && game.host_discord_id === s.discord_user_id;
}

/** Throw unless the current session owns this game — the web host guard. */
export async function assertGameOwner(game: { host_discord_id: string | null }): Promise<void> {
  const s = await readSession();
  if (!s) throw new Error("Sign in with Discord to manage this game.");
  if (game.host_discord_id !== s.discord_user_id) throw new Error("This isn't your game.");
}

/** True if the current session is the Discord account that holds this seat. */
export async function isSeatOwner(player: { discord_user_id: string | null }): Promise<boolean> {
  const s = await readSession();
  return !!s && !!player.discord_user_id && player.discord_user_id === s.discord_user_id;
}

/** Throw unless the current session holds this seat — the web player guard. */
export async function assertSeatOwner(player: { discord_user_id: string | null }): Promise<void> {
  const s = await readSession();
  if (!s) throw new Error("Sign in with Discord to play.");
  if (!player.discord_user_id || player.discord_user_id !== s.discord_user_id) {
    throw new Error("This isn't your seat.");
  }
}

/** Write the session cookie. Only valid in a Route Handler or Server Action. */
export async function setSession(payload: Session) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, serialize(payload), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: MAX_AGE,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

/* ------------------------------ OAuth state ----------------------------- */

export function newState() {
  return randomBytes(16).toString("base64url");
}

export async function setStateCookie(state: string) {
  const jar = await cookies();
  jar.set(STATE_COOKIE, state, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600,
  });
}

export async function takeStateCookie(): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(STATE_COOKIE)?.value ?? null;
  jar.delete(STATE_COOKIE);
  return v;
}

export async function setNextCookie(next: string) {
  const jar = await cookies();
  jar.set(NEXT_COOKIE, next, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600,
  });
}

export async function takeNextCookie(): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(NEXT_COOKIE)?.value ?? null;
  jar.delete(NEXT_COOKIE);
  return v;
}
