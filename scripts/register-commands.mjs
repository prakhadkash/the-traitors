/**
 * Register the slash commands with Discord.
 *
 *   node --env-file=.env.local scripts/register-commands.mjs
 *
 * With DISCORD_GUILD_ID set, commands register to that one guild and appear
 * instantly (use during development). Without it, they register globally and
 * can take up to an hour to propagate.
 */
import "./load-env.mjs";

const APP_ID = process.env.DISCORD_APP_ID;
const TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD = process.env.DISCORD_GUILD_ID;
if (!APP_ID || !TOKEN) {
  console.error("Set DISCORD_APP_ID and DISCORD_BOT_TOKEN.");
  process.exit(1);
}

const STRING = 3, INTEGER = 4, BOOLEAN = 5, USER = 6;
const PHASES = ["MISSION", "DISCUSSION", "ROUND_TABLE", "REVEAL", "NIGHT", "ENDGAME", "FINISHED"];

const commands = [
  { name: "newgame", description: "Host: create a game in this channel",
    options: [{ name: "name", description: "Name for the game", type: STRING, required: true }] },
  { name: "addplayer", description: "Host: add a seat",
    options: [{ name: "name", description: "Player's name", type: STRING, required: true }] },
  { name: "link", description: "Host: map a seat to a Discord user",
    options: [
      { name: "seat", description: "Seat number", type: INTEGER, required: true },
      { name: "user", description: "Discord user", type: USER, required: true },
    ] },
  { name: "deal", description: "Host: assign roles and start",
    options: [{ name: "test", description: "Test mode: allow unlinked seats, skip their DMs", type: BOOLEAN, required: false }] },
  { name: "roles", description: "Host: reveal every player's role (for solo testing)" },
  { name: "simvote", description: "Host (test): cast a seat's round-table vote",
    options: [
      { name: "seat", description: "Voting seat number", type: INTEGER, required: true },
      { name: "target", description: "Target seat number", type: INTEGER, required: true },
    ] },
  { name: "simmurder", description: "Host (test): submit a traitor seat's night target",
    options: [
      { name: "seat", description: "Traitor seat number", type: INTEGER, required: true },
      { name: "target", description: "Target seat number", type: INTEGER, required: true },
    ] },
  { name: "mission", description: "Host: record a mission result",
    options: [
      { name: "title", description: "Mission title", type: STRING, required: true },
      { name: "pot", description: "Amount added to the pot", type: INTEGER, required: true },
      { name: "shield", description: "Player who won the shield", type: USER, required: false },
    ] },
  { name: "advance", description: "Host: move to the next phase",
    options: [
      { name: "to", description: "Target phase (default: next)", type: STRING, required: false,
        choices: PHASES.map((p) => ({ name: p, value: p })) },
      { name: "tiebreak", description: "On a tied vote, who goes", type: USER, required: false },
    ] },
  { name: "withdraw", description: "Host: withdraw a player",
    options: [{ name: "user", description: "Player to withdraw", type: USER, required: true }] },
  { name: "me", description: "Show your secret role" },
  { name: "vote", description: "Cast your round-table vote" },
  { name: "murder", description: "Traitors: choose tonight's target" },
  { name: "state", description: "Show the current game state" },
];

const base = `https://discord.com/api/v10/applications/${APP_ID}`;
const url = GUILD ? `${base}/guilds/${GUILD}/commands` : `${base}/commands`;

const res = await fetch(url, {
  method: "PUT",
  headers: { authorization: `Bot ${TOKEN}`, "content-type": "application/json" },
  body: JSON.stringify(commands),
});

if (!res.ok) {
  console.error(`Failed: ${res.status}`, await res.text());
  process.exit(1);
}
console.log(`Registered ${commands.length} commands ${GUILD ? `to guild ${GUILD}` : "globally"}.`);
