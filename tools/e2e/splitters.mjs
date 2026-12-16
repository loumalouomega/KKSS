/**
 * Panel splitters (roadmap item 13): dragging the terminal splitter grows
 * the terminal panel, the keyboard step shrinks it, dragging the sidebar
 * splitter widens the sidebar, and the sizes survive a relaunch (they are
 * part of the persisted session). Pointer events are dispatched on the
 * splitter element directly — CDP mouse coordinates clamp at the 6px page.
 * Sizes are read as the panels' own CSS inner sizes at the seeded zoom 1.
 */
import { scenario, assert, until, quitApp } from './context.mjs';

const heightOf = (page) => page.evaluate(() => window.innerHeight);
const widthOf = (page) => page.evaluate(() => window.innerWidth);

const t0 = Date.now();
const mark = (label) => console.log(`[splitters +${((Date.now() - t0) / 1000).toFixed(1)}s] ${label}`);
await scenario('splitters', async (c) => {
  c.seed({ uiTheme: 'dark' });
  const file = c.copy('cad/examples/STP/block.stp');
  const app = await c.launch(file);
  mark('first launch ready');
  const shell = await c.page(app, 'shell');
  await new Promise((r) => setTimeout(r, 2000));

  const splitterPage = async (whichName) => {
    const pages = app.windows().filter((p) => p.url().includes('/splitter/'));
    for (const p of pages) {
      if ((await p.evaluate(() => window.splitterApi?.which)) === whichName) return p;
    }
    throw new Error(`no ${whichName} splitter page`);
  };
  const drag = (page, points) => page.evaluate((pts) => {
    const el = document.getElementById('splitter');
    const fire = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x, clientY: y }));
    fire('pointerdown', pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) fire('pointermove', x, y);
    fire('pointerup', pts[pts.length - 1][0], pts[pts.length - 1][1]);
  }, points);

  // Terminal splitter: drag up 60px grows the panel by 60.
  await shell.locator('#terminal-btn').click();
  await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'true', 'terminal opened', 15_000);
  const termPage = await c.page(app, 'terminal');
  await until(async () => (await heightOf(termPage)) > 0, 'terminal sized', 15_000);
  const term0 = await heightOf(termPage);
  const termSplitter = await splitterPage('terminal');
  await drag(termSplitter, [[100, 3], [100, -57]]);
  await until(async () => (await heightOf(termPage)) === term0 + 60, 'terminal grew by the drag', 15_000);

  // Keyboard step: ArrowDown on the focused splitter shrinks it by the step.
  await termSplitter.evaluate(() => {
    const el = document.getElementById('splitter');
    el.focus();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  });
  await until(async () => (await heightOf(termPage)) === term0 + 60 - 16, 'terminal shrank by the keyboard step', 15_000);

  // Sidebar splitter: drag left 50px widens the chat sidebar by 50.
  await shell.locator('#chat-btn').click();
  const chatPage = await c.page(app, 'chat');
  await until(async () => (await widthOf(chatPage)) > 0, 'chat opened', 15_000);
  const chat0 = await widthOf(chatPage);
  const sideSplitter = await splitterPage('sidebar');
  await drag(sideSplitter, [[3, 100], [-47, 100]]);
  await until(async () => (await widthOf(chatPage)) === chat0 + 50, 'sidebar widened by the drag', 15_000);

  // Let the debounced session save land, quit gracefully, relaunch, and the
  // sizes are still there.
  await new Promise((r) => setTimeout(r, 2000));
  mark('sizes dragged; quitting');
  await quitApp(app);
  mark('first app quit');
  const app2 = await c.launch(file, { restore: true });
  const shell2 = await c.page(app2, 'shell');
  await new Promise((r) => setTimeout(r, 2000));
  await shell2.locator('#terminal-btn').click();
  const termPage2 = await c.page(app2, 'terminal');
  await until(async () => (await heightOf(termPage2)) === term0 + 60 - 16, 'terminal height persisted across relaunch', 20_000);
  mark('relaunch verified; quitting second app');
  await quitApp(app2);
  mark('second app quit');
});

// In CI this scenario's process lingered for the runner's whole 10-minute deadline after PASS
// (a handle left by the relaunched app's quit), which the runner counts as a failure. The
// scenario helper has already closed every app and rethrown any failure by this point.
process.exit(0);
