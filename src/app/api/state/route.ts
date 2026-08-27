import { NextResponse } from "next/server";
import { gameState, hostViewer, playerViewer } from "@/lib/queries";
import { isGameOwner } from "@/lib/auth/session";
import { devOpen } from "@/lib/dev";

export const dynamic = "force-dynamic";

/**
 * Polling endpoint. Skip websockets — this game changes state maybe five
 * times a day, and a 5s poll costs nothing at office scale.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("t");
  const as = url.searchParams.get("as");
  if (!token) return NextResponse.json({ error: "Missing token." }, { status: 400 });

  const found = as === "host" ? await hostViewer(token) : await playerViewer(token);
  if (!found) return NextResponse.json({ error: "Unknown link." }, { status: 404 });

  // Host state is owner-only; the token alone no longer grants it. Player state
  // stays token-authenticated — players never sign in.
  if (as === "host" && !devOpen(found.game) && !(await isGameOwner(found.game))) {
    return NextResponse.json({ error: "Not your game." }, { status: 403 });
  }

  const state = await gameState(found.viewer, found.game);
  return NextResponse.json(state, { headers: { "cache-control": "no-store" } });
}
