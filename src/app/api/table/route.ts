import { NextResponse } from "next/server";
import { hostViewer, tableState } from "@/lib/queries";
import { isGameOwner } from "@/lib/auth/session";
import { devOpen } from "@/lib/dev";

export const dynamic = "force-dynamic";

/**
 * Polling endpoint for the projected table view. Owner-only, exactly like the
 * host console: the screen lives in the room, but the browser holding it is
 * still the host's. The payload it returns carries no roles — see tableState().
 */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("t");
  if (!token) return NextResponse.json({ error: "Missing token." }, { status: 400 });

  const found = await hostViewer(token);
  if (!found) return NextResponse.json({ error: "Unknown link." }, { status: 404 });
  if (!devOpen(found.game) && !(await isGameOwner(found.game))) {
    return NextResponse.json({ error: "Not your game." }, { status: 403 });
  }

  const state = await tableState(found.game);
  return NextResponse.json(state, { headers: { "cache-control": "no-store" } });
}
