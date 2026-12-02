// Answer audit: does each situation's full-credit answer actually play at least as well as the others?
// Every situation is staged in every project that has it (as the Daily Mission stages it), on a few
// different seeds, and each answer is played forward over the same futures. An answer that earns less
// credit but launches on time noticeably more often than the best answer is an inversion: the mission
// result card and the end-of-run debrief would then teach the wrong lesson. sim.js is unchanged.
// Escalating "keeps the project safe" by design (framework doc, Escalation), so an escalation answer may
// match the full answer on time; it is an inversion only when it moves launch odds as much as the mission
// card notices (ODDS_MATTER, 10 points). Any other lower-credit answer is an inversion at 5 points.
import * as S from './sim.js';
import * as M from './moves.js';
import { stage, ODDS_MATTER } from './mission.js';
import { readTheBoard } from './montecarlo.js';
import { makeRng } from './rng.js';

export const STAGINGS = 3;     // seeds a situation is staged on per project
export const RUNS = 60;        // futures per answer per staging
export const INVERSION = 0.05; // a lower-credit answer this much more often on time is an inversion
export const ESCALATION_INVERSION = ODDS_MATTER; // the same for an escalation answer
export const ESCALATION_TIERS = ['escalate', 'escalate_plan'];
const credit = (c) => c.credit ?? S.TIER_CREDIT[c.tier];

// Play `runs` futures from a state as a steady PM (as mission.onTimeOdds does, same futures for the same
// seed): share on time, and the mean scorecard parts that don't depend on credit.
export function playForward(state, { runs = RUNS, seed = 'audit' } = {}) {
  const out = { onTime: 0, scope: 0, quality: 0, team: 0, faculty: 0 };
  for (let i = 0; i < runs; i++) {
    const g = structuredClone(state);
    g.rngState = makeRng(`${seed}:${i}`).state;
    let guard = 0;
    while (!g.over && guard++ < 80) {
      const ev = S.currentEvent(g);
      if (ev) S.chooseOption(g, S.bestChoice(ev).id);
      readTheBoard(g);
      M.endWeek(g);
    }
    if (g.result.launchedOnTime) out.onTime++;
    for (const k of ['scope', 'quality', 'team', 'faculty']) out[k] += g.result.scores[k];
  }
  for (const k of Object.keys(out)) out[k] /= runs;
  return out;
}

// Per answer: on-time odds averaged over the stagings that reached the situation. null when it never stages.
export function auditPair({ world, project, deck, event, stagings = STAGINGS, runs = RUNS }) {
  const games = [];
  for (let k = 0; k < stagings; k++) {
    const g = stage({ world, project, deck, event, seed: `audit:${event.id}:${k}` });
    if (g) games.push(g);
  }
  if (!games.length) return null;
  const answers = [...event.choices].sort((a, b) => credit(b) - credit(a)).map((c) => {
    const sum = { onTime: 0, scope: 0, quality: 0, team: 0, faculty: 0 };
    for (const g of games) {
      const s = structuredClone(g);
      S.chooseOption(s, c.id);
      const f = playForward(s, { runs });
      for (const k of Object.keys(sum)) sum[k] += f[k] / games.length;
    }
    return { id: c.id, tier: c.tier, credit: credit(c), ...sum };
  });
  const best = answers[0];
  const bar = (a) => (ESCALATION_TIERS.includes(a.tier) ? ESCALATION_INVERSION : INVERSION);
  const inversions = answers.slice(1).filter((a) => a.credit < best.credit && a.onTime - best.onTime >= bar(a) - 1e-9)
    .map((a) => ({ id: a.id, tier: a.tier, by: a.onTime - best.onTime }));
  return { project: project.id, event: event.id, weeks: games.map((g) => g.week), answers, inversions };
}

export function auditDeck({ world, projects, deck, stagings = STAGINGS, runs = RUNS, only = null }) {
  const rows = [];
  for (const project of projects) {
    for (const event of deck.events) {
      if (only && !only.includes(event.id)) continue;
      if (event.projects && !event.projects.includes(project.id)) continue;
      const r = auditPair({ world, project, deck, event, stagings, runs });
      if (r) rows.push(r);
    }
  }
  return rows;
}

// Static check: answer effects that name a task the project doesn't have, on projects where the situation
// can fire (its trigger's tasks exist). sim.js skips those effects, so the answer silently costs less there.
export function droppedEffects({ projects, deck }) {
  const out = [];
  for (const project of projects) {
    const has = new Set(project.tasks.map((t) => t.id));
    for (const event of deck.events) {
      if (event.projects && !event.projects.includes(project.id)) continue;
      if (Object.values(event.trigger?.requires ?? {}).some((id) => !has.has(id))) continue;
      for (const c of event.choices) {
        const lost = c.effects.filter((fx) => fx.task && !has.has(fx.task));
        if (lost.length) out.push({ project: project.id, event: event.id, choice: c.id, lost: lost.map((fx) => `${fx.type}:${fx.task}`), all: lost.length === c.effects.length });
      }
    }
  }
  return out;
}
