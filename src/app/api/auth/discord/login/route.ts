import { NextResponse } from "next/server";
import { discordConfig } from "@/lib/discord/config";
import { newState, setStateCookie, setNextCookie } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Kick off the Discord OAuth2 code flow. */
export async function GET(req: Request) {
  const state = newState();
  await setStateCookie(state);

  // Where to land after login. Only same-site relative paths, to block open redirects.
  const next = new URL(req.url).searchParams.get("next");
  if (next && next.startsWith("/") && !next.startsWith("//")) await setNextCookie(next);

  const params = new URLSearchParams({
    client_id: discordConfig.appId,
    redirect_uri: `${discordConfig.appUrl}/api/auth/discord/callback`,
    response_type: "code",
    // guilds.join lets us drop the player straight into the game's Discord
    // server after they authorize (needs the bot's Create Invite permission).
    scope: "identify guilds.join",
    state,
    prompt: "consent",
  });

  return NextResponse.redirect(`https://discord.com/oauth2/authorize?${params}`);
}
