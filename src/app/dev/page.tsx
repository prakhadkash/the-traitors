import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DEV_HARNESS } from "@/lib/dev";
import { devListGames } from "@/lib/dev-actions";
import { DevPanel } from "./DevPanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The Traitors · Dev harness",
  robots: { index: false, follow: false },
};

/**
 * Drive a whole game from one screen.
 *
 * Unreachable on a deployed build. `DEV_HARNESS` is decided when the bundle is
 * compiled, so this renders a 404 in production; the route chunk still ships,
 * which is why every action behind it refuses for itself as well rather than
 * trusting this guard alone.
 */
export default async function DevPage() {
  if (!DEV_HARNESS) notFound();
  return <DevPanel games={await devListGames()} />;
}
