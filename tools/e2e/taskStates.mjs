/**
 * Task-state corpus (roadmap item 20b): named states of the real app, each
 * captured as a screenshot (a test-results artifact, not a baseline) plus a
 * JSON record of the enabled menu leaves with their labels, the shell
 * buttons' pressed states and the focused page. The JSON records are
 * committed under test/fixtures/task-states/ and diffed here on every run —
 * a change that disables a command or moves a panel shows up as a reviewable
 * diff. Regenerate deliberately with KKSS_UPDATE_TASK_STATES=1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, quitApp } from './context.mjs';
import { root, until } from '../e2eShared.mjs';

const FIXTURES = path.join(root, 'test', 'fixtures', 'task-states');
const UPDATE = process.env.KKSS_UPDATE_TASK_STATES === '1';

/** Enabled state of every native-menu leaf, flattened with its menu path. */
async function menuRecord(app) {
  return app.evaluate(({ Menu }) => {
    const out = [];
    const clean = (label) => (label ?? '').replace(/^&/, '').replace(/&/g, '');
    const walk = (items, prefix) => {
      for (const item of items) {
        const label = clean(item.label) || (item.role ? String(item.role) : '');
        const here = prefix ? `${prefix} > ${label}` : label;
        if (item.submenu) walk(item.submenu.items, here);
        else if (label) out.push({ path: here, label, enabled: item.enabled });
      }
    };
    walk(Menu.getApplicationMenu()?.items ?? [], '', out);
    return out;
  });
}

async function shellState(shell) {
  return shell.evaluate(() => {
    const pressed = (id) => document.getElementById(id)?.getAttribute('aria-pressed') ?? null;
    const active = (id) => document.getElementById(id)?.classList.contains('active') ?? false;
    return {
      panels: { terminal: pressed('terminal-btn'), chat: pressed('chat-btn'), jobs: pressed('jobs-btn'), study: pressed('study-btn'), project: pressed('project-btn') },
      modes: { cad: active('mode-cad'), mesh: active('mode-mesh'), home: active('home-btn') },
    };
  });
}

await scenario('task-states', async (c) => {
  c.seed({ uiTheme: 'dark' });
  const shotsDir = path.join(root, 'test-results', 'task-states');
  fs.mkdirSync(shotsDir, { recursive: true });
  const records = {};

  const capture = async (name, app, pageName, page) => {
    const shell = await c.page(app, 'shell');
    const focusedUrl = await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '').catch(() => '');
    const record = {
      name,
      focusedPage: focusedUrl.replace(/^kkss:\/\/app\//, ''),
      ...(await shellState(shell)),
      menu: await menuRecord(app),
    };
    records[name] = record;
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  };

  // 1. First run: fresh profile, Home, nothing open.
  {
    const app = await c.launch(undefined);
    const home = await c.page(app, 'home');
    await until(async () => (await home.locator('#home').count()) === 1, 'home ready', 60_000).catch(() => {});
    await capture('first-run-home', app, 'home', home);
    await quitApp(app);
  }
  // 2. A CAD model open.
  {
    const app = await c.launch(c.copy('cad/examples/STP/block.stp'));
    const cad = await c.page(app, 'cad');
    await until(async () => (await cad.evaluate(() => document.querySelector('#viewport canvas') !== null || document.body.innerText.length > 0)), 'cad page', 60_000).catch(() => {});
    await new Promise((r) => setTimeout(r, 3000));
    await capture('cad-open', app, 'cad', cad);
    await quitApp(app);
  }
  // 3. A mesh open.
  {
    const app = await c.launch(c.copy('mesh/example/MDPA/double_arch.mdpa'));
    const mesh = await c.page(app, 'mesh');
    await new Promise((r) => setTimeout(r, 3000));
    await capture('mesh-open', app, 'mesh', mesh);
    await quitApp(app);
  }
  // 4. Terminal panel open over a mesh.
  {
    const app = await c.launch(c.copy('mesh/example/MDPA/double_arch.mdpa'));
    const shell = await c.page(app, 'shell');
    await shell.locator('#terminal-btn').click();
    await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'true', 'terminal pressed', 15_000);
    const terminal = await c.page(app, 'terminal');
    await capture('terminal-open', app, 'terminal', terminal);
    await quitApp(app);
  }
  // 5. Chat panel open (no conversation yet).
  {
    const app = await c.launch(undefined);
    const shell = await c.page(app, 'shell');
    await shell.locator('#chat-btn').click();
    await until(async () => (await shell.locator('#chat-btn').getAttribute('aria-pressed')) === 'true', 'chat pressed', 15_000);
    const chat = await c.page(app, 'chat');
    await capture('chat-open', app, 'chat', chat);
    await quitApp(app);
  }
  // 6. Jobs panel open (Kratos server not started; setup state is the state).
  {
    const app = await c.launch(undefined);
    const shell = await c.page(app, 'shell');
    await shell.locator('#jobs-btn').click();
    await until(async () => (await shell.locator('#jobs-btn').getAttribute('aria-pressed')) === 'true', 'jobs pressed', 15_000);
    const jobs = await c.page(app, 'jobs');
    await capture('jobs-open', app, 'jobs', jobs);
    await quitApp(app);
  }

  fs.mkdirSync(FIXTURES, { recursive: true });
  for (const [name, record] of Object.entries(records)) {
    const file = path.join(FIXTURES, `${name}.json`);
    const text = JSON.stringify(record, null, 2) + '\n';
    if (UPDATE) {
      fs.writeFileSync(file, text);
    } else {
      const committed = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
      assert.equal(text, committed, `task-state "${name}" drifted from its committed record (regenerate with KKSS_UPDATE_TASK_STATES=1 after reviewing the diff)`);
    }
  }
  console.log(`captured ${Object.keys(records).length} task states${UPDATE ? ' (records updated)' : ''}`);
});
