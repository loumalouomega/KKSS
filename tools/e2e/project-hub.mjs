import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { scenario, assert, until } from './context.mjs';

await scenario('project-hub', async c => {
  const projectRoot = path.join(c.dir, 'project');
  const room = path.join(c.dir, 'room');
  fs.mkdirSync(projectRoot);
  fs.mkdirSync(room);
  const uiTheme = process.env.KKSS_HUB_THEME ?? (process.env.KKSS_SESSION_SHOT ? 'dark' : 'light');
  c.seed({ projectRoot, uiTheme });
  const app = await c.launch();
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1460, 1080));
  const shell = await c.page(app, 'shell');
  await shell.locator('#mode-cad, [data-mode=cad]').first().click();
  await shell.locator('#project-btn').click();
  const panel = await c.page(app, 'project');
  const click = name => panel.getByRole('button', { name, exact: true }).first().click({ timeout: 10000 });
  await click('Hub');
  await panel.getByText('Hex block').waitFor();
  const previews = panel.locator('.simulation-card img:visible');
  assert.equal(await previews.count(), 3);
  const matches = await previews.evaluateAll(async images => Promise.all(images.map(async image => {
    await image.decode();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, -200, -10);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return getComputedStyle(image.closest('article')).backgroundColor === `rgb(${r}, ${g}, ${b})`;
  })));
  assert.ok(matches.every(Boolean), 'simulation captures match the active card background');
  if (process.env.KKSS_HUB_SHOT) {
    await panel.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    await panel.locator('.hub-mark').hover();
    await panel.screenshot({ path: process.env.KKSS_HUB_SHOT });
  }
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, c.dir);
  await click('Preview Stationary heat conduction');
  await panel.locator('.featured').getByText('Stationary heat conduction').waitFor();
  await click('Create project · Structural cantilever');
  await panel.getByText(/Created .*structural-/).waitFor();
  const starter = path.join(c.dir, fs.readdirSync(c.dir).find(name => name.startsWith('structural-')));
  assert.ok(fs.existsSync(path.join(starter, '.kkss/project.json')));
  await panel.locator('.hub-grid .hub-card').filter({ hasText: 'reducer' }).click();
  await click('Top');
  await click('Add to project');
  await panel.getByText(/Added reducer-v/).waitFor();
  assert.ok(fs.existsSync(path.join(projectRoot, 'reducer-v1.0.0.stl')));
  const search = panel.getByRole('searchbox');
  await search.fill('plate');
  await panel.locator('.hub-card:visible').first().click();
  await click('Add to project');
  const mesh = 'plate-v1.0.0-n4.mdpa';
  await panel.getByText(/Added plate-v/).waitFor();
  assert.ok(fs.existsSync(path.join(projectRoot, mesh)));
  await click('Files');
  await panel.locator('.row-name', { hasText: mesh }).waitFor();
  await click('Git');
  await click('Open Git for this folder');
  await click('Initialize Git here');
  await click('Stage');
  await panel.getByRole('button', { name: 'Unstage', exact: true }).waitFor();
  if (process.env.KKSS_GIT_SHOT) await panel.screenshot({ path: process.env.KKSS_GIT_SHOT });
  for (const [key, val] of [['user.name','Reviewer'], ['user.email','reviewer@example.org'], ['commit.gpgsign','false']])
    execFileSync('git', ['config', key, val], { cwd: projectRoot });
  await panel.getByPlaceholder('Commit message').fill('Review reducer');
  await click('Commit staged changes');
  await panel.getByRole('button', { name: 'Draft team review' }).waitFor();
  await click('Session');
  await panel.getByText('Conversation usage').waitFor();
  await panel.getByText('KKSS memory').waitFor();
  if (process.env.KKSS_SESSION_SHOT) await panel.screenshot({ path: process.env.KKSS_SESSION_SHOT });
  await click('Team');
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, room);
  await click('Choose a shared chat folder');
  await panel.getByPlaceholder('Display name').fill('Pat');
  await click('Git');
  await click('Draft team review');
  assert.match(await panel.getByPlaceholder('Message teammates').inputValue(), /Please review .* at [0-9a-f]{40}/);
  assert.equal(fs.readdirSync(room).length, 0);
  await panel.getByPlaceholder('Message teammates').fill('Check the Left group');
  await click('Send to team');
  await until(async () => (await panel.getByRole('log').innerText()).includes('Check the Left group'), 'team message displayed');
  assert.equal(fs.readdirSync(room).length, 1);
  await app.evaluate(({ dialog }, source) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] });
  }, path.join(projectRoot, mesh));
  await click('Hub');
  await click('Publish to team');
  await panel.getByText(/SHA-256/).waitFor();
  await panel.getByRole('button', { name: 'Add to project' }).last().click();
  await until(() => fs.readdirSync(projectRoot).some(f => f.startsWith('hub-')), 'shared mesh installed');
  // Introduce a complete guided study in the current workspace.
  fs.cpSync(starter, projectRoot, { recursive: true });
  await click('Review current project');
  await panel.locator('.library-review pre', { hasText: 'ProjectParameters' }).waitFor();
  if (process.env.KKSS_HUB_SHOT) {
    await panel.locator('[role=status]').evaluate(el => el.click());
    await panel.locator('.team-library').screenshot({ path: path.join(path.dirname(process.env.KKSS_HUB_SHOT), uiTheme === 'dark' ? 'project-review-dark.png' : 'project-review.png') });
  }
  await click('Publish reviewed project');
  await click('Inspect project');
  await app.evaluate(({ dialog }, parent) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [parent] });
  }, c.dir);
  await click('Restore to new folder');
  await panel.getByText(/Created .*project-v1/).waitFor();
  const restored = path.join(c.dir, fs.readdirSync(c.dir).find(name => name.startsWith('project-v1')));
  const copy = JSON.parse(fs.readFileSync(path.join(restored, '.kkss/project.json'), 'utf8'));
  assert.equal(copy.studies[0].caseSettings.problemtypeId, 'structural');
  assert.deepEqual(copy.queue, { paused: true, tasks: [] });
  await click('Team');
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1400, 1000));
  await click('AI assistant');
  await until(async () => await shell.locator('#chat-btn').getAttribute('aria-pressed') === 'true', 'AI chat available');
  assert.equal(await shell.locator('#project-btn').getAttribute('aria-pressed'), 'true');
  assert.match(await panel.getByRole('log').innerText(), /Check the Left group/);
});
