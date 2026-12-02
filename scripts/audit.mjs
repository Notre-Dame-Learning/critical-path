// Answer audit report: for every situation staged in every project, each answer's on-time odds averaged
// over a few stagings, and the inversions (a lower-credit answer on time 5+ points more often than the
// best; 10+ for an escalation), then answer effects a project skips. Prints only the inversions unless --all.
//   npm run audit                     (add -- --all, --runs 30, --stagings 6, --only id1,id2)
import fs from 'node:fs';
import { auditDeck, droppedEffects, STAGINGS, RUNS } from '../engine/audit.js';

const root = new URL('../', import.meta.url);
const load = (p) => JSON.parse(fs.readFileSync(new URL(p, root)));
const world = load('content/world.json');
const deck = load('content/scenarios/core-deck.json');
const projects = load('content/projects.json').projects.map((id) => load(`content/projects/${id}.json`));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const runs = Number(arg('--runs') ?? RUNS);
const stagings = Number(arg('--stagings') ?? STAGINGS);
const only = arg('--only')?.split(',') ?? null;
const all = process.argv.includes('--all');
const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);

const t0 = Date.now();
const rows = auditDeck({ world, projects, deck, stagings, runs, only });
let flagged = 0;
for (const r of rows) {
  if (!all && !r.inversions.length) continue;
  if (r.inversions.length) flagged++;
  const answers = r.answers.map((a) => `${a.id} ${a.credit} ${pct(a.onTime)} t${Math.round(a.faculty)} m${Math.round(a.team)} q${Math.round(a.quality)}`).join(' | ');
  console.log(`${r.inversions.length ? '!!' : '  '} ${r.project.padEnd(28)} ${r.event.padEnd(24)} wk ${r.weeks.join(',').padEnd(8)} ${answers}`);
}
if (all) flagged = rows.filter((r) => r.inversions.length).length;
console.log(`\n${rows.length} situation/project pairs staged; ${flagged} with an inversion (a lower-credit answer on time 5+ points more often than the best; 10+ for an escalation).`);
const dropped = droppedEffects({ projects, deck }).filter((d) => !only || only.includes(d.event));
if (dropped.length) {
  console.log(`\nEffects skipped because the project lacks the task (${dropped.length}):`);
  for (const d of dropped) console.log(`  ${d.project.padEnd(28)} ${d.event.padEnd(24)} ${d.choice.padEnd(24)} ${d.lost.join(', ')}${d.all ? '  (all of its effects)' : ''}`);
}
console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s`);
