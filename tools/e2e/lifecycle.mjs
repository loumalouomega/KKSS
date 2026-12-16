import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { scenario, assert, until, quitApp, closeApp, electronPath, softwareGL, root, selectFile } from './context.mjs';
import { kratosFixture } from './fixtures.mjs';
await scenario('session', async c => {
  const cad = c.copy('cad/examples/STP/block.stp');
  const second = c.copy('cad/examples/STP/block.stp', 'second.stp');
  const mesh = c.copy('mesh/example/MDPA/double_arch.mdpa');
  const fixture = kratosFixture(c.dir);
  let app = await c.launch(cad, { env: fixture.env }); let shell = await c.page(app, 'shell'); let tabs = await c.page(app, 'tabs');
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('block.stp'));
  await (await c.page(app, 'cad')).locator('#doc-chip-name').getByText('block.stp', { exact: true }).waitFor();
  await tabs.locator('.tab-new').click(); await selectFile(app, second); await shell.locator('#open-btn').click();
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('second.stp'));
  await until(async () => {
    for (const p of app.windows()) {
      if (p.url().includes('/renderer/cad/') && (await p.locator('#doc-chip-name').textContent().catch(() => ''))?.trim() === 'second.stp') return true;
    }
    return false;
  }, 'second.stp loaded in CAD');
  await shell.locator('#mode-mesh').click(); await selectFile(app, mesh); await shell.locator('#open-btn').click();
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('double_arch.mdpa'));
  await (await c.page(app, 'mesh')).locator('#doc-chip-name').getByText('double_arch.mdpa', { exact: true }).waitFor();
  await shell.locator('#terminal-btn').click(); await shell.locator('#chat-btn').click();
  await c.page(app, 'terminal'); await c.page(app, 'chat');
  await quitApp(app);
  const statePath = path.join(c.profile, 'state.json'); const saved = JSON.parse(fs.readFileSync(statePath));
  assert.deepEqual(saved.session.cad.files, [cad, second]); assert.equal(saved.session.mesh.activeFile, mesh);
  assert.equal(saved.session.terminal, true); assert.equal(saved.session.chat, true);
  app = await c.launch(undefined, { restore: true, env: fixture.env }); shell = await c.page(app, 'shell'); tabs = await c.page(app, 'tabs');
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('double_arch.mdpa'));
  assert.equal(await shell.locator('#mode-mesh').getAttribute('aria-selected'), 'true');
  for (const panel of ['terminal', 'chat']) assert.equal(await shell.locator(`#${panel}-btn`).getAttribute('aria-pressed'), 'true');
  await shell.locator('#mode-cad').click();
  assert.deepEqual(await tabs.locator('.tab-label').allTextContents(), ['block.stp', 'second.stp']);
  assert.match(await tabs.locator('.tab.active').textContent(), /second.stp/);
  await quitApp(app);
  // Pruning and launch-file precedence: launch CAD wins over a stored mesh screen.
  fs.unlinkSync(second); c.seed(saved);
  app = await c.launch(cad, { restore: true, env: fixture.env }); shell = await c.page(app, 'shell'); tabs = await c.page(app, 'tabs');
  await until(async () => await shell.locator('#mode-cad').getAttribute('aria-selected') === 'true');
  assert.ok(!(await tabs.locator('.tab-label').allTextContents()).includes('second.stp'));
  assert.match(await tabs.locator('.tab.active').textContent(), /block.stp/);
  await quitApp(app);
  c.seed(saved); app = await c.launch(undefined, { env: fixture.env }); shell = await c.page(app, 'shell'); tabs = await c.page(app, 'tabs');
  await c.page(app, 'home'); assert.equal(await tabs.locator('#tab-strip').isVisible(), false);
  assert.equal(await shell.locator('#terminal-btn').getAttribute('aria-pressed'), 'false');
});
await scenario('single-instance', async c => {
  const file = c.copy('cad/examples/STP/block.stp');
  const app = await c.launch(undefined, { singleInstance: true });
  const shell = await c.page(app, 'shell');
  const tabs = await c.page(app, 'tabs');
  const child = spawn(electronPath, ['.', '--no-sandbox', '--enable-unsafe-swiftshader', ...softwareGL, `--user-data-dir=${c.profile}`, file], {
    cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '', KKSS_E2E: '1', KKSS_ALLOW_MULTIPLE_INSTANCES: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', b => output += b); child.stderr.on('data', b => output += b);
  try {
    await until(() => child.exitCode !== null, 'second process exits'); assert.equal(child.exitCode, 0);
    assert.match(output, /already running/);
    await until(async () => (await tabs.locator('.tab.active').textContent()).includes('block.stp'), 'file forwarded');
    assert.equal(await tabs.locator('.tab').count(), 1);
  } finally { if (child.exitCode === null) child.kill('SIGKILL'); }
  // The assertion is about single-instance routing; SwiftShader's documented
  // ReadPixels stall can wedge graceful exit while the forwarded STEP redraws.
  await shell.locator('#home-btn').click();
  await until(async () => await tabs.locator('#tab-strip').isHidden(), 'hide the CAD renderer before quit');
  // The test has already verified single-instance routing. This renderer may
  // be wedged in SwiftShader's ReadPixels stall after the forwarded STEP
  // redraw; graceful shutdown is covered by the session scenarios above.
  await closeApp(app);
  const next = await c.launch(undefined, { singleInstance: true }); await c.page(next, 'home'); await closeApp(next);
});

await scenario('tab-split', async c => {
  const cad = c.copy('cad/examples/STP/block.stp');
  const second = c.copy('cad/examples/STP/block.stp', 'second.stp');
  let app = await c.launch(cad); let shell = await c.page(app, 'shell'); let tabs = await c.page(app, 'tabs');
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('block.stp'));
  await tabs.locator('.tab-new').click(); await selectFile(app, second); await shell.locator('#open-btn').click();
  await until(async () => (await tabs.locator('.tab.active').textContent()).includes('second.stp'));
  assert.deepEqual(await tabs.locator('.tab-label').allTextContents(), ['block.stp', 'second.stp']);

  // Drag-to-reorder: drag the first tab past the second.
  const rows = tabs.locator('.tab');
  const [firstBox, secondBox] = [await rows.nth(0).boundingBox(), await rows.nth(1).boundingBox()];
  assert.ok(firstBox && secondBox);
  const cy = firstBox.y + firstBox.height / 2;
  await tabs.mouse.move(firstBox.x + firstBox.width / 2, cy);
  await tabs.mouse.down();
  await tabs.mouse.move(secondBox.x + secondBox.width - 2, cy, { steps: 12 });
  await tabs.mouse.up();
  await until(async () => (await tabs.locator('.tab-label').allTextContents()).join() === 'second.stp,block.stp', 'reordered tabs');

  // Split the pair (posted on the strip's own channel, as its toggle does).
  const firstId = await rows.nth(0).getAttribute('data-tab-id');
  await tabs.evaluate((id) => window.tabsApi.post({ type: 'toggleSplit', mode: 'cad', tabId: id }), firstId);
  await until(async () => await tabs.locator('.tab.split').count() === 2, 'split pair marked');
  const halves = () => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0];
    return win.contentView.children
      .map(v => ({ bounds: v.getBounds(), visible: v.getVisible() }))
      .filter(v => v.visible && v.bounds.width >= 200 && v.bounds.height >= 200)
      .sort((a, b) => a.bounds.x - b.bounds.x)
      .map(v => v.bounds);
  });
  await until(async () => (await halves()).length >= 2, 'two visible cad panes');
  let panes = await halves();
  assert.equal(panes[0].x, 0);
  assert.ok(Math.abs(panes[1].x - panes[0].width) <= 2, `halves adjoin: ${JSON.stringify(panes)}`);
  await quitApp(app);
  const saved = JSON.parse(fs.readFileSync(path.join(c.profile, 'state.json')));
  assert.deepEqual(saved.session.cad.split, [second, cad]);

  // Relaunch: the pair restores split, then unsplit collapses to one pane.
  app = await c.launch(undefined, { restore: true }); shell = await c.page(app, 'shell'); tabs = await c.page(app, 'tabs');
  await until(async () => await tabs.locator('.tab.split').count() === 2, 'split restored');
  const restoredFirstId = await tabs.locator('.tab').nth(0).getAttribute('data-tab-id');
  await tabs.evaluate((id) => window.tabsApi.post({ type: 'toggleSplit', mode: 'cad', tabId: id }), restoredFirstId);
  await until(async () => await tabs.locator('.tab.split').count() === 0, 'split closed');
  await until(async () => (await halves()).length === 1, 'one full pane again');
  await quitApp(app);
});
