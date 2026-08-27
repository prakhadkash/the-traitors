import { notFound, redirect } from "next/navigation";
import { hostViewer, tableState } from "@/lib/queries";
import { isGameOwner, readSession } from "@/lib/auth/session";
import { devOpen } from "@/lib/dev";
import { TableStage } from "./TableStage";

export const dynamic = "force-dynamic";

/**
 * The room's screen. Same door as the console — signed-in owner only — but a
 * different payload and a different job: one thing, large, from ten feet away.
 */
export default async function TablePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await hostViewer(token);
  if (!found) notFound();
  if (!devOpen(found.game)) {
    if (!(await readSession())) redirect("/");
    if (!(await isGameOwner(found.game))) redirect("/");
  }

  return <TableStage token={token} initial={await tableState(found.game)} />;
}
