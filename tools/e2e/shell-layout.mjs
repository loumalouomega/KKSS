import { scenario, assert } from './context.mjs';
import { resizeWindow } from './layoutAudit.mjs';

// Exercise the real renderer with host snapshots, without launching a solver.
await scenario('shell-layout', async (c) => {
  const app = await c.launch(c.copy('cad/examples/STP/block.stp'));
  const shell = await c.page(app, 'shell');
  await shell.locator('#mode-cad[aria-selected="true"]').waitFor();
  const publish = messages => app.evaluate(({ webContents }, list) => {
    const host = webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/shell/'));
    for (const msg of list) host.send('shell:toWebview', msg);
  }, messages);
  const name = 'flow-around-an-obstacle-'.repeat(12);
  await publish([{ type: 'projectRoot', label: name }, { type: 'jobs', active: 12, visible: true }]);
  for (const width of [800, 1280]) {
    await resizeWindow(app, [shell], width);
    for (const theme of ['dark', 'light', 'high-contrast', 'high-contrast-light']) {
      await shell.evaluate(kind => {
        for (const el of [document.documentElement, document.body]) el.className = 'vscode-' + kind;
      }, theme);
      await publish([{ type: 'screen', screen: 'editor' }, { type: 'title', dirty: true, fileName: name }]);
      await shell.locator('#file-title .ui-dot').waitFor();
      assert.equal(await shell.locator('#file-title').getAttribute('title'), name);
      assert.ok(await shell.locator('.document-name').evaluate(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth));
      await publish([{ type: 'screen', screen: 'mesh' },
        { type: 'toast', id: 901, kind: 'progress', text: name, buttons: ['Stop'] }]);
      await shell.getByRole('button', { name: 'Stop' }).waitFor();
      assert.equal(await shell.locator('#shell').evaluate(el => el.scrollWidth - el.clientWidth), 0, theme + ' ' + width);
      assert.ok(await shell.locator('#mode-mesh').evaluate(el => el.ariaSelected === 'true' && el.querySelector('.btn-label').clientWidth > 1));
      for (const label of ['Terminal', 'Jobs (12)', 'Stop']) {
        const button = shell.getByRole('button', { name: label, exact: true });
        assert.ok(await button.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.right - 2, r.top + r.height / 2));
        }), label + ' clipped in ' + theme + ' at ' + width);
      }
      await publish([{ type: 'toastUpdate', id: 901, done: true }]);
      await shell.locator('[data-toast-id="901"]').waitFor({ state: 'detached' });
    }
  }
});
