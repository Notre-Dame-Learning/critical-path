import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as A from '../engine/audit.js';

const load = (p) => JSON.parse(fs.readFileSync(new URL(`../content/${p}`, import.meta.url)));
const world = load('world.json');
const deck = load('scenarios/core-deck.json');
const projects = load('projects.json').projects.map((id) => load(`projects/${id}.json`));
const project = (id) => projects.find((p) => p.id === id);
const event = (id) => deck.events.find((e) => e.id === id);

// The pairs where a lower-credit answer used to launch on time 5-40 points more often than the best answer
// (Dec 2 audit), checked at the audit's own settings (3 stagings, 60 futures per answer).
const FIXED = [
  ['intro-psych-online', 'style-rejected'], ['intro-psych-online', 'calendar-not-blocked'], ['intro-psych-online', 'lower-third-typo'],
  ['rescue-sustainable-business', 'captions-missing'], ['rescue-sustainable-business', 'publisher-tool'],
  ['teaching-ai-microcourse', 'interactive-request'], ['teaching-ai-microcourse', 'split-the-build'], ['teaching-ai-microcourse', 'ai-tool-updated'],
  ['stats-refresh-sprint', 'faculty-overwhelmed'], ['stats-refresh-sprint', 'quiz-bank-mismatch'], ['stats-refresh-sprint', 'last-term-feedback'], ['stats-refresh-sprint', 'copyright-snag'],
];

test('the best answer plays at least as well as the others where it used to lose', () => {
  for (const [p, e] of FIXED) {
    const r = A.auditPair({ world, project: project(p), deck, event: event(e) });
    assert.ok(r, `${p} ${e} stages`);
    assert.deepEqual(r.inversions, [], `${p} ${e}: ${r.answers.map((a) => `${a.id} ${Math.round(a.onTime * 100)}%`).join(', ')}`);
  }
});

test('an inversion is 5 points for most answers and 10 for an escalation, which keeps the project safe by design', () => {
  assert.equal(A.INVERSION, 0.05);
  assert.equal(A.ESCALATION_INVERSION, 0.1);
  const r = A.auditPair({ world, project: project('a11y-sprint-ochem'), deck, event: event('audit-found-more'), stagings: 2, runs: 40 });
  const best = r.answers[0];
  const esc = r.answers.find((a) => a.id === 'second-captioner');
  assert.equal(esc.tier, 'escalate_plan');
  assert.ok(esc.onTime - best.onTime < 0.1, `escalation ${esc.onTime} vs best ${best.onTime}`);
  assert.ok(!r.inversions.some((i) => i.id === 'second-captioner'));
});

test('answers carry the costs their outcome text describes', () => {
  const fx = (e, c) => event(e).choices.find((x) => x.id === c).effects;
  // "The director approves nothing until the style changes": the redo still comes.
  assert.ok(fx('style-rejected', 'push-back').some((f) => f.type === 'addEffort' && f.task === 'animations' && f.value >= 8));
  // "{Fsub} goes quiet": the faculty partner slows down.
  assert.ok(fx('faculty-overwhelmed', 'hold-firm').some((f) => f.type === 'responsiveness' && f.value < 0));
  // "{faculty} has to rework the module".
  assert.ok(fx('copyright-snag', 'drop-content').some((f) => f.type === 'addEffort' && f.task === 'content' && f.value > 0));
  // A custom interactive costs build time on every project, including those with no animation task.
  for (const p of ['teaching-ai-microcourse', 'stats-refresh-sprint']) {
    const has = new Set(project(p).tasks.map((t) => t.id));
    assert.ok(fx('interactive-request', 'build-it').some((f) => f.type === 'addEffort' && has.has(f.task) && f.value >= 4), p);
  }
});

test('dropped effects: listed per project, and every answer that can fire keeps at least one effect, but one known case', () => {
  const dropped = A.droppedEffects({ projects, deck });
  assert.ok(dropped.every((d) => d.lost.length > 0));
  // No staged answer loses all of its effects except no-agenda on the accessibility sprint, which has no
  // course map: every answer there skips the same task, so none gains on another.
  const staged = (d) => !(d.event === 'last-minute-change' && d.project === 'a11y-sprint-ochem') && d.event !== 'animate-before-final';
  assert.deepEqual(dropped.filter((d) => d.all && staged(d)).map((d) => `${d.project} ${d.event} ${d.choice}`), ['a11y-sprint-ochem no-agenda send-myself']);
});
