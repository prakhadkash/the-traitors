import { DISCORD_API, assertBotToken, discordConfig } from "./config";

/** Thin wrapper over the Discord REST API using the bot token. */
async function botFetch(path: string, init?: RequestInit) {
  assertBotToken();
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...init,
    headers: {
      authorization: `Bot ${discordConfig.botToken}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Discord ${init?.method ?? "GET"} ${path} -> ${res.status} ${body}`);
  }
  return res;
}

export async function postChannelMessage(channelId: string, content: string) {
  await botFetch(`/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content, allowed_mentions: { parse: ["users"] } }),
  });
}

/** Open (or reuse) a DM channel with a user, then send into it. */
export async function sendDirectMessage(userId: string, content: string) {
  const dm = await botFetch(`/users/@me/channels`, {
    method: "POST",
    body: JSON.stringify({ recipient_id: userId }),
  });
  const { id } = (await dm.json()) as { id: string };
  await postChannelMessage(id, content);
}

/**
 * Add a user to a guild using an OAuth token that carries the `guilds.join`
 * scope. The bot must have Create Invite permission in the guild. Returns 201
 * (added) or 204 (already a member) — both fine.
 */
export async function addGuildMember(guildId: string, userId: string, accessToken: string) {
  await botFetch(`/guilds/${guildId}/members/${userId}`, {
    method: "PUT",
    body: JSON.stringify({ access_token: accessToken }),
  });
}

/**
 * Replace a deferred interaction reply (the "Bot is thinking…" placeholder)
 * with the real content. Used after an action runs so the ephemeral ack the
 * user saw becomes the result.
 */
export async function editInteractionResponse(
  interactionToken: string,
  content: string,
  components?: unknown[],
) {
  await fetch(
    `${DISCORD_API}/webhooks/${discordConfig.appId}/${interactionToken}/messages/@original`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, components: components ?? [] }),
    },
  );
}
