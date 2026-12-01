import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../engine/plan.js';
import { plantFlaw, buildRound, flawApplies, flawFor, validateRound, scoreCritique, CATEGORIES, SEVERITIES, TEXT_FIELDS } from '../engine/critique.js';

const dir = new URL('../content/', import.meta.url);
const load = (p) => JSON.parse(fs.readFileSync(new URL(p, dir)));
const world = load('world.json');
const projects = load('projects.json').projects.map((id) => load(`projects/${id}.json`));
const byProject = Object.fromEntries(projects.map((p) => [p.id, p]));
const flaws = fs.readdirSync(new URL('flaws/', dir)).filter((f) => f.endsWith('.json')).map((f) => load(`flaws/${f}`));
const flawsById = Object.fromEntries(flaws.map((f) => [f.id, f]));
const samples = load('critique-samples.json').rounds;
const failing = (plan, project) => P.runChecks(plan, project, world).filter((c) => c.status === 'fail').map((c) => c.id);

test('eight flaw files, one per editor check, with complete fields', () => {
  assert.equal(flaws.length, 8);
  assert.deepEqual(flaws.map((f) => f.check).sort(), P.CHECKS.map((c) => c.id).sort());
  for (const f of flaws) {
    assert.ok(CATEGORIES.includes(f.category), f.id);
    assert.ok(SEVERITIES.includes(f.severity), f.id);
    assert.ok(['Coordinator', 'PM', 'Senior PM'].includes(f.min_rank), f.id);
    for (const k of ['title', 'skill_track', 'concept', 'explanation', 'sop_ref', 'sim_effect']) assert.ok(f[k], `${f.id}.${k}`);
    assert.ok(f.accepted_fixes.length >= 2 && f.partial_fixes.length >= 2, f.id);
    assert.equal(P.CHECKS.find((c) => c.id === f.check).flaw, f.id, `${f.id} mirrors its check`);
  }
});

test('every plant fails exactly its own check on every baseline it applies to, and leaves the baseline untouched', () => {
  let planted = 0;
  for (const project of projects) {
    const base = load(`plans/${project.id}.json`);
    const before = JSON.stringify(base);
    for (const f of flaws.filter((x) => flawApplies(x, project))) {
      const { plan, targets } = plantFlaw(base, f, project);
      assert.deepEqual(P.blockers(plan, project), [], `${project.id} ${f.id} blockers`);
      assert.deepEqual(failing(plan, project), [f.check], `${project.id} ${f.id}`);
      assert.ok(targets.length > 0, `${project.id} ${f.id} targets`);
      planted++;
    }
    assert.equal(JSON.stringify(base), before);
  }
  // 8 each on Intro, the documentary and Global Health; 7 on Rescue (no single point of failure);
  // 7 on Teaching with AI and the Stats refresh (no squeezed reviews); 6 on the accessibility sprint (neither)
  assert.equal(planted, 51);
  assert.throws(() => plantFlaw(load('plans/rescue-sustainable-business.json'), flawsById.single_point_of_failure, byProject['rescue-sustainable-business']));
  assert.throws(() => plantFlaw(load('plans/a11y-sprint-ochem.json'), flawsById.review_squeezed, byProject['a11y-sprint-ochem']));
});

test('a flaw whose plant lands on other tasks carries words for that project, and they read like the plant', () => {
  for (const f of flaws) {
    for (const [pid, words] of Object.entries(f.text_by_project ?? {})) {
      const project = byProject[pid];
      assert.ok(project && flawApplies(f, project), `${f.id}: ${pid}`);
      for (const k of Object.keys(words)) assert.ok(TEXT_FIELDS.includes(k), `${f.id} ${pid}: ${k}`);
      const local = flawFor(f, project);
      assert.ok(local.accepted_fixes.length >= 2 && local.partial_fixes.length >= 2, `${f.id} ${pid}`);
      // A plant moved off the default tasks gets its own title, unless the title names no task.
      const plant = f.plant_by_project?.[pid];
      if (plant && f.id !== 'no_buffer') assert.notEqual(local.title, f.title, `${f.id} ${pid} needs its own title`);
    }
    // Every plant that names a task other than the default's has words for its project.
    for (const pid of Object.keys(f.plant_by_project ?? {})) {
      const tasksOf = (p) => [p.task, p.with, p.from, p.to, p.anchor, ...(p.tasks ?? [])].filter(Boolean).sort().join();
      if (tasksOf(f.plant_by_project[pid]) !== tasksOf(f.plant) && f.id !== 'no_buffer' && pid !== 'rescue-sustainable-business') assert.ok(f.text_by_project?.[pid]?.title, `${f.id} ${pid}`);
    }
  }
  const qaFirst = buildRound({ id: 't', rank: 'Coordinator', flaws: ['missing_dependency'], key: {} }, flawsById, load('plans/a11y-sprint-ochem.json'), byProject['a11y-sprint-ochem']);
  assert.equal(qaFirst.flaws[0].title, 'QA before the captions are done');
  assert.deepEqual(qaFirst.flaws[0].targets, ['qa', 'captions', 'link:captions>qa']);
  // Untouched elsewhere: Intro keeps the file's own words, and the file itself is unchanged.
  assert.equal(flawFor(flawsById.missing_dependency, byProject['intro-psych-online']), flawsById.missing_dependency);
  assert.equal(flawsById.missing_dependency.title, 'Shoot before script review');
});

test('sample rounds: three per project (Coordinator 2, PM 3, Senior PM 4 flaws); each fails exactly its planted checks with no shared targets', () => {
  assert.equal(new Set(samples.map((s) => s.id)).size, samples.length, 'round ids are unique');
  for (const project of projects) {
    const mine = samples.filter((s) => s.project === project.id);
    assert.deepEqual(mine.map((s) => [s.rank, s.flaws.length]), [['Coordinator', 2], ['PM', 3], ['Senior PM', 4]], project.id);
  }
  assert.equal(samples.length, projects.length * 3);
  for (const s of samples) {
    const project = byProject[s.project];
    const base = load(`plans/${project.id}.json`);
    const round = buildRound(s, flawsById, base, project);
    assert.deepEqual(validateRound(round), [], s.id);
    assert.deepEqual(P.blockers(round.plan, project), [], `${s.id} blockers`);
    assert.deepEqual(failing(round.plan, project).sort(), round.flaws.map((f) => f.check).sort(), s.id);
    for (const f of round.flaws) assert.ok(P.CHECKS.find((c) => c.id === f.check), f.id);
    for (const f of s.flaws) {
      assert.ok(flawApplies(flawsById[f], project), `${s.id}: ${f} doesn't plant on ${project.id}`);
      assert.ok(flawsById[f].min_rank === 'Coordinator' || ['PM', 'Senior PM'].indexOf(s.rank) >= ['PM', 'Senior PM'].indexOf(flawsById[f].min_rank), `${s.id}: ${f} is above rank`);
      assert.ok(s.key[f]?.where && s.key[f]?.fix, `${s.id}: answer key for ${f}`);
    }
    assert.deepEqual(Object.keys(s.key).sort(), [...s.flaws].sort(), `${s.id}: a key entry per flaw and no others`);
    // Decoys sit on things a player can flag on this project, and say why they are fine.
    assert.ok(s.decoys.length >= 2, `${s.id}: decoys`);
    const roles = new Set(project.tasks.map((t) => t.owner));
    for (const d of s.decoys) {
      assert.ok(d.why.length > 20, `${s.id}: decoy why`);
      for (const t of d.targets) {
        const [kind, rest] = t.includes(':') ? [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)] : ['task', t];
        if (kind === 'task') assert.ok(project.tasks.some((x) => x.id === t) || t === 'gate', `${s.id}: decoy ${t}`);
        else if (kind === 'load' || kind === 'backup') assert.ok(roles.has(rest), `${s.id}: decoy ${t}`);
        else if (kind === 'risk') assert.ok(base.risks.some((r) => r.id === rest), `${s.id}: decoy ${t}`);
        else assert.fail(`${s.id}: decoy target ${t}`);
      }
    }
  }
});

test('a perfect review of a planted round scores 100 and the flawed plan does worse on the engine', () => {
  const s = samples.find((x) => x.rank === 'Coordinator' && x.project === 'intro-psych-online');
  const project = byProject[s.project];
  const base = load(`plans/${project.id}.json`);
  const round = buildRound(s, flawsById, base, project);
  const flags = round.flaws.map((f) => ({ target: f.targets[0], category: f.category, severity: f.severity, fix: 'accepted' }));
  assert.equal(scoreCritique(round, { flags, verdict: 'send_back' }).score, 100);
  const decoyFlag = { target: round.decoys[0].targets[0], category: 'parallelism', severity: 'low', fix: 'none' };
  assert.ok(scoreCritique(round, { flags: [...flags, decoyFlag], verdict: 'send_back' }).score < 100);
  const ctx = { world, project, deck: load('scenarios/core-deck.json') };
  const odds = (plan) => P.onTimeOdds(plan, ctx, { runs: 150, seed: 'cr' }).share;
  assert.ok(odds(round.plan) < odds(base) - 0.1, 'the planted plan loses on-time odds');
});
