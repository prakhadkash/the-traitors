/**
 * Discord app credentials. All four come from the Discord Developer Portal.
 * Only the public key is needed to *verify* inbound interactions; the bot
 * token is needed to send anything back out (channel posts, DMs).
 */
export const discordConfig = {
  appId: process.env.DISCORD_APP_ID ?? "",
  publicKey: process.env.DISCORD_PUBLIC_KEY ?? "",
  botToken: process.env.DISCORD_BOT_TOKEN ?? "",
  // Optional: scope command registration to one test guild for instant updates.
  guildId: process.env.DISCORD_GUILD_ID ?? "",
  // OAuth2 (host login). appId doubles as the OAuth client id.
  clientSecret: process.env.DISCORD_CLIENT_SECRET ?? "",
  appUrl: appUrl(),
};

/**
 * Public origin, no trailing slash. APP_URL wins so the OAuth redirect URI is
 * whatever was registered in the Discord portal. On Vercel it falls back to
 * the project's stable production domain — never VERCEL_URL, which changes per
 * deployment and would never match a registered redirect.
 */
function appUrl() {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : "";
}

export function assertBotToken() {
  if (!discordConfig.botToken) {
    throw new Error("DISCORD_BOT_TOKEN is not set — the bot cannot send messages.");
  }
}

export const DISCORD_API = "https://discord.com/api/v10";
