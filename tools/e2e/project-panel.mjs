/**
 * Project panel (roadmap item 21): with an explicit project folder set, the
 * panel lists its KKSS documents (sidecars folded beneath), Attach stores a
 * mesh document (and a CAD document as source) on the active study, Open
 * switches to the owning mode's screen with that document, Reveal does not
 * crash the panel, externally added files appear without a manual Refresh
 * (watcher-driven refresh), and Escape hides it again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scenario, assert, until, quitApp, root } from './context.mjs';

await scenario('project-panel', async (c) => {
  const project = path.join(c.dir, 'project');
  fs.mkdirSync(path.join(project, 'geo'), { recursive: true });
  fs.mkdirSync(path.join(project, '.kkss'), { recursive: true });
  fs.copyFileSync(path.join(root, 'cad/examples/STP/block.stp'), path.join(project, 'geo', 'beam.step'));
  fs.copyFileSync(path.join(root, 'cad/examples/STP/block.stp'), path.join(project, 'geo', 'other.step'));
  fs.writeFileSync(path.join(project, 'geo', 'beam.step.parts.json'), '{"parts":[]}');
  fs.writeFileSync(path.join(project, 'geo', 'other.step.layers.json'), '{"layers":[]}');
  fs.copyFileSync(path.join(root, 'mesh/example/MDPA/double_arch.mdpa'), path.join(project, 'case.mdpa'));
  fs.copyFileSync(path.join(root, 'mesh/example/MDPA/double_arch.mdpa'), path.join(project, 'geo', 'dispose.mdpa'));
  const sha = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const studyId = '11111111-2222-3333-4444-555555555555';
  fs.writeFileSync(path.join(project, '.kkss', 'project.json'), JSON.stringify({
    version: 1, id: '22222222-3333-4444-5555-666666666666', revision: 1, activeStudyId: studyId,
    studies: [{
      id: studyId, name: 'Bracket',
      source: { kind: 'project', path: 'geo/beam.step', revision: sha(path.join(project, 'geo', 'beam.step')) },
      meshing: {}, caseSettings: null, runs: [],
    }],
    queue: { paused: true, tasks: [] },
  }));
  const readProject = () => JSON.parse(fs.readFileSync(path.join(project, '.kkss', 'project.json'), 'utf8'));
  c.seed({ projectRoot: project });

  const app = await c.launch(path.join(project, 'geo', 'beam.step'));
  const shell = await c.page(app, 'shell');
  await new Promise((r) => setTimeout(r, 2000));

  await shell.locator('#project-btn').click();
  await until(async () => (await shell.locator('#project-btn').getAttribute('aria-pressed')) === 'true', 'project panel opened', 15_000);
  const panel = await c.page(app, 'project');

  await until(async () => (await panel.locator('.row.kind-document').count()) >= 4, 'documents listed', 15_000);
  const texts = await panel.locator('.row').allTextContents();
  assert.ok(texts.some((t) => t.includes('beam.step')), `beam.step row missing: ${texts.join(' | ')}`);
  assert.ok(texts.some((t) => t.includes('case.mdpa')), `case.mdpa row missing: ${texts.join(' | ')}`);
  const sidecar = panel.locator('.row.kind-sidecar .row-name', { hasText: 'beam.step.parts.json' });
  assert.equal(await sidecar.count(), 1, 'sidecar folded under its document');

  // Attach with an active study: the mesh document lands on the study
  // (app__study_attach_mesh) and the other STEP becomes its source
  // (app__study_relink_source) — both visible in the store on disk.
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Attach' }).click();
  await until(async () => readProject().studies?.[0]?.mesh?.path === 'case.mdpa', 'mesh attached to the study', 20_000);
  await panel.locator('.row.kind-document[data-path="geo/other.step"] button', { hasText: 'Attach' }).click();
  await until(async () => readProject().studies?.[0]?.source?.path === 'geo/other.step', 'geometry attached as the study source', 20_000);

  // Rename other.step (with its sidecar): the set moves together and the
  // study's source reference follows to the new path.
  // The panel refreshes itself (debounced) after the Attach writes above, and a refresh that lands
  // between the click, the fill and Enter re-renders the row and drops the inline input: retry the
  // whole interaction until the rename lands.
  await until(async () => {
    if (fs.existsSync(path.join(project, 'geo', 'renamed.step'))) return true;
    try {
      await panel.locator('.row.kind-document[data-path="geo/other.step"] button', { hasText: 'Rename' }).click({ timeout: 3_000 });
      await panel.locator('.rename-input').fill('renamed.step', { timeout: 3_000 });
      await panel.locator('.rename-input').press('Enter', { timeout: 3_000 });
    } catch { /* the row was re-rendered under us: try again */ }
    await new Promise((r) => setTimeout(r, 1_000));
    return fs.existsSync(path.join(project, 'geo', 'renamed.step'));
  }, 'renamed document on disk', 45_000);
  await until(async () => fs.existsSync(path.join(project, 'geo', 'renamed.step')), 'renamed document on disk', 15_000);
  assert.ok(fs.existsSync(path.join(project, 'geo', 'renamed.step.layers.json')), 'sidecar renamed with its document');
  assert.ok(!fs.existsSync(path.join(project, 'geo', 'other.step')), 'old document path gone');
  await until(async () => readProject().studies?.[0]?.source?.path === 'geo/renamed.step', 'study source follows the rename', 15_000);

  // beam.step is open in a tab: renaming it is refused, the file stays put.
  await panel.locator('.row.kind-document[data-path="geo/beam.step"] button', { hasText: 'Rename' }).click();
  await panel.locator('.rename-input').fill('main-beam.step');
  await panel.locator('.rename-input').press('Enter');
  await new Promise((r) => setTimeout(r, 800));
  assert.ok(fs.existsSync(path.join(project, 'geo', 'beam.step')), 'open document was not renamed');

  // case.mdpa is now the study's mesh: its row carries the dependency
  // warning, and Delete asks inline before anything moves.
  const warning = panel.locator('.row.kind-document[data-path="case.mdpa"] .row-warning');
  await until(async () => (await warning.textContent()).includes('Bracket'), 'dependency warning shown', 15_000);
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Delete' }).click();
  await until(async () => (await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Confirm delete' }).count()) === 1, 'delete confirmation shown', 15_000);
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Cancel' }).click();
  assert.ok(fs.existsSync(path.join(project, 'case.mdpa')), 'cancelled delete kept the file');

  // Deleting an unreferenced document moves it (and sidecars) to the trash.
  await panel.locator('.row.kind-document[data-path="geo/dispose.mdpa"] button', { hasText: 'Delete' }).click();
  await panel.locator('.row.kind-document[data-path="geo/dispose.mdpa"] button', { hasText: 'Confirm delete' }).click();
  await until(async () => !fs.existsSync(path.join(project, 'geo', 'dispose.mdpa')), 'document deleted', 15_000);

  // Watcher-driven refresh: a file added from outside the app appears with
  // no Refresh click, and removing it again takes it back out of the list.
  fs.copyFileSync(path.join(root, 'cad/examples/STP/block.stp'), path.join(project, 'geo', 'late.step'));
  await until(async () => (await panel.locator('.row.kind-document[data-path="geo/late.step"]').count()) === 1, 'externally added file listed', 20_000);
  fs.unlinkSync(path.join(project, 'geo', 'late.step'));
  await until(async () => (await panel.locator('.row.kind-document[data-path="geo/late.step"]').count()) === 0, 'externally removed file unlisted', 20_000);

  // Reveal asks the file manager; headless there is nothing to see, but the
  // panel must stay alive and responsive.
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Reveal' }).click();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await panel.locator('.row.kind-document[data-path="case.mdpa"]').count(), 1);

  // Open the mesh document: the Post-Processing screen takes focus.
  const focusedUrl = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '');
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Open' }).click();
  await until(async () => (await focusedUrl()).includes('/mesh/'), 'mesh view focused after Open', 20_000);

  // Escape hides the panel (its own keydown contract, like Study/Jobs).
  await panel.keyboard.press('Escape');
  await until(async () => (await shell.locator('#project-btn').getAttribute('aria-pressed')) === 'false', 'project panel hidden by Escape', 15_000);

  await quitApp(app);
});

// In CI this scenario's Node process lingered after PASS until the runner's 10-minute deadline,
// which the runner counts as a failure (and prints no FAIL line for). The scenario helper has
// already closed every app and rethrown any failure by this point.
process.exit(0);
