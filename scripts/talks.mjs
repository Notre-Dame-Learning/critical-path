// What talking a situation through is worth: for each hard-mode conversation, 300 runs per project with
// best answers elsewhere, playing each outcome: agreed (rubric 8/10, concern uncovered), partial (6/10),
// escalated with options (6/10), unresolved (4/10) and refused (2/10). Prints on-time odds and the faculty
// trust / staff morale at launch, and flags a weaker outcome that launches on time 5+ points more often
// than agreeing (10+ for an escalation, which brings help by design), as npm run audit does for answers.
//   npm run talks             (-- --runs 100 for a quicker pass, -- --only <situation id> for one; exits 1 if
//                             anything is flagged; pairs that came up in fewer than 60 runs are shown, not judged)
import fs from 'node:fs';
import * as S from '../engine/sim.js';
import { createGameAt } from '../engine/difficulty.js';
import * as M from '../engine/moves.js';
import { readTheBoard } from '../engine/montecarlo.js';
import { applyVerdict } from '../engine/conversation.js';

const root = new URL('../', import.meta.url);
const load = (p) => JSON.parse(fs.readFileSync(new URL(p, root)));
const world = load('content/world.json');
const deck = load('content/scenarios/core-deck.json');
const convs = load('content/conversations.json');
const projects = load('content/projects.json').projects.map((id) => load(`content/projects/${id}.json`));
const i = process.argv.indexOf('--runs');
const runs = i > 0 ? Number(process.argv[i + 1]) : 300;
const o = process.argv.indexOf('--only');
const only = o > 0 ? process.argv[o + 1] : null;
const MIN_MET = 60; // fewer runs than this where the situation came up is too few to judge

const rubric = (n) => ({ curiosity: Math.min(2, n), clarity: Math.min(2, Math.max(0, n - 2)), options_and_tradeoffs: Math.min(2, Math.max(0, n - 4)), bad_news_early: Math.min(2, Math.max(0, n - 6)), respect_and_tone: Math.min(2, Math.max(0, n - 8)) });
const v = (outcome, n, revealed = false) => ({ outcome, rubric: rubric(n), hidden_concern_revealed: revealed, commitments: [] });
const VERDICTS = {
  agreed: { outcome: 'agreed', rubric: { curiosity: 2, clarity: 2, options_and_tradeoffs: 2, bad_news_early: 1, respect_and_tone: 1 }, hidden_concern_revealed: true, commitments: [] },
  partial: v('partial', 6),
  escalated: v('escalated', 6),
  unresolved: v('unresolved', 4),
  refused: v('refused', 2),
};
const MARGIN = { partial: 5, escalated: 10, unresolved: 5, refused: 5 };

function play(project, conv, verdict, seed) {
  const g = createGameAt(S, { world, project, deck, seed, mode: 'hard' });
  let met = false;
  while (!g.over) {
    const ev = S.currentEvent(g);
    if (ev?.id === conv.eventId) { applyVerdict(g, conv, verdict, [{ from: 'player', text: '…' }]); met = true; }
    else if (ev) S.chooseOption(g, S.bestChoice(ev).id);
    readTheBoard(g);
    M.endWeek(g);
  }
  return { met, onTime: g.result.launchedOnTime, meter: conv.meter === 'trust' ? g.team.faculty.trust : conv.meter === 'morale' ? g.team[conv.talkTo].morale : null };
}

console.log(`Hard-mode conversations: on time by outcome, ${runs} runs per project (best answers elsewhere)\n`);
console.log(`${'situation'.padEnd(22)} ${'project'.padEnd(28)} came up   ${Object.keys(VERDICTS).map((k) => k.padStart(10)).join('')}   meter agreed / refused`);
const flags = [];
for (const conv of convs.conversations.filter((c) => !only || c.eventId === only)) {
  const ev = deck.events.find((e) => e.id === conv.eventId);
  for (const project of projects) {
    if (ev.projects && !ev.projects.includes(project.id)) continue;
    if (!Object.values(ev.trigger?.requires ?? {}).every((t) => project.tasks.some((x) => x.id === t))) continue;
    const out = {};
    for (const [k, verdict] of Object.entries(VERDICTS)) {
      let met = 0, on = 0, meter = 0;
      for (let r = 0; r < runs; r++) { const x = play(project, conv, verdict, `talk:${r}`); if (x.met) { met++; if (x.onTime) on++; meter += x.meter ?? 0; } }
      out[k] = { met, on: met ? on / met : 0, meter: met ? meter / met : 0 };
    }
    if (!out.agreed.met) continue;
    const pct = (x) => `${Math.round(x * 100)}%`.padStart(10);
    const m = conv.meter ? `   ${conv.meter} ${Math.round(out.agreed.meter)} / ${Math.round(out.refused.meter)}` : '';
    console.log(`${conv.eventId.padEnd(22)} ${project.id.padEnd(28)} ${String(out.agreed.met).padStart(4)}/${runs} ${Object.keys(VERDICTS).map((k) => pct(out[k].on)).join('')}${m}`);
    if (out.agreed.met < MIN_MET) continue;
    for (const [k, gap] of Object.entries(MARGIN)) {
      const d = Math.round((out[k].on - out.agreed.on) * 100);
      if (d >= gap) flags.push(`${conv.eventId} on ${project.id}: ${k} ${Math.round(out[k].on * 100)}% vs agreed ${Math.round(out.agreed.on * 100)}% (+${d})`);
    }
  }
}
console.log(flags.length ? `\nFlagged (${flags.length}):\n${flags.map((f) => `  ${f}`).join('\n')}` : '\nNo weaker outcome launches on time more often than agreeing.');
if (flags.length) process.exitCode = 1;
