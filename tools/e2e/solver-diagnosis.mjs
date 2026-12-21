import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scenario, assert, until, closeApp } from './context.mjs';

// A deliberately diverged run (recorded monitor evidence, no solver needed):
// Diagnose explains it, Derived retry previews a NEW study with a visible
// settings diff, and neither touches the original run or persists anything.
await scenario('solver-diagnosis', async c => {
  c.seed({ projectRoot: c.dir });
  const geometry = c.copy('cad/examples/STP/block.stp');
  let app = await c.launch(); let home = await c.page(app, 'home');
  await home.locator('#study-create:enabled').waitFor();
  await home.locator('#study-create').click();
  await home.locator('#workflow-input-source').fill(geometry);
  await home.locator('#workflow-input-name').fill('Diverging');
  await home.locator('#workflow-form [type=submit]').click();
  await home.locator('#workflow-form').waitFor({ state: 'hidden' });
  await closeApp(app);

  const projectFile = path.join(c.dir, '.kkss/project.json');
  const project = () => JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  const canonical = v => Array.isArray(v) ? v.map(canonical) : (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v);
  const fingerprint = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
  const p = project(); p.queue = { paused: true, tasks: [] };
  const study = p.studies[0]; p.activeStudyId = study.id; p.activeRunId = 'failed-run';
  const directory = '.kkss/runs/failed-run';
  const meshDir = path.join(c.dir, directory, 'input'); fs.mkdirSync(meshDir, { recursive: true });
  const mdpa = 'Begin Nodes\nEnd Nodes\n'; fs.writeFileSync(path.join(meshDir, 'beam.mdpa'), mdpa);
  const meshHash = createHash('sha256').update(mdpa).digest('hex');
  study.mesh = { kind: 'project', path: `${directory}/input/beam.mdpa`, revision: meshHash };
  study.meshSourceRevision = study.source.revision; study.meshOptionsRevision = fingerprint(study.meshing);
  study.caseSettings = { version: 1, problemtypeId: 'structural', values: { problem: { timeStep: 0.125, maxIteration: 10, lineSearch: false } }, assignments: [], materials: [] };
  const samples = [
    { iteration: 1, time: 0.125, converged: true, residual: 1e-6, nonlinearIteration: 3 },
    { iteration: 2, time: 0.25, converged: true, residual: 1e-5, nonlinearIteration: 5 },
    { iteration: 3, time: 0.375, converged: false, residual: 12, nonlinearIteration: 10, criterion: 'residual_criterion' },
  ];
  study.runs = [{ id: 'failed-run', studyId: study.id, sourceRevision: study.source.revision, meshRevision: meshHash, settings: study.caseSettings,
    directory, state: 'failed', artifacts: [], evidence: { version: 1, runId: 'failed-run', findings: [], mesh: {}, quantities: [], convergence: { adapter: 'kkss.structural-convergence', state: 'diverged', samples } } }];
  fs.writeFileSync(projectFile, JSON.stringify(p));
  const before = JSON.stringify(project().studies);

  app = await c.launch(); home = await c.page(app, 'home'); const form = home.locator('#workflow-form');
  const diagnose = home.locator('.variant-row button', { hasText: 'Diagnose' }).first();
  await diagnose.waitFor({ timeout: 60_000 });
  await diagnose.click();
  await until(async () => /"cause": "diverged"/.test(await home.locator('#run-review').textContent()), 'diagnosis shown', 60_000);
  const text = await home.locator('#run-review').textContent();
  assert.match(text, /"lastAccepted"[\s\S]*"step": 2/);
  assert.match(text, /"firstFailed"[\s\S]*"step": 3/);
  assert.match(text, /"hitIterationCap": true/);
  assert.match(text, /values\.problem\.timeStep/);

  await home.locator('.variant-row button', { hasText: 'Derived retry' }).first().click();
  await until(async () => /Preview a retry of run/.test(await form.textContent()), 'derived retry confirmation');
  await form.locator('[type=submit]').click();
  await until(async () => /Derived retry of run/.test(await form.textContent()) || !!(await home.locator('#workflow-form-error').textContent()), 'derived preview shown', 60_000);
  assert.equal(await home.locator('#workflow-form-error').textContent(), '');
  assert.match(await form.textContent(), /values\.problem\.timeStep: 0\.125 → 0\.0625/);
  assert.equal(JSON.stringify(project().studies), before, 'diagnosis and preview persist nothing and leave the original run untouched');
  await closeApp(app);
});
