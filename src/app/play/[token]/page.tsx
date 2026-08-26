import { notFound, redirect } from "next/navigation";
import { gameState, playerViewer } from "@/lib/queries";
import { readSession, isSeatOwner } from "@/lib/auth/session";
import { PlayerConsole } from "./PlayerConsole";

export const dynamic = "force-dynamic";

export default async function PlayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await playerViewer(token);
  if (!found) notFound();

  // The play link is not a bearer credential: only the Discord account that
  // holds this seat may open it. Not signed in -> sign in and return here.
  // Test-mode games skip this so one tester can drive every seat by link.
  if (found.viewer.kind === "player" && !found.game.test_mode) {
    if (!(await readSession())) redirect(`/api/auth/discord/login?next=/play/${token}`);
    if (!(await isSeatOwner(found.viewer.player))) redirect("/");
  }

  const state = await gameState(found.viewer, found.game);
  return <PlayerConsole token={token} initial={state} />;
}
