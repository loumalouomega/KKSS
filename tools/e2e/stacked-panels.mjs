/**
 * Stacked right panels (roadmap item 13): opening a second panel on a tall
 * window stacks it below the first instead of replacing it; shrinking the
 * window below the stack threshold collapses back to the top panel only
 * (the other's open state is kept); enlarging restores the stack; and a
 * stacked pair persists across relaunch via the session. Visibility and
 * heights are read from the views' own bounds/visible state (the pages'
 * visibilityState does not reflect WebContentsView hiding).
 */
import { scenario, assert, until, quitApp } from './context.mjs';

const viewState = (app, urlPart) => app.evaluate(({ BaseWindow }, part) => {
  const find = (view) => {
    if (typeof view.webContents?.getURL === 'function' && view.webContents.getURL().includes(part)) return view;
    for (const child of view.children ?? []) {
      const hit = find(child);
      if (hit) return hit;
    }
    return null;
  };
  for (const win of BaseWindow.getAllWindows()) {
    const hit = find(win.contentView);
    if (hit) return { visible: hit.getVisible(), height: hit.getBounds().height };
  }
  return null;
}, urlPart);

await scenario('stacked-panels', async (c) => {
  c.seed({ uiTheme: 'dark' });
  const file = c.copy('cad/examples/STP/block.stp');
  const app = await c.launch(file);
  const shell = await c.page(app, 'shell');
  await new Promise((r) => setTimeout(r, 2000));
  // Pin a tall window: the default size lands the sidebar near the stack
  // threshold, and the display's work area varies.
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1400, 1000));
  await new Promise((r) => setTimeout(r, 600));

  // Study first (top), then Chat stacks below it on the tall window.
  await shell.locator('#study-btn').click();
  await until(async () => (await shell.locator('#study-btn').getAttribute('aria-pressed')) === 'true', 'study opened', 15_000);
  await shell.locator('#chat-btn').click();
  await until(async () => (await shell.locator('#chat-btn').getAttribute('aria-pressed')) === 'true', 'chat opened', 15_000);
  await until(async () => {
    const s = await viewState(app, '/renderer/study/');
    const ch = await viewState(app, '/renderer/chat/');
    return s?.visible === true && ch?.visible === true;
  }, 'both panels stacked visible', 15_000);
  const studyBox = await viewState(app, '/renderer/study/');
  const chatBox = await viewState(app, '/renderer/chat/');
  assert.ok(studyBox.height > chatBox.height, `top panel taller than bottom (${studyBox.height} vs ${chatBox.height})`);
  const share = studyBox.height / (studyBox.height + chatBox.height);
  assert.ok(Math.abs(share - 0.55) <= 0.03, `stack splits the sidebar 55/45 (share ${share.toFixed(2)} of ${studyBox.height}+${chatBox.height})`);

  // Shrink below the stack threshold: only the top (study) stays on screen.
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1100, 600));
  await until(async () => (await viewState(app, '/renderer/chat/'))?.visible === false, 'chat hidden when collapsed', 15_000);
  assert.equal((await viewState(app, '/renderer/study/')).visible, true, 'study remains visible when collapsed');

  // Grow tall again: the kept-open chat returns below the study.
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1360, 860));
  await until(async () => (await viewState(app, '/renderer/chat/'))?.visible === true, 'chat restored when tall again', 15_000);

  // Persist across relaunch: still stacked after restore.
  await new Promise((r) => setTimeout(r, 1500));
  await quitApp(app);
  const app2 = await c.launch(file, { restore: true });
  const shell2 = await c.page(app2, 'shell');
  await new Promise((r) => setTimeout(r, 2500));
  await until(async () => (await viewState(app2, '/renderer/study/'))?.visible === true
    && (await viewState(app2, '/renderer/chat/'))?.visible === true, 'stacked pair restored', 25_000);
  assert.equal(await shell2.locator('#study-btn').getAttribute('aria-pressed'), 'true');
  assert.equal(await shell2.locator('#chat-btn').getAttribute('aria-pressed'), 'true');
  await quitApp(app2);
});
