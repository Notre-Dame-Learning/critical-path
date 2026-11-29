// The first blind grading runs (Nov 29): each prompt went to a fresh Claude Sonnet agent that saw
// only that prompt, as an API call would. These tests keep the recorded replies scoring as they did,
// so a scorer change can't quietly move the result, and pin the prompt change the runs led to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../scripts/grade-testset.mjs';
import * as F from '../scripts/grade-fixes.mjs';
import * as S from '../engine/sim.js';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/grading/${f}`, import.meta.url)));

test('sentence counter: titles and decimals do not end a sentence', () => {
  assert.equal(T.sentences('You thanked Dr. Ward and held scope. That is the best move.'), 2);
  assert.equal(T.sentences('Credit of 0.5 is fair. Mr. Li agreed. Prof. Ward did too.'), 3);
  assert.equal(F.sentences('Ask Dr. Ward first. Then move the shoot.'), 2);
});

test('hard-mode run 1 (old prompt): grades right, feedback too long on 4 of 12', () => {
  const { items, names } = T.buildPrompts();
  const r = T.score(items, names, fixture('2026-11-29-hard-run1.json'));
  assert.equal(r.rows.filter((x) => x.inBand).length, 12);
  assert.equal(r.rows.filter((x) => x.closestOk).length, 12);
  assert.deepEqual(r.rows.filter((x) => x.sentences > 4).map((x) => x.id), ['G4', 'G6', 'G9', 'G12']);
  assert.equal(r.pass, false);
});

test('hard-mode run 2 (feedback capped at 70 words): all six checks pass', () => {
  const { items, names } = T.buildPrompts();
  const r = T.score(items, names, fixture('2026-11-29-hard-run2.json'));
  assert.equal(r.pass, true);
  assert.ok(r.rows.every((x) => x.sentences >= 2 && x.sentences <= 4));
});

test('critique fixes run 1: 17 of 17 exact, passes', () => {
  const r = F.score(F.buildPrompts(), fixture('2026-11-29-fixes-run1.json'));
  assert.equal(r.pass, true);
});

test('gradingPrompt asks for short feedback and nothing extra', () => {
  const { items } = T.buildPrompts();
  assert.match(items[0].prompt, /under 70 words/);
  assert.match(items[0].prompt, /no extra tips or escalation notes/);
  assert.ok(S.gradingPrompt);
});
