import { after, NextResponse } from "next/server";
import { verifyInteraction } from "@/lib/discord/verify";
import { editInteractionResponse } from "@/lib/discord/rest";
import { handleInteraction, type Interaction } from "@/lib/discord/interactions";

export const dynamic = "force-dynamic";
// The `after()` work — action layer plus fan-out DMs — keeps billing the
// function after the 3s ack is flushed. Give it room beyond the ack budget.
export const maxDuration = 60;

const PING = 1;
const PONG = 1;
const DEFERRED_EPHEMERAL = { type: 5, data: { flags: 64 } };

/**
 * The single Discord entry point. Every slash command and button press lands
 * here. Discord demands a reply within 3s, so we ack immediately with a
 * deferred ephemeral and finish the real work in `after()` — the action layer
 * plus the fan-out DMs can take longer than the ack budget allows.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const ok = verifyInteraction(
    raw,
    req.headers.get("x-signature-ed25519"),
    req.headers.get("x-signature-timestamp"),
  );
  if (!ok) return new NextResponse("invalid request signature", { status: 401 });

  const interaction = JSON.parse(raw) as Interaction;

  // Discord's health check.
  if (interaction.type === PING) return NextResponse.json({ type: PONG });

  // Ack now; do the work after the response is flushed.
  after(async () => {
    try {
      const reply = await handleInteraction(interaction);
      await editInteractionResponse(interaction.token, reply.content, reply.components);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      await editInteractionResponse(interaction.token, `⚠️ ${msg}`);
    }
  });

  return NextResponse.json(DEFERRED_EPHEMERAL);
}
