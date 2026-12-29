import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scenario, assert, until, closeApp } from './context.mjs';

await scenario('home-workflows', async c => {
  c.seed({ projectRoot: c.dir });
  const geometry = c.copy('cad/examples/STP/block.stp');
  let app = await c.launch(); let home = await c.page(app, 'home');
  const errors = []; home.on('pageerror', error => errors.push(error.message));
  await home.locator('#study-create:enabled').waitFor();
  await home.locator('#study-create').click();
  let form = home.locator('#workflow-form');
  await form.locator('[type=submit]').click();
  assert.match(await home.locator('#workflow-form-error').textContent(), /Enter a value/);
  await home.locator('#workflow-input-source').fill(path.join(c.dir, 'missing.step'));
  await home.locator('#workflow-input-name').fill('Baseline');
  await form.locator('[type=submit]').click();
  await until(async () => /ENOENT|no such file/i.test(await home.locator('#workflow-form-error').textContent()), 'backend error retained');
  assert.equal(await home.locator('#workflow-input-name').inputValue(), 'Baseline');
  await home.locator('#workflow-input-source').fill(geometry);
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'hidden' });
  const projectFile = path.join(c.dir, '.kkss/project.json');
  const project = () => JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  assert.equal(project().studies.length, 1);
  await home.locator('#study-plan-sweep').click();
  const planned = home.locator('#workflow-preview-parameters');
  await home.locator('#workflow-input-parameters-values-0').fill('0.1, 0.2');
  assert.match(await planned.textContent(), /2 runs:\n1\. values\.problem\.timeStep=0\.1\n2\./);
  if (process.env.KKSS_SWEEP_SHOT) await home.screenshot({ path: process.env.KKSS_SWEEP_SHOT });
  await home.locator('#workflow-input-parameters-values-0').fill('');
  await form.locator('[type=submit]').click();
  assert.match(await home.locator('#workflow-form-error').textContent(), /1–50/);
  await home.locator('#workflow-input-parameters-name-0').fill('');
  await form.locator('[type=submit]').click();
  assert.match(await home.locator('#workflow-form-error').textContent(), /1–4/);
  await home.keyboard.press('Escape');
  assert.equal(await home.locator('#study-plan-sweep').evaluate(el => document.activeElement === el), true);
  assert.equal(project().studies.length, 1);
  await home.locator('#study-plan-sweep').click();
  await home.locator('#workflow-input-parameters-values-0').fill('0.05, 0.1, 0.2');
  // Same-tick repeat submission must not create two previews or enqueue twice.
  await form.evaluate(el => { el.requestSubmit(); el.requestSubmit(); });
  await form.getByRole('button', { name: 'Persist paused plan', exact: true }).waitFor();
  assert.equal(project().studies.length, 1, 'preview does not create variants');
  const rows = form.locator('input[type=checkbox]');
  assert.equal(await rows.count(), 3);
  await rows.nth(1).uncheck();
  if (process.env.KKSS_ROWS_SHOT) await home.screenshot({ path: process.env.KKSS_ROWS_SHOT });
  await form.getByRole('button', { name: 'Persist paused plan', exact: true }).click();
  await form.getByRole('button', { name: 'Start plan', exact: true }).waitFor();
  assert.equal(project().studies.length, 3);
  assert.equal(project().queue.paused, true);
  assert.equal(project().queue.tasks.every(task => task.state === 'waiting'), true);
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(project().queue.paused, true, 'dismissing start preserves the paused plan');
  assert.deepEqual(errors, []);
  await closeApp(app);

  // A real local result and recorded run; no Python or solver installation needed.
  const p = project(); p.queue = { paused: true, tasks: [] };
  const study = p.studies[0]; p.activeStudyId = study.id; p.activeRunId = 'fixture-run';
  const directory = '.kkss/runs/fixture-run'; fs.mkdirSync(path.join(c.dir, directory), { recursive: true });
  const resultPath = `${directory}/result.vtk`;
  const vtk = '# vtk DataFile Version 3.0\nQuantity\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 4 float\n0 0 0 1 0 0 0 1 0 0 0 1\nCELLS 1 5\n4 0 1 2 3\nCELL_TYPES 1\n10\nPOINT_DATA 4\nSCALARS TEMPERATURE float 1\nLOOKUP_TABLE default\n1 2 3 4\n';
  fs.writeFileSync(path.join(c.dir, resultPath), vtk);
  study.runs = [{ id: 'fixture-run', studyId: study.id, sourceRevision: study.source.revision, meshRevision: 'fixture', settings: study.caseSettings, directory, state: 'succeeded', artifacts: [{ role: 'result', ownerId: 'fixture-run', reference: { kind: 'project', path: resultPath, revision: createHash('sha256').update(vtk).digest('hex') } }] }];
  // A mesh beside the run plus a restart folder make the run continueable
  // (the service's snapshot checks: terminal, files present, a problemtype
  // with restart support, and the study mesh still the run's).
  const canonical = v => Array.isArray(v) ? v.map(canonical) : (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v);
  const fingerprint = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
  const meshDir = path.join(c.dir, directory, 'input'); fs.mkdirSync(meshDir, { recursive: true });
  const mdpa = 'Begin Nodes\nEnd Nodes\n'; fs.writeFileSync(path.join(meshDir, 'beam.mdpa'), mdpa);
  const meshHash = createHash('sha256').update(mdpa).digest('hex');
  study.mesh = { kind: 'project', path: `${directory}/input/beam.mdpa`, revision: meshHash };
  study.meshSourceRevision = study.source.revision;
  study.meshOptionsRevision = fingerprint(study.meshing);
  study.runs[0].meshRevision = meshHash;
  const restartDir = path.join(c.dir, directory, 'solve', 'Structure__restart_files');
  fs.mkdirSync(restartDir, { recursive: true });
  fs.writeFileSync(path.join(restartDir, 'Structure_1.rest'), 'restart');
  fs.writeFileSync(projectFile, JSON.stringify(p));
  app = await c.launch(); home = await c.page(app, 'home'); form = home.locator('#workflow-form');
  await home.locator('#study-evaluate-quantity:enabled').waitFor();
  await home.locator('#study-evaluate-quantity').click();
  await home.locator('#workflow-input-field').fill('TEMPERATURE');
  await home.locator('#workflow-input-component').selectOption('scalar');
  await home.locator('#workflow-input-unit').fill('K');
  const fieldBoxes = await form.locator('.workflow-form-field').evaluateAll(labels => labels.map(label => {
    const caption = label.querySelector('span').getBoundingClientRect(); const input = label.querySelector('input,select,textarea').getBoundingClientRect();
    return { captionBottom: caption.bottom, inputTop: input.top, inputHeight: input.height };
  }));
  assert.ok(fieldBoxes.every(box => box.captionBottom <= box.inputTop && box.inputHeight >= 20), 'labels and controls do not overlap');
  await home.screenshot({ path: '/tmp/kkss-home-quantity.png' });
  await app.evaluate(({ BaseWindow }) => { const window = BaseWindow.getAllWindows()[0]; window.setMinimumSize(600, 500); window.setSize(720, 760); });
  await until(async () => await home.evaluate(() => innerWidth < 820), 'narrow Home layout');
  assert.equal(await home.locator('#home').evaluate(el => el.scrollWidth <= el.clientWidth), true, 'narrow form has no horizontal overflow');
  await home.locator('#workflow-input-timeStep').fill('-1');
  await form.locator('[type=submit]').click();
  assert.match(await home.locator('#workflow-form-error').textContent(), /non-negative integer/);
  await home.locator('#workflow-input-timeStep').fill('');
  await form.locator('[type=submit]').click();
  await until(async () => await form.isHidden() || !!(await home.locator('#workflow-form-error').textContent()), 'quantity result', 120000);
  assert.equal(await home.locator('#workflow-form-error').textContent(), '');
  const saved = project().studies[0].runs[0];
  assert.ok(saved.evidence, 'quantity evaluation persists evidence');
  assert.match(await home.locator('#run-review').textContent(), /"value": 4/);
  // Continue row: a run that ended with restart files previews a continuation
  // plan over a new study; cancelling the persist confirmation writes nothing.
  await until(async () => !!(await home.locator('.variant-row .btn-link', { hasText: 'Continue row' }).count()), 'continue action appears');
  await home.locator('.variant-row button', { hasText: 'Continue row' }).first().click();
  await until(async () => /Continue Baseline/.test(await form.textContent()), 'continue confirmation');
  await form.locator('[type=submit]').click();
  await until(async () => /Queue preview/.test(await form.textContent()), 'continue preview shown', 60_000);
  assert.match(await form.textContent(), /Continues run/);
  assert.match(await form.textContent(), /restart label 1/);
  const studiesBeforeContinue = project().studies.length;
  await form.locator('[type=button]:not([type=submit]), .workflow-cancel').first().click().catch(() => {});
  assert.equal(project().studies.length, studiesBeforeContinue, 'the cancelled continue preview persists nothing');
  // Review findings render as a list; those with a target carry a Show action (it opens the study stage in its viewer).
  await home.locator('#study-review-run:enabled').click();
  await until(async () => (await home.locator('#run-review-findings li').count()) > 0, 'review findings listed');
  assert.ok((await home.locator('#run-review-findings li button', { hasText: 'Show' }).count()) > 0, 'a finding offers Show');
  // Region carry-over: a re-exported mesh renamed a region; the report says so and the rename is explicit.
  const regionMesh = path.join(c.dir, 'regions.mdpa');
  fs.writeFileSync(regionMesh, 'Begin Nodes\n1 0 0 0\nEnd Nodes\nBegin SubModelPart Inflow\nEnd SubModelPart\n');
  fs.writeFileSync(path.join(c.dir, 'regions.kratoscase.json'), JSON.stringify({ problemtypeId: 'structural', assignments: [{ conditionId: 'c', smpPath: 'Inlet', values: {} }] }));
  await form.waitFor({ state: 'hidden' });
  await home.locator('.workflow-more:not(#study-checks) summary').click();
  await home.locator('#study-attach-mesh:enabled').click();
  await home.locator('#workflow-input-meshPath').fill(regionMesh);
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'hidden' });
  await home.locator('#study-region-refs:enabled').click();
  await until(async () => /Region references/.test(await home.locator('#run-review').textContent()), 'region report shown');
  assert.match(await home.locator('#run-review').textContent(), /✗ Inlet.*not referenced: Inflow/s);
  await home.locator('#study-region-rename:enabled').click();
  await home.locator('#workflow-input-from').fill('Inlet');
  await home.locator('#workflow-input-to').fill('Inflow');
  await form.locator('[type=submit]').click();
  await until(async () => /Move 1 reference/.test(await form.textContent()), 'rename preview confirmation');
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'hidden' });
  await home.locator('#study-region-refs:enabled').click();
  await until(async () => /✓ Inflow/.test(await home.locator('#run-review').textContent()), 'rename applied');
  // The mesh's one region is empty, so these previews arrive as the pre-solve warning.
  const studiesBefore = project().studies.length;
  // Geometry sweep: preview only (nothing is written), two rows, distinct run directories.
  await home.locator('#study-plan-geometry-sweep:enabled').click();
  await home.locator('#workflow-input-variables-values-0').fill('10, 20');
  await form.getByRole('button', { name: 'Add parameter' }).click();
  await home.locator('#workflow-input-variables-name-1').fill('W');
  await home.locator('#workflow-input-variables-values-1').fill('1, 2');
  await home.locator('#workflow-input-combinations').selectOption({ index: 1 });
  await form.locator('[type=submit]').click();
  await until(async () => /Queue preview|pre-solve check found problems/.test(await form.textContent()), 'geometry sweep preview');
  assert.match(await form.textContent(), /paired 2 lists → 2 rows/);
  assert.equal(project().studies.length, studiesBefore, 'the geometry preview wrote no studies');
  await form.locator('[type=button]:not([type=submit]), .workflow-cancel').first().click().catch(() => {});
  // Adaptive refinement: invalid sizes are refused in the form; a valid stop
  // quantity previews solve → adapt cycles and persists paused on confirm.
  await home.locator('#study-plan-adaptive:enabled').click();
  await home.locator('#workflow-input-cycles').fill('2');
  await home.locator('#workflow-input-hMin').fill('0');
  await form.locator('[type=submit]').click();
  assert.match(await home.locator('#workflow-form-error').textContent(), /positive finite sizes/);
  await home.locator('#workflow-input-hMin').fill('0.001');
  await home.locator('#workflow-input-stopField').fill('DISPLACEMENT');
  await home.locator('#workflow-input-stopComponent').selectOption('magnitude');
  await home.locator('#workflow-input-stopUnit').fill('mm');
  await home.locator('#workflow-input-stopMode').selectOption({ index: 2 });
  await home.locator('#workflow-input-toleranceValue').fill('0.01');
  await form.locator('[type=submit]').click();
  await until(async () => /Queue preview|pre-solve check found problems/.test(await form.textContent()), 'adaptive preview', 60_000);
  assert.match(await form.textContent(), /Adaptive refinement: up to 2 solve cycle/);
  assert.match(await form.textContent(), /Quantity stop/);
  assert.equal(project().studies.length, studiesBefore, 'the adaptive preview wrote no studies');
  await form.getByRole('button', { name: /^(Persist paused plan|Run anyway)$/ }).click();
  await form.getByRole('button', { name: 'Start plan', exact: true }).waitFor();
  assert.equal(project().studies.length, studiesBefore + 1, 'persisting creates the cycle-2 study');
  assert.equal(project().queue.paused, true);
  assert.ok(project().queue.tasks.some(task => task.kind === 'adapt'), 'the plan contains an adapt task');
  assert.ok(project().queue.tasks.filter(task => task.kind === 'adapt').every(task => String(task.args.stopQuantity?.field ?? '') === 'DISPLACEMENT'), 'the stop quantity is frozen into the adapt task');
  await form.locator('[type=button]:not([type=submit]), .workflow-cancel').first().click().catch(() => {});
  assert.equal(project().queue.paused, true, 'dismissing start preserves the paused adaptive plan');
  assert.deepEqual(errors, []);
});

await scenario('limit-history', async c => {
  const app = await c.launch();
  const home = await c.page(app, 'home');
  await home.locator('#workflow').waitFor();
  await app.evaluate(({ webContents }) => {
    const host = webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/home/'));
    const quantities = [210, 230, 265, 290, 240].map((value, i) => ({ value, time: i / 20, unit: 'MPa' }));
    host.send('home:toWebview', { type: 'workflowResult', value: {
      evidence: { quantities },
      verdicts: [{ label: 'Yield', status: 'fail', kind: 'max', limit: 250, unit: 'MPa',
        detail: 'maximum 290 MPa vs limit 250 MPa (STRESS/vonMises on wall, t=0.15). Worst margin -40 MPa across 5 saved samples. First recorded violation at t=0.1 (265 MPa).',
        history: { indices: [0, 1, 2, 3, 4], worst: 3, firstViolation: 2, worstMargin: -40 } }],
    } });
  });
  const chart = home.locator('.sample-chart');
  const readout = chart.locator('output');
  assert.match(await readout.innerText(), /t=0.15 .*290 MPa .*Margin -40 MPa/);
  await chart.getByRole('button', { name: 'First violation' }).click();
  assert.match(await readout.innerText(), /t=0.1 .*265 MPa/);
  await chart.getByRole('slider').press('ArrowLeft');
  assert.match(await readout.innerText(), /t=0.05 .*230 MPa/);
  await chart.getByRole('button', { name: 'Worst margin' }).click();
  assert.equal(await chart.getByRole('slider').inputValue(), '3');
  if (process.env.KKSS_LIMIT_SHOT) await home.locator('#run-review-verdicts').screenshot({ path: process.env.KKSS_LIMIT_SHOT });
});

for (const vector of [false, true]) await scenario(vector ? 'limit-vector' : 'limit-frame', async c => {
  c.seed({ projectRoot: c.dir });
  const result = c.copy('mesh-host/src/test/fixtures/transient/two-step.vtkhdf');
  if (vector) {
    // Two fields at the same times. The chosen Y component differs from magnitude.
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const requireMesh = createRequire(new URL('../../mesh-host/package.json', import.meta.url));
    const { loadMeshioPlusPlus } = await import(pathToFileURL(requireMesh.resolve('@meshioplusplus/wasm')).href);
    const m = await loadMeshioPlusPlus({}, { variant: 'seq' });
    for (const i of [0, 1]) m.writeMesh('/s' + i + '.vtu', {
      points: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), dim: 3,
      cells: [{ type: 'triangle', data: new Int32Array([0, 1, 2]), nodesPerCell: 3 }],
      point_data_components: { VELOCITY: 3 },
      point_data: { TEMP: new Float64Array([10, 20, 30 + 30*i]), VELOCITY: new Float64Array([100, 1, 0, 100, 2, 0, 100, 3 + 3*i, 0]) },
    }, 'vtu');
    m.sequenceToTimeseries(['/s0.vtu', '/s1.vtu'], '/v.vtkhdf', 'vtkhdf', { times: [0, 1] });
    fs.writeFileSync(result, m.FS.readFile('/v.vtkhdf'));
  }
  const source = { kind: 'project', path: path.basename(result), revision: createHash('sha256').update(fs.readFileSync(result)).digest('hex') };
  const quantity = (time, value) => ({ field: 'TEMP', component: 'scalar', region: 'global', kind: 'Nodal',
    reduction: 'max', unit: 'K', time, value, source, runId: 'transient' });
  const run = { id: 'transient', studyId: 'thermal', state: 'succeeded', settings: {}, directory: '.kkss/runs/transient',
    sourceRevision: 's', meshRevision: 'm', artifacts: [{ role: 'result', ownerId: 'transient', reference: source }],
    evidence: { quantities: [quantity(0, 30), quantity(1, 60)] } };
  const study = { id: 'thermal', name: 'Thermal', source, meshing: {}, caseSettings: {}, runs: [run],
    limits: [{ field: 'TEMP', component: 'scalar', kind: 'max', label: 'Temperature', limit: 50, unit: 'K' }] };
  if (vector) {
    for (const time of [0, 1]) run.evidence.quantities.push({ ...quantity(time, 3 + 3*time), field: 'VELOCITY', component: 'y', unit: 'm/s' });
    study.limits = [{ field: 'VELOCITY', component: 'y', kind: 'max', label: 'Speed Y', limit: 5, unit: 'm/s' }];
  }
  fs.mkdirSync(path.join(c.dir, run.directory), { recursive: true });
  fs.writeFileSync(path.join(c.dir, '.kkss/project.json'), JSON.stringify({ version: 1, revision: 1, id: 'test',
    activeStudyId: study.id, activeRunId: run.id, studies: [study], queue: { paused: true, tasks: [] } }));
  const app = await c.launch();
  const home = await c.page(app, 'home');
  // The long-study check offers the case's numbers and plans three extra solves.
  if (!(await home.locator('#study-checks').evaluate(el => el.open))) await home.locator('#study-checks summary').click();
  await home.locator('#study-probe:enabled').click();
  // Without case settings the form says what to do first; with them it lists numbers.
  const stepped = home.locator('#workflow-input-path, #workflow-input-none');
  await stepped.waitFor();
  await home.keyboard.press('Escape');
  await home.locator('#study-review-run:enabled').click();
  const chart = home.locator('.sample-chart');
  const show = chart.getByRole('button', { name: 'Show frame' });
  await show.waitFor();
  if (!vector && process.env.KKSS_FRAME_SHOT) await home.locator('#run-review-verdicts').screenshot({ path: process.env.KKSS_FRAME_SHOT });
  await show.click();
  const mesh = await c.page(app, 'mesh');
  const frame = mesh.locator('#sb-count-frame');
  const panel = mesh.locator('#field-panel');
  const checkContour = async () => {
    await panel.waitFor();
    assert.equal(await panel.locator('select.field-select').first().inputValue(), vector ? 'Nodal:VELOCITY' : 'Nodal:TEMP');
    if (vector) await until(async () => await panel.locator('select:has(option[value="mag"])').inputValue() === '1', 'Y component restored');
    assert.match(await panel.locator('.field-mode-btn.active').innerText(), /Contour/);
  };
  // The mesh page exists before the status bar is mounted on a cold open.
  await frame.waitFor({ state: 'attached' });
  await until(async () => /frame 2 .*2/.test(await frame.textContent()), 'worst sample opens frame 2');
  await checkContour();
  if (vector && process.env.KKSS_CONTOUR_SHOT) await panel.screenshot({ path: process.env.KKSS_CONTOUR_SHOT });
  await (await c.page(app, 'shell')).locator('#home-btn').click();
  await chart.getByRole('slider').press('Home');
  await show.click();
  await until(async () => /frame 1 .*2/.test(await frame.textContent()), 'first sample reuses the result and seeks frame 1');
  await checkContour();
});
