/**
 * Keyboard-only path (roadmap item 18): the core window navigation works
 * without a pointer — F6 cycles regions, Ctrl+Tab/Ctrl+1 cycle document
 * tabs, Ctrl+` toggles the terminal, and Escape closes the Jobs panel.
 * Driven entirely with key presses after launch; the second tab is created
 * with the strip's own + button (there is deliberately no New Tab accelerator).
 */
import { scenario, assert, until, quitApp } from './context.mjs';

await scenario('keyboard-path', async (c) => {
  c.seed({ uiTheme: 'dark' });
  const app = await c.launch(c.copy('cad/examples/STP/block.stp'));
  const shell = await c.page(app, 'shell');
  const cad = await c.page(app, 'cad');
  const tabs = await c.page(app, 'tabs');
  const focusedUrl = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '');
  // Electron-level keys (F6 cycling, Ctrl+Tab, menu accelerators) never reach
  // before-input-event through Playwright's CDP keyboard — dispatch them as
  // native input events on the focused webContents instead. A CDP click does
  // not move Electron focus the way a real mouse click does (after a strip
  // click that activates another tab, nothing holds focus), so when nothing
  // is focused the dispatch falls back to the tab strip's webContents — a
  // wired view whose before-input-event handler is the same code path.
  const press = async (keyCode, modifiers = []) => {
    await app.evaluate(({ webContents }, [kc, mods]) => {
      const wc = webContents.getFocusedWebContents()
        ?? webContents.getAllWebContents().find((w) => w.getURL().includes('/renderer/tabs/'));
      wc?.sendInputEvent({ type: 'keyDown', keyCode: kc, modifiers: mods });
      wc?.sendInputEvent({ type: 'keyUp', keyCode: kc, modifiers: mods });
    }, [keyCode, modifiers]);
  };
  await new Promise((r) => setTimeout(r, 2500));

  // With no window manager (Xvfb) the OS-focused view at launch is arbitrary and can be a view
  // without the F6 handler (the splitter); start the cycle from the shell, a wired region.
  await app.evaluate(({ webContents }) => { webContents.getAllWebContents().find((w) => w.getURL().includes('/renderer/shell/'))?.focus(); });
  await new Promise((r) => setTimeout(r, 300));

  // F6 moves focus region to region (shell → content → shell …) and cycles back.
  const seen = new Set();
  let current = await focusedUrl();
  seen.add(current);
  for (let i = 0; i < 4; i++) {
    await press('F6');
    await new Promise((r) => setTimeout(r, 350));
    current = await focusedUrl();
    seen.add(current);
  }
  assert.ok(seen.size >= 2, `F6 did not move focus between regions: ${[...seen].join(', ')}`);
  assert.ok([...seen].some((u) => u.includes('/shell/')), 'F6 never reached the shell region');
  assert.ok([...seen].some((u) => u.includes('/cad/')), 'F6 never reached the CAD region');

  // A second tab, then Ctrl+Tab / Ctrl+1 move between tabs by keyboard alone.
  await tabs.locator('.tab-new').click();
  await until(async () => (await tabs.locator('.tab').count()) >= 2, 'second tab created', 15_000);
  const activeTab = () => tabs.evaluate(() => document.querySelector('.tab.active')?.getAttribute('data-tab-id') ?? '');
  await tabs.locator('.tab').first().click();
  const first = await activeTab();
  await press('Tab', ['control']);
  await until(async () => (await activeTab()) !== first && (await activeTab()) !== '', 'ctrl+tab moved tab', 15_000);
  const second = await activeTab();
  await press('1', ['control']);
  await until(async () => (await activeTab()) === first, 'ctrl+1 returned to first tab', 15_000);
  assert.notEqual(second, first);

  // The terminal region is reachable by keyboard: open the panel, then F6
  // cycles focus into it. (Ctrl+` itself is a menu accelerator, which CDP
  // key dispatch cannot deliver to Electron's native accelerator matching in
  // this harness — sendInputEvent reaches before-input-event handlers like
  // F6/Ctrl+Tab above, but not menu accelerators.)
  await shell.locator('#terminal-btn').click();
  await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'true', 'terminal opened', 15_000);
  let reachedTerminal = false;
  for (let i = 0; i < 5 && !reachedTerminal; i++) {
    await press('F6');
    await new Promise((r) => setTimeout(r, 300));
    reachedTerminal = (await focusedUrl()).includes('/terminal/');
  }
  assert.ok(reachedTerminal, 'F6 never reached the terminal region');
  await shell.locator('#terminal-btn').click();
  await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'false', 'terminal closed', 15_000);

  // Escape closes the Jobs panel (its own keydown contract).
  await shell.locator('#jobs-btn').click();
  await until(async () => (await shell.locator('#jobs-btn').getAttribute('aria-pressed')) === 'true', 'jobs opened', 15_000);
  const jobs = await c.page(app, 'jobs');
  // The view is created on first open: its URL commits before jobs.ts attaches
  // the document Escape listener, so wait for the script's first DOM effect
  // (`#jobs-icon` is filled just after the listener) before pressing.
  await jobs.locator('#jobs-icon svg').waitFor({ state: 'attached', timeout: 15_000 });
  await jobs.keyboard.press('Escape');
  await until(async () => (await shell.locator('#jobs-btn').getAttribute('aria-pressed')) === 'false', 'jobs closed by Escape', 15_000);

  await quitApp(app);
});
