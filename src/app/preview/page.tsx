import type { Metadata } from "next";
import { PreviewStage } from "./PreviewStage";

export const dynamic = "force-dynamic";

/**
 * Nothing here touches a game, so nothing here needs a session. It is also
 * not worth anyone finding by accident.
 */
export const metadata: Metadata = {
  title: "The Traitors · Table preview",
  robots: { index: false, follow: false },
};

/**
 * The 3D screen, driven by hand. Every player on it is invented, which is the
 * point: you can look at the table and the gallery — and walk the whole game
 * through them — without running a game, signing in, or touching the database.
 */
export default function PreviewPage() {
  return <PreviewStage />;
}
