// Exercise the embedded ribbons with the same theme classes and sizes as
// mesh-host/scripts/screenshots/check-ui-workflow.mjs. Avoid committing edits or exports.
import { scenario, assert, waitForMarkers } from './context.mjs';

for (const mode of (process.argv.length > 2 ? process.argv.slice(2) : ['cad', 'mesh'])) await scenario(mode + '-workflow', async c => {
  const cad = mode === 'cad';
  const file = c.copy(cad ? 'cad/examples/STP/block.stp' : 'mesh/example/MDPA/double_arch.mdpa');
  const app = await c.launch(file);
  const page = await c.page(app, mode);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await waitForMarkers(() => c.output(app), [cad ? '[cad] host → webview: geometry' : '[mesh] host → webview: opState'], Date.now() + 90000);
  const actions = cad
    ? [['inspect', 'click:measure-toggle'], ['model', 'op:addBox'], ['export', 'click:menu-export']]
    : [['inspect', 'inspect'], ['inspect', 'propertiesEditor'], ['mesh', 'exportSkin']];
  for (const size of [[1400, 900], [900, 600], [640, 480]]) {
    await app.evaluate(({ BaseWindow }, [width, height]) => {
      const win = BaseWindow.getAllWindows()[0];
      win.setMinimumSize(0, 0);
      win.setContentSize(width, height);
    }, size);
    for (const theme of ['vscode-dark', 'vscode-light', 'vscode-high-contrast']) {
      await page.evaluate(theme => {
        document.body.classList.remove('vscode-dark', 'vscode-light', 'vscode-high-contrast');
        document.body.classList.add(theme);
      }, theme);
      console.log(mode, size, theme, await page.evaluate(() => [innerWidth, innerHeight]));
      for (const [tab, action] of actions) {
        const tabButton = page.locator(cad ? `#ribbon-tabs [data-tab="${tab}"]` : `button[data-ribbon-tab="${tab}"]`);
        await tabButton.click({ timeout: 30000 });
        const control = page.locator(cad ? `#ribbon-groups button[data-item="${action}"]` : `#ribbon-body button[data-ribbon-action="${action}"]`).first();
        await check(control);
        if (action === 'inspect' || action === 'click:measure-toggle') {
          await control.press('Enter');
          await control.click();
          const clip = page.locator(cad ? '#clip-toggle' : '#cut-toggle');
          await check(clip);
          await clip.click();
          await clip.press('Enter');
        }
      }
    }
  }
  assert.deepEqual(errors, []);
});

async function check(control) {
  await control.click({ trial: true, timeout: 12000 });
  await control.focus();
  assert.ok(await control.evaluate(el => el.tabIndex >= 0 && el === document.activeElement), 'control takes keyboard focus');
}
