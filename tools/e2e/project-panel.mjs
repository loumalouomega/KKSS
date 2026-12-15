/**
 * Project panel (roadmap item 21): with an explicit project folder set, the
 * panel lists its KKSS documents (sidecars folded beneath), Open switches to
 * the owning mode's screen with that document, Reveal does not crash the
 * panel, and Escape hides it again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, until, quitApp, root } from './context.mjs';

await scenario('project-panel', async (c) => {
  const project = path.join(c.dir, 'project');
  fs.mkdirSync(path.join(project, 'geo'), { recursive: true });
  fs.copyFileSync(path.join(root, 'cad/examples/STP/block.stp'), path.join(project, 'geo', 'beam.step'));
  fs.writeFileSync(path.join(project, 'geo', 'beam.step.parts.json'), '{"parts":[]}');
  fs.copyFileSync(path.join(root, 'mesh/example/MDPA/double_arch.mdpa'), path.join(project, 'case.mdpa'));
  c.seed({ projectRoot: project });

  const app = await c.launch(path.join(project, 'geo', 'beam.step'));
  const shell = await c.page(app, 'shell');
  await new Promise((r) => setTimeout(r, 2000));

  await shell.locator('#project-btn').click();
  await until(async () => (await shell.locator('#project-btn').getAttribute('aria-pressed')) === 'true', 'project panel opened', 15_000);
  const panel = await c.page(app, 'project');

  await until(async () => (await panel.locator('.row.kind-document').count()) >= 2, 'documents listed', 15_000);
  const texts = await panel.locator('.row').allTextContents();
  assert.ok(texts.some((t) => t.includes('beam.step')), `beam.step row missing: ${texts.join(' | ')}`);
  assert.ok(texts.some((t) => t.includes('case.mdpa')), `case.mdpa row missing: ${texts.join(' | ')}`);
  const sidecar = panel.locator('.row.kind-sidecar .row-name', { hasText: 'beam.step.parts.json' });
  assert.equal(await sidecar.count(), 1, 'sidecar folded under its document');

  // Reveal asks the file manager; headless there is nothing to see, but the
  // panel must stay alive and responsive.
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Reveal' }).click();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await panel.locator('.row.kind-document').count(), 2);

  // Open the mesh document: the Post-Processing screen takes focus.
  const focusedUrl = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '');
  await panel.locator('.row.kind-document[data-path="case.mdpa"] button', { hasText: 'Open' }).click();
  await until(async () => (await focusedUrl()).includes('/mesh/'), 'mesh view focused after Open', 20_000);

  // Escape hides the panel (its own keydown contract, like Study/Jobs).
  await panel.keyboard.press('Escape');
  await until(async () => (await shell.locator('#project-btn').getAttribute('aria-pressed')) === 'false', 'project panel hidden by Escape', 15_000);

  await quitApp(app);
});
