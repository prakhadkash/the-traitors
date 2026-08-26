import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { discordConfig, DISCORD_API } from "@/lib/discord/config";
import { addGuildMember } from "@/lib/discord/rest";
import { gameByInvite } from "@/lib/queries";
import { setSession, takeStateCookie, takeNextCookie } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Discord redirects back here with ?code&state. Exchange, identify, sign in. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const home = `${discordConfig.appUrl || url.origin}/`;

  const expected = await takeStateCookie();
  if (!code || !state || !expected || state !== expected) {
    return NextResponse.redirect(`${home}?error=auth`);
  }

  try {
    // 1. code -> access token
    const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: discordConfig.appId,
        client_secret: discordConfig.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: `${discordConfig.appUrl}/api/auth/discord/callback`,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    // 2. who are you
    const meRes = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { authorization: `Bearer ${access_token}` },
    });
    if (!meRes.ok) throw new Error(`me ${meRes.status}`);
    const me = (await meRes.json()) as {
      id: string; username: string; global_name?: string | null; avatar: string | null;
    };
    const name = me.global_name || me.username;

    // 3. remember the host, then sign them in
    await db
      .insert(users)
      .values({ discord_user_id: me.id, username: name, avatar: me.avatar })
      .onConflictDoUpdate({
        target: users.discord_user_id,
        set: { username: name, avatar: me.avatar },
      });

    await setSession({ discord_user_id: me.id, username: name, avatar: me.avatar });
    const next = await takeNextCookie();

    // If they logged in to join a guild-bound game, drop them into its server.
    // Best-effort: a failure here (bot missing Create Invite, etc.) must not
    // block the login — they still get their seat, just not auto-added.
    const inviteMatch = next?.match(/^\/join\/([^/?#]+)/);
    if (inviteMatch) {
      try {
        const game = await gameByInvite(inviteMatch[1]);
        if (game?.guild_id) await addGuildMember(game.guild_id, me.id, access_token);
      } catch (e) {
        console.error("guild auto-join failed:", e);
      }
    }

    const dest = next && next.startsWith("/") && !next.startsWith("//")
      ? `${discordConfig.appUrl || url.origin}${next}`
      : home;
    return NextResponse.redirect(dest);
  } catch {
    return NextResponse.redirect(`${home}?error=auth`);
  }
}
