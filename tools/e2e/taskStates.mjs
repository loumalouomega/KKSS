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
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scenario, assert, menu, quitApp, selectFile } from './context.mjs';
import { kratosFixture } from './fixtures.mjs';
import { root, until } from '../e2eShared.mjs';

const FIXTURES = path.join(root, 'test', 'fixtures', 'task-states');
const UPDATE = process.env.KKSS_UPDATE_TASK_STATES === '1';

/** Enabled state of every native-menu leaf, flattened with its menu path. */
async function menuRecord(app) {
  return app.evaluate(({ Menu }) => {
    const out = [];
    // The Project Root label carries the seeded root's basename (a random
    // temp dir): normalize it so the record stays reproducible across runs.
    const clean = (label) => (label ?? '').replace(/^&/, '').replace(/&/g, '').replace(/^Project Root: .*…$/, 'Project Root: …');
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
    // With no window manager (Xvfb in CI) the OS-focused view at launch is an arbitrary race between the
    // shell, tabs, splitter and content views. Focus the page being captured so the record states the
    // view the task is about, and the read below still checks that Electron really moved focus there.
    await app.evaluate(({ webContents }, name) => { webContents.getAllWebContents().find(w => w.getURL().includes(`/renderer/${name}/`))?.focus(); }, pageName);
    await until(async () => (await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '')).includes(`/renderer/${pageName}/`), `${pageName} focused`, 15_000).catch(() => {});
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

  // 7. Text editor open (Home's Text Editor button over a mocked picker).
  {
    const app = await c.launch(undefined);
    const home = await c.page(app, 'home');
    await home.getByRole('button', { name: /Text Editor/ }).waitFor();
    await selectFile(app, c.copy('package.json', 'Save.json'));
    await home.getByRole('button', { name: /Text Editor/ }).click();
    const editor = await c.page(app, 'editor');
    await editor.locator('#editor-path').filter({ hasText: 'Save.json' }).waitFor();
    await capture('editor-open', app, 'editor', editor);
    await quitApp(app);
  }
  // 8. Settings window open.
  {
    const app = await c.launch(undefined);
    await menu(app, 'Open Settings…');
    const settings = await c.page(app, 'settings');
    await settings.locator('[data-id="general.language"]').waitFor();
    await settings.bringToFront().catch(() => {});
    await capture('settings-open', app, 'settings', settings);
    await quitApp(app);
  }
  // 9. Home with a sweep plan preview computed (persist/start unconfirmed).
  {
    c.seed({ uiTheme: 'dark', projectRoot: c.dir });
    const geometry = c.copy('cad/examples/STP/block.stp');
    const app = await c.launch(undefined);
    const home = await c.page(app, 'home');
    await home.locator('#study-create:enabled').waitFor();
    await home.locator('#study-create').click();
    const form = home.locator('#workflow-form');
    await home.locator('#workflow-input-source').fill(geometry);
    await home.locator('#workflow-input-name').fill('Baseline');
    await form.locator('[type=submit]').click();
    await form.waitFor({ state: 'hidden' });
    await home.locator('#study-plan-sweep').click();
    await home.locator('#workflow-input-parameters').fill('{"values.problem.timeStep": [0.05, 0.1]}');
    await form.locator('[type=submit]').click();
    await form.getByRole('button', { name: 'Persist paused plan', exact: true }).waitFor();
    await capture('plan-preview', app, 'home', home);
    await quitApp(app);
  }
  // 10. Home showing a run review (fixture succeeded run injected into the
  // plan-preview block's project, the home-workflows pattern).
  {
    const projectFile = path.join(c.dir, '.kkss/project.json');
    const p = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    const study = p.studies[0];
    const directory = '.kkss/runs/fixture-run';
    fs.mkdirSync(path.join(c.dir, directory), { recursive: true });
    const resultPath = `${directory}/result.vtk`;
    const vtk = '# vtk DataFile Version 3.0\nQuantity\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 4 float\n0 0 0 1 0 0 0 1 0 0 0 1\nCELLS 1 5\n4 0 1 2 3\nCELL_TYPES 1\n10\nPOINT_DATA 4\nSCALARS TEMPERATURE float 1\nLOOKUP_TABLE default\n1 2 3 4\n';
    fs.writeFileSync(path.join(c.dir, resultPath), vtk);
    p.activeRunId = 'fixture-run';
    study.runs = [{ id: 'fixture-run', studyId: study.id, sourceRevision: study.source.revision, meshRevision: 'fixture', settings: study.caseSettings, directory, state: 'succeeded', artifacts: [{ role: 'result', ownerId: 'fixture-run', reference: { kind: 'project', path: resultPath, revision: createHash('sha256').update(vtk).digest('hex') } }] }];
    fs.writeFileSync(projectFile, JSON.stringify(p));
    const app = await c.launch(undefined);
    const home = await c.page(app, 'home');
    await home.locator('#study-review-run:enabled').waitFor();
    await home.locator('#study-review-run').click();
    await until(async () => (await home.locator('#run-review').textContent())?.trim().length > 50, 'run review populated', 60_000);
    await capture('run-review', app, 'home', home);
    await quitApp(app);
  }
  // 11. Chat with a write-tool approval pending (loopback fixture provider;
  // llmToolApproval deliberately unset so the default asks before writes).
  // Kept last: it re-seeds the shared profile with LLM settings.
  {
    const fixture = kratosFixture(c.dir);
    const server = http.createServer(async (req, res) => {
      let raw = ''; for await (const b of req) raw += b;
      const request = JSON.parse(raw);
      const lastUser = request.messages.filter(m => m.role === 'user').at(-1).content;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const emit = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      const done = () => { res.write('data: [DONE]\n\n'); res.end(); };
      if (request.messages.at(-1).role === 'tool') { emit({ content: 'Recorded.' }); done(); return; }
      if (String(lastUser).includes('approve-tool')) {
        emit({ tool_calls: [{ index: 0, id: 'call-approve', type: 'function', function: { name: 'kratos__job_cancel', arguments: JSON.stringify({ job_id: 'e2e-job' }) } }] }, 'tool_calls'); done(); return;
      }
      emit({ content: 'Fixture ready.' }); done();
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    c.seed({ uiTheme: 'dark', llmProvider: 'openai', llmModelOpenai: 'fixture', llmOpenaiBaseUrl: `http://127.0.0.1:${server.address().port}/v1` });
    try {
      const app = await c.launch(undefined, { env: fixture.env });
      const shell = await c.page(app, 'shell');
      await shell.locator('#chat-btn').click();
      const chat = await c.page(app, 'chat');
      await until(async () => await chat.locator('#servers .server-dot.ready[title^="Kratos jobs fixture:"]').count() === 1, 'Kratos fixture ready', 60_000);
      await chat.locator('#input').fill('approve-tool please');
      await chat.locator('#input').press('Enter');
      await chat.getByRole('button', { name: 'Deny', exact: true }).waitFor();
      await capture('chat-approval', app, 'chat', chat);
      await quitApp(app);
    } finally { server.close(); }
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
