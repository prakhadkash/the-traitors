import { and, asc, eq, sql } from "drizzle-orm";
import { client, db } from "@/lib/db";
import { players as playersTable, rounds, votes } from "@/lib/schema";
import {
  addPlayer, advancePhase, assignRoles, castVote, createGame,
  recordMission, submitMurder,
} from "@/lib/actions";
import { gameState, hostViewer, playerViewer } from "@/lib/queries";
import type { Player } from "@/lib/types";

const ok = (c: boolean, m: string) => {
  console.log(`${c ? "  PASS" : "  FAIL"}  ${m}`);
  if (!c) process.exitCode = 1;
};
const head = (s: string) => console.log(`\n${s}`);

const NAMES = ["Asha", "Bikash", "Chetan", "Dipa", "Eshan", "Fiona", "Gita", "Hari"];

async function main() {
  head("Setup");
  const { hostToken } = await createGame("Test floor");
  for (const n of NAMES) await addPlayer(hostToken, n, true);
  await assignRoles(hostToken, 2, true);

  let g = (await hostViewer(hostToken))!.game;
  ok(g.phase === "MISSION" && g.round_no === 1, "roles dealt, round 1 open in MISSION");

  const players = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.game_id, g.id))
    .orderBy(asc(playersTable.seat_no));
  const traitors = players.filter((p) => p.role === "TRAITOR");
  const faithful = players.filter((p) => p.role === "FAITHFUL");
  ok(traitors.length === 2, `exactly 2 traitors dealt (${traitors.map(t => t.display_name)})`);

  head("Secrecy: a faithful player's view");
  {
    const f = faithful[0];
    const v = (await playerViewer(f.token))!;
    const st = await gameState(v.viewer, v.game);
    const leaked = st.roster.filter((p) => p.id !== f.id && p.role !== undefined);
    ok(leaked.length === 0, "no other player's role is present in the payload");
    ok(st.roster.every((p) => !p.is_traitor_ally), "no ally flags for a faithful");
    ok(st.host === null, "no host block");
  }

  head("Secrecy: a traitor's view");
  {
    const v = (await playerViewer(traitors[0].token))!;
    const st = await gameState(v.viewer, v.game);
    const allies = st.roster.filter((p) => p.is_traitor_ally);
    ok(allies.length === 1 && allies[0].id === traitors[1].id, "sees exactly their co-traitor");
    const leaked = st.roster.filter((p) => p.id !== traitors[0].id && p.role !== undefined);
    ok(leaked.length === 0, "still no raw roles on the wire");
  }

  head("Mission and shield");
  const shielded = faithful[0];
  await recordMission(hostToken, { title: "Scavenger hunt", potDelta: 500, shieldTo: shielded.id }, true);
  g = (await hostViewer(hostToken))!.game;
  ok(g.pot === 500, "pot grew to 500");
  {
    const v = (await playerViewer(shielded.token))!;
    const st = await gameState(v.viewer, v.game);
    ok(st.timeline.some((e) => e.type === "SHIELD_AWARDED_TO"), "holder is told privately");
    const other = (await playerViewer(faithful[1].token))!;
    const ost = await gameState(other.viewer, other.game);
    ok(ost.timeline.some((e) => e.type === "SHIELD_AWARDED"), "group is told a shield exists");
    ok(!ost.timeline.some((e) => e.type === "SHIELD_AWARDED_TO"), "group is not told who holds it");
  }

  head("Round one has no discussion");
  {
    let threw = false;
    await advancePhase(hostToken, "DISCUSSION", undefined, true).catch(() => { threw = true; });
    ok(threw, "round one refuses a discussion phase");
  }

  head("Round table: votes stay sealed");
  await advancePhase(hostToken, "ROUND_TABLE", undefined, true);
  const scapegoat = faithful[3];
  for (const p of players) {
    if (p.id !== scapegoat.id) await castVote(p.token, scapegoat.id, true);
  }
  {
    const v = (await playerViewer(faithful[1].token))!;
    const st = await gameState(v.viewer, v.game);
    ok(st.tally === null, "tally refused to a player during ROUND_TABLE");
    ok(st.my_vote === scapegoat.id, "own vote is readable back");
    const hv = (await hostViewer(hostToken))!;
    const hst = await gameState(hv.viewer, hv.game);
    ok(hst.tally === null, "tally refused to the host during ROUND_TABLE too");
    ok(hst.roster.filter((p) => p.has_voted === false).length === 1, "host sees who hasn't voted");
  }

  head("Illegal moves are rejected");
  await castVote(faithful[1].token, traitors[0].id, true).catch(() => {});
  {
    const [row] = await db
      .select({ target_id: votes.target_id })
      .from(votes)
      .innerJoin(rounds, eq(rounds.id, votes.round_id))
      .where(
        and(
          eq(rounds.game_id, g.id),
          eq(rounds.number, 1),
          eq(votes.voter_id, faithful[1].id),
        ),
      );
    ok(row.target_id === scapegoat.id, "a locked vote cannot be changed");
  }
  let threw = false;
  await advancePhase(hostToken, "NIGHT", undefined, true).catch(() => { threw = true; });
  ok(threw, "ROUND_TABLE cannot skip straight to NIGHT");

  head("Reveal");
  await advancePhase(hostToken, "REVEAL", undefined, true);
  {
    const v = (await playerViewer(faithful[1].token))!;
    const st = await gameState(v.viewer, v.game);
    ok(st.tally !== null, "tally opens to players at REVEAL");
    const b = st.timeline.find((e) => e.type === "BANISHED");
    ok(b?.payload.name === scapegoat.display_name, "banished player named publicly");
    ok(b?.payload.role === "FAITHFUL", "their true role is revealed");
  }

  head("Night: murder blocked by the shield");
  await advancePhase(hostToken, "NIGHT", undefined, true);
  await submitMurder(traitors[0].token, shielded.id, true);
  await advancePhase(hostToken, "MISSION", undefined, true);
  {
    const v = (await playerViewer(shielded.token))!;
    const st = await gameState(v.viewer, v.game);
    ok(st.me!.status === "ALIVE", "shielded player survived");
    ok(!st.timeline.some((e) => e.type === "MURDER_ATTEMPTED"),
       "target never learns they were targeted");
    ok(st.timeline.some((e) => e.type === "NO_DEATH"), "they only see that nobody died");

    const tv = (await playerViewer(traitors[0].token))!;
    const tst = await gameState(tv.viewer, tv.game);
    ok(tst.timeline.some((e) => e.type === "MURDER_ATTEMPTED"), "traitors know they tried");
    ok(!tst.timeline.some((e) => e.type === "MURDER_BLOCKED"), "traitors are not told why it failed");

    const hv = (await hostViewer(hostToken))!;
    const hst = await gameState(hv.viewer, hv.game);
    ok(hst.timeline.some((e) => e.type === "MURDER_BLOCKED"), "host sees the shield blocked it");
  }
  g = (await hostViewer(hostToken))!.game;
  ok(g.round_no === 2 && g.phase === "MISSION", "round 2 opened");

  head("Night: an unshielded murder lands");
  await advancePhase(hostToken, "DISCUSSION", undefined, true);
  await advancePhase(hostToken, "ROUND_TABLE", undefined, true);
  const alive = await db
    .select()
    .from(playersTable)
    .where(and(eq(playersTable.game_id, g.id), eq(playersTable.status, "ALIVE")))
    .orderBy(asc(playersTable.seat_no));
  const target2 = alive.find((p) => p.role === "FAITHFUL" && p.id !== shielded.id)!;
  for (const p of alive) if (p.id !== target2.id) await castVote(p.token, target2.id, true);
  await advancePhase(hostToken, "REVEAL", undefined, true);
  await advancePhase(hostToken, "NIGHT", undefined, true);
  const victim = alive.find((p) => p.role === "FAITHFUL" && p.id !== target2.id)!;
  await submitMurder(traitors[1].token, victim.id, true);
  await advancePhase(hostToken, "MISSION", undefined, true);
  {
    const [p] = await db.select().from(playersTable).where(eq(playersTable.id, victim.id));
    ok(p.status === "MURDERED", `${victim.display_name} was murdered`);
  }

  head("Win condition");
  g = (await hostViewer(hostToken))!.game;
  const c = await db
    .select({
      t: sql<number>`count(*) filter (where ${playersTable.role} = 'TRAITOR' and ${playersTable.status} = 'ALIVE')::int`,
      f: sql<number>`count(*) filter (where ${playersTable.role} = 'FAITHFUL' and ${playersTable.status} = 'ALIVE')::int`,
    })
    .from(playersTable)
    .where(eq(playersTable.game_id, g.id));
  console.log(`  (${c[0].t} traitors vs ${c[0].f} faithful, phase ${g.phase})`);
  ok(c[0].t < c[0].f ? g.phase !== "FINISHED" : g.phase === "FINISHED",
     "game ends exactly when traitors can no longer be outvoted");

  head(process.exitCode ? "FAILURES ABOVE" : "All checks passed");
  await client.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
