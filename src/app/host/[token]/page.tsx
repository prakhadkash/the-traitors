import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { gameState, hostViewer } from "@/lib/queries";
import { isGameOwner, readSession } from "@/lib/auth/session";
import { devOpen } from "@/lib/dev";
import { HostConsole } from "./HostConsole";

export const dynamic = "force-dynamic";

export default async function HostPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await hostViewer(token);
  if (!found) notFound();

  // The host link is not a bearer credential any more: only the signed-in owner
  // may open the console. Not signed in -> sign in; wrong account -> their own home.
  // A sandbox game on a development build is the one exception, so the harness
  // can drive a whole game without six Discord accounts.
  if (!devOpen(found.game)) {
    if (!(await readSession())) redirect("/");
    if (!(await isGameOwner(found.game))) redirect("/");
  }

  const state = await gameState(found.viewer, found.game);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";

  return <HostConsole token={token} initial={state} origin={`${proto}://${host}`} />;
}
