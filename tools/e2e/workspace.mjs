import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, menu, selectFile, until } from './context.mjs';
await scenario('workspace', async c => {
  const cad = c.copy('cad/examples/STP/block.stp');
  const mesh = c.copy('mesh/example/MDPA/double_arch.mdpa');
  const text = path.join(c.dir, 'edit.json'); fs.writeFileSync(text, '{"before":true}\n');
  const app = await c.launch(); const shell = await c.page(app, 'shell'); const tabs = await c.page(app, 'tabs');
  const cloud = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.flatMap(i => i.submenu?.items ?? []).filter(i => i.label.startsWith('Open from Cloud')).map(i => ({ enabled: i.enabled, label: i.label })));
  assert.equal(cloud.length, 1); assert.equal(cloud[0].enabled, false);
  await selectFile(app, text); await menu(app, 'Open in Text Editor…');
  const editor = await c.page(app, 'editor'); await editor.locator('.cm-content').click();
  await editor.keyboard.press('Control+a'); await editor.keyboard.insertText('{"after":true}\n');
  await editor.locator('#editor-path .ui-dot').waitFor();
  await menu(app, 'Save');
  await until(() => fs.readFileSync(text, 'utf8') === '{"after":true}\n', 'editor saved bytes');
  await editor.locator('#editor-path .ui-dot').waitFor({ state: 'detached' });
  await shell.locator('#terminal-btn').click(); const terminal = await c.page(app, 'terminal');
  await terminal.evaluate(() => { window.e2eOutput = ''; window.termApi.onMessage(m => { if (m.type === 'data') window.e2eOutput += m.data; }); });
  await terminal.locator('.xterm-helper-textarea').focus();
  await terminal.keyboard.type("printf 'KKSS_%s\\n' PTY_OK"); await terminal.keyboard.press('Enter');
  await terminal.waitForFunction(() => window.e2eOutput.includes('KKSS_PTY_OK'));
  await terminal.locator('#hide-btn').click();
  await until(async () => await shell.locator('#terminal-btn').getAttribute('aria-pressed') === 'false');
  await shell.locator('#terminal-btn').click(); assert.equal(await terminal.locator('.xterm').count(), 1);
  for (const [mode, file] of [['cad', cad], ['mesh', mesh]]) {
    await shell.locator(`#mode-${mode}`).click(); await selectFile(app, file); await shell.locator('#open-btn').click();
    await until(async () => (await tabs.locator('.tab.active').textContent()).includes(path.basename(file)), 'tab title');
    await shell.selectOption('#zoom-select', '1.25');
    // The tab strip is its own view now: F6 moves shell → tabs, then Tab
    // walks the strip's own controls.
    // F6 moves shell → tab strip (new region order), then Tab walks its own
    // controls. F6 must be real Electron input: CDP keyboard events bypass
    // main's before-input-event handler (see accessibility.mjs).
    // Each attempt starts from the shell (headless focus at this point is arbitrary) and presses
    // F6 once, so a missed or overshooting press is simply repeated from the same starting region.
    await until(async () => {
      await app.evaluate(({ webContents }) => {
        const shellWc = webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/shell/'));
        shellWc.focus();
        shellWc.sendInputEvent({ type: 'keyDown', keyCode: 'F6', modifiers: [] });
        shellWc.sendInputEvent({ type: 'keyUp', keyCode: 'F6', modifiers: [] });
      });
      await new Promise(r => setTimeout(r, 600));
      return (await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL()))?.includes('/renderer/tabs/');
    }, 'F6 reaches the tab strip', 30_000);
    for (let i = 0; i < 10 && !await tabs.evaluate(() => document.activeElement?.matches('.tab-new')); i++) await tabs.keyboard.press('Tab');
    assert.equal(await tabs.evaluate(() => document.activeElement?.matches('.tab-new')), true, 'new-tab control is in the keyboard order');
    await tabs.keyboard.press('Enter'); await until(async () => await tabs.locator('.tab').count() === 2, 'new tab');
    await until(async () => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter(w => w.getURL().startsWith('kkss://')).every(w => Math.abs(w.getZoomFactor() - 1.25) < 0.01)), 'all views inherit scale');
    for (let i = 0; i < 10 && !await tabs.evaluate(() => document.activeElement?.matches('.tab-label')); i++) await tabs.keyboard.press('Tab');
    assert.equal(await tabs.evaluate(() => document.activeElement?.matches('.tab-label')), true, 'active tab is a keyboard stop');
    await tabs.keyboard.press('Home');
    await until(async () => (await tabs.locator('.tab.active .tab-label').textContent())?.includes(path.basename(file)), 'Home selects the first tab');
    await tabs.keyboard.press('End');
    await until(async () => (await tabs.locator('.tab.active .tab-label').textContent())?.includes('Untitled'));
    await tabs.keyboard.press('Delete');
    await until(async () => await tabs.locator('.tab').count() === 1, 'Delete closes the focused tab');
    await until(async () => tabs.evaluate(() => document.activeElement?.matches('.tab.active .tab-label')),
      'focus returns to the remaining tab');
  }
  // An unroutable drop is answered with the suffix and a way to the supported-formats page.
  const unsupported = path.join(c.dir, 'notes.txt'); fs.writeFileSync(unsupported, 'not a model\n');
  // The mesh view may still be (re)loading after the tab churn above, which destroys its execution
  // context mid-evaluate; the whole inject-and-drop sequence is retried against a fresh page handle.
  let dropped = false;
  await until(async () => {
    try {
      const view = await c.page(app, 'mesh');
      await view.evaluate(() => { document.getElementById('e2e-unsupported-drop')?.remove(); const input = document.createElement('input'); input.type = 'file'; input.id = 'e2e-unsupported-drop'; input.hidden = true; document.body.append(input); });
      await view.locator('#e2e-unsupported-drop').setInputFiles(unsupported);
      await view.evaluate(() => {
        const dataTransfer = new DataTransfer(); dataTransfer.items.add(document.getElementById('e2e-unsupported-drop').files[0]);
        window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
      });
      dropped = true;
    } catch { /* navigation in flight: try again */ }
    return dropped;
  }, 'unsupported file dropped');
  const note = shell.locator('.toast.warning').filter({ hasText: '.txt' });
  await note.waitFor();
  assert.match(await note.textContent(), /notes\.txt/);
  assert.equal(await note.locator('button').textContent(), 'Supported formats');
  await menu(app, 'Reset Zoom'); await until(async () => await shell.locator('#zoom-select').inputValue() === '1');
  await until(async () => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter(w => w.getURL().startsWith('kkss://')).every(w => Math.abs(w.getZoomFactor() - 1) < 0.01)), 'reset applies to every view');
});
