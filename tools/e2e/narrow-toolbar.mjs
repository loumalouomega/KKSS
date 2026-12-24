/**
 * The toolbar at 1280 and 800 px in every theme, at its most crowded: a long document
 * name, a chosen project folder and Stop run showing. Nothing may overflow,
 * overlap or need scrolling, so Stop and every command stay reachable.
 */
import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, until, quitApp } from './context.mjs';
import { layoutProblems, resizeWindow, unnamedControls } from './layoutAudit.mjs';

const measure = () => {
  const bar = document.getElementById('shell');
  const controls = [...bar.querySelectorAll('button, select')].filter(el => el.checkVisibility() && el.getBoundingClientRect().width > 0);
  const out = [];
  if (bar.scrollWidth > bar.clientWidth) out.push(`the toolbar scrolls by ${bar.scrollWidth - bar.clientWidth} px`);
  for (const [i, a] of controls.entries()) {
    const r = a.getBoundingClientRect();
    if (r.left < 0 || r.right > innerWidth) out.push(`${a.id} leaves the window`);
    for (const b of controls.slice(i + 1)) {
      const s = b.getBoundingClientRect();
      if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1) out.push(`${a.id} overlaps ${b.id}`);
    }
  }
  return out;
};

await scenario('narrow-toolbar', async (c) => {
  const long = 'a-very-long-case-name-for-the-obstacle-flow-study-with-refinement.stp';
  for (const [uiTheme, uiLanguage] of [['dark', 'en'], ['light', 'es'], ['hcDark', 'es'], ['hcLight', 'en']]) {
    const file = c.copy('cad/examples/STP/block.stp', long);
    const folder = path.dirname(file), root = path.join(folder, 'a-project-folder-with-a-long-name');
    fs.mkdirSync(root, { recursive: true });
    c.seed({ uiTheme, uiLanguage, projectRoot: root });
    const app = await c.launch(file);
    const shell = await c.page(app, 'shell');
    const tabs = await c.page(app, 'tabs');
    await until(async () => (await tabs.locator('body').innerText()).includes('a-very-long'), 'the tab shows the long name', 20_000);
    for (const [width, mode] of [[1280, 'cad'], [1280, 'mesh'], [800, 'cad'], [800, 'mesh']]) {
      await resizeWindow(app, [shell], width);
      // Switching stage from the keyboard leaves focus on the control used.
      await shell.locator(`#mode-${mode}`).press('Enter');
      await until(async () => (await shell.locator(`#mode-${mode}`).getAttribute('aria-selected')) === 'true', `${mode} selected`, 20_000);
      assert.equal(await shell.evaluate(() => document.activeElement?.id), `mode-${mode}`);
      // Stop run as it looks with a solve running.
      await app.evaluate(({ webContents }) => {
        for (const w of webContents.getAllWebContents()) if (w.getURL().includes('/shell/')) w.send('shell:toWebview', { type: 'jobs', active: 2, visible: false, stale: false, stoppable: 2 });
      });
      await shell.locator('#run-stop-btn').waitFor();
      const problems = [...await shell.evaluate(measure), ...await layoutProblems(shell), ...await unnamedControls(shell)];
      assert.deepEqual(problems, [], `${uiTheme} ${uiLanguage} ${width}px ${mode}:\n${problems.join('\n')}`);
    }
    await quitApp(app);
  }
});
