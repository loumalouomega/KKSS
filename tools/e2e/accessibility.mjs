import fs from 'node:fs';
import axe from 'axe-core';
import { scenario, assert, menu, until, quitApp, selectFile } from './context.mjs';
import { kratosFixture } from './fixtures.mjs';
const spanish = JSON.parse(fs.readFileSync(new URL('../../app/shared/i18n/es.json', import.meta.url)));
for (const language of ['en', 'es']) await scenario(`accessibility-${language}`, async c => {
  const text = value => language === 'es' ? spanish[value] ?? value : value;
  const fixture = kratosFixture(c.dir);
  c.seed({ uiLanguage: language, uiTheme: 'dark' });
  const app = await c.launch(undefined, { env: fixture.env });
  const home = await c.page(app, 'home');
  const shell = await c.page(app, 'shell');
  const scan = async (page, name) => {
    // The page's own localize() sets <html lang> at DOMContentLoaded; a slow
    // CI start (or a view still finishing its first load) can carry the
    // static "en" when the scan arrives — wait for the language to land
    // instead of asserting one immediate read (the same CI-only load race the
    // focusKey re-sends below exist for: run 39031742791's es leg read the
    // freshly opened jobs page before its localize had run).
    await until(async () => (await page.locator('html').getAttribute('lang')) === language, `${name} language`);
    await page.evaluate(axe.source);
    const result = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map(v => ({id: v.id, targets: v.nodes.map(n => n.target)})));
    console.log(`SCAN ${language} ${name}`);
    assert.deepEqual(result, [], `${language} ${name}: ${JSON.stringify(result)}`);
  };
  // CDP keyboard events bypass Electron's before-input-event and native menus.
  // Deliver real Electron input to the currently focused view instead.
  const key = async sequence => app.evaluate(({webContents}, sequence) => {
    const parts = sequence.split('+'); const keyCode = parts.pop();
    const modifiers = parts.map(p => p.toLowerCase());
    let wc = webContents.getFocusedWebContents();
    // The 6px splitter overlays can hold OS focus under Xvfb (no window manager) but have no F6
    // handler, so the key would be lost for good: route it through the shell, a wired region.
    if (!wc || wc.getURL().includes('/renderer/splitter/')) wc = webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/shell/')) ?? wc;
    if (!wc) throw new Error('No focused view for ' + sequence);
    wc.sendInputEvent({type: 'keyDown', keyCode, modifiers});
    wc.sendInputEvent({type: 'keyUp', keyCode, modifiers});
    return {focused: wc.getURL(), windows: webContents.getAllWebContents().map(w => w.getURL()), hit: webContents.getFocusedWebContents()?.getURL()};
  }, sequence);
  const focusedView = async () => app.evaluate(({webContents}) => webContents.getAllWebContents().find(w => w.isFocused())?.getURL());
  // F6/Shift+F6 travels through the main-process before-input-event handler.
  // A single sendInputEvent can land while focus is still settling (the
  // previous transition's webContents.focus() + kkss:focus round-trip), in
  // which case the key is consumed by the wrong view and the single 30s
  // `until` below never recovers — CI run 37985153382 timed out exactly this
  // way on accessibility-es chat → editor. Re-send until the expected view
  // holds focus so one lost keystroke cannot fail the whole job.
  const focusKey = async (sequence, pattern, label, timeout = 30_000) => {
    const end = Date.now() + timeout;
    let last = '';
    while (Date.now() < end) {
      last = (await focusedView()) ?? '';
      if (pattern.test(last)) return;
      await key(sequence);
      const settle = Date.now() + 2000;
      while (Date.now() < settle) {
        last = (await focusedView()) ?? '';
        if (pattern.test(last)) return;
        await new Promise(r => setTimeout(r, 100));
      }
    }
    const windows = await app.evaluate(({webContents}) => webContents.getAllWebContents().map(w => w.getURL()));
    throw new Error(`Timed out: ${label} (last focus: ${last || '<none>'}; windows: ${windows.join(', ')})`);
  };
  await home.getByRole('button', {name: new RegExp(text('Text Editor'))}).waitFor();
  // Start at the actual focused Home control; enter the editor using only keys.
  await app.evaluate(({BaseWindow}) => BaseWindow.getAllWindows()[0].focus());
  await focusKey('F6', /\/home\//, 'Home focus');
  for (let i = 0; i < 12; i++) {
    if (await home.evaluate(() => document.activeElement?.matches('#menu button:nth-child(3)'))) break;
    await home.keyboard.press('Tab');
  }
  assert.equal(await home.evaluate(() => document.activeElement?.matches('#menu button:nth-child(3)')), true);
  await selectFile(app, c.copy("package.json", "Save.json"));
  await home.locator('#menu button:nth-child(3)').press('Enter');
  const editor = await c.page(app, 'editor');
  await until(async () => /\/editor\//.test(await focusedView() ?? ''), 'keyboard Home → editor');
  await editor.locator('#editor-path').filter({hasText: 'Save.json'}).waitFor();
  await focusKey('F6', /\/shell\//, 'focus transition');
  await focusKey('Shift+F6', /\/editor\//, 'focus transition');
  for (let i = 0; i < 16 && await shell.evaluate(() => document.activeElement?.id) !== 'terminal-btn'; i++) await shell.keyboard.press('Tab');
  assert.equal(await shell.evaluate(() => document.activeElement?.id), 'terminal-btn');
  await shell.locator('#terminal-btn').press('Enter');
  const terminal = await c.page(app, 'terminal');
  await until(async () => /\/terminal\//.test(await focusedView() ?? ''), 'terminal focus');
  await focusKey('Shift+F6', /\/editor\//, 'terminal to editor');
  await focusKey('Shift+F6', /\/shell\//, 'editor to shell');
  for (let i = 0; i < 16 && await shell.evaluate(() => document.activeElement?.id) !== 'terminal-btn'; i++) await shell.keyboard.press('Tab');
  await shell.locator('#terminal-btn').press('Enter');
  await until(async () => /\/shell\//.test(await focusedView() ?? ''), 'terminal restores shell');
  await focusKey('F6', /\/editor\//, 'shell to editor');
  await focusKey('F6', /\/shell\//, 'editor to shell');
  for (let i = 0; i < 16 && await shell.evaluate(() => document.activeElement?.id) !== 'chat-btn'; i++) await shell.keyboard.press('Tab');
  assert.equal(await shell.evaluate(() => document.activeElement?.id), 'chat-btn');
  await shell.locator('#chat-btn').press('Enter');
  const chat = await c.page(app, 'chat');
  await until(async () => /\/chat\//.test(await focusedView() ?? ''), 'chat focus');
  await focusKey('Shift+F6', /\/editor\//, 'focus transition');
  await focusKey('F6', /\/chat\//, 'focus transition');
  await focusKey('Shift+F6', /\/editor\//, 'chat to editor');
  await focusKey('Shift+F6', /\/shell\//, 'editor to shell');
  await shell.locator('#chat-btn').press('Enter');
  await until(async () => /\/shell\//.test(await focusedView() ?? ''), 'chat restores shell');
  // The study panel sits between Chat and Jobs in the Tab order; it also closes on Escape.
  for (let i = 0; i < 16 && await shell.evaluate(() => document.activeElement?.id) !== 'study-btn'; i++) await shell.keyboard.press('Tab');
  assert.equal(await shell.evaluate(() => document.activeElement?.id), 'study-btn');
  await shell.locator('#study-btn').press('Enter');
  const study = await c.page(app, 'study');
  await until(async () => /\/study\//.test(await focusedView() ?? ''), 'study focus');
  await scan(study, 'study');
  await focusKey('Escape', /\/shell\//, 'study restores shell');
  // Jobs has a toolbar route. Reach it with the shell's Tab order.

  for (let i = 0; i < 16 && await shell.evaluate(() => document.activeElement?.id) !== 'jobs-btn'; i++) await shell.keyboard.press('Tab');
  assert.equal(await shell.evaluate(() => document.activeElement?.id), 'jobs-btn');
  await shell.locator('#jobs-btn').press('Enter');
  const jobs = await c.page(app, 'jobs');
  await until(async () => /\/jobs\//.test(await focusedView() ?? ''), 'jobs focus');
  await scan(jobs, 'jobs');
  await focusKey('Escape', /\/shell\//, 'jobs restores shell');
  // Native menu actions open auxiliary windows; their content remains keyboard accessible.
  await menu(app, text('Open Settings…'));
  const settings = await c.page(app, 'settings');
  await settings.locator('[data-id="general.language"]').waitFor();
  assert.equal(await settings.locator('[data-id="general.language"] select').inputValue(), language);
  assert.match(await settings.locator('[data-id="general.language"]').textContent(), new RegExp(text('Applies on the next start')));
  const themeNames = ['Dark', 'Light', 'High contrast (dark)', 'High contrast (light)'];
  for (const theme of themeNames) {
    await menu(app, text(theme));
    for (const [name, page] of [['home', home], ['shell', shell], ['editor', editor], ['chat', chat], ['settings', settings]]) await scan(page, `${name}/${theme}`);
    // The MCP manager replaces the conversation while open: scan it in every theme too.
    await chat.locator('#mcp-btn').click(); await chat.locator('#mcp-panel').waitFor(); await scan(chat, `chat-mcp/${theme}`);
    await chat.locator('#mcp-close').click();
  }
  await menu(app, text('About KKSS…')); const about = await c.page(app, 'about'); await scan(about, 'about');
  await key('Escape');
  await menu(app, text("What's New…")); const news = await c.page(app, 'whatsnew'); await scan(news, 'whatsnew'); await key('Escape');
  // Persist a different locale, with no live mutation, then verify it after restart.
  const next = language === 'en' ? 'es' : 'en';
  await settings.locator('[data-id="general.language"] select').selectOption(next);
  assert.equal(await settings.locator('html').getAttribute('lang'), language);
  await quitApp(app);
  const restarted = await c.launch(undefined, { env: fixture.env });
  const restartedHome = await c.page(restarted, 'home');
  await until(async () => await restartedHome.locator('html').getAttribute('lang') === next, 'persisted language after restart');
});
