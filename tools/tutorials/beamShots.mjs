// Capture the section designer using local, solved beam projects.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchApp, appWindow, softwareGL, closeApp, root } from '../e2eShared.mjs';
const cases = process.env.KKSS_PREVIEW_CASES;
if (!cases) throw Error('Set KKSS_PREVIEW_CASES to the directory of solved projects');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-beams-'));
const file = path.join(scratch, 'mesh.mdpa');
fs.copyFileSync(path.join(cases, 'timoshenko_cantilever', 'mesh.mdpa'), file);
const { app } = await launchApp(file, { userDataDir: path.join(scratch, 'profile'), extraArgs: softwareGL });
try {
  const page = await appWindow(app, '/renderer/mesh/', Date.now() + 45000);
  page.on('pageerror', (e) => console.error(e.message));
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 920));
  await page.waitForSelector('[data-action=beamDesigner]', { state: 'attached' });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.querySelector('[data-action="beamDesigner"]').click());
  const control = (id) => page.locator('dialog #' + id);
  await control('status').filter({ hasText: 'triangles' }).waitFor({ state: 'attached', timeout: 90000 });
  for (const [key, mode, field, scale] of [
    ['portal', 'sweep', 0, 2000],
    ['box', 'sweep', 2, 750],
    ['cantilever', 'sweep', 0, 1400],
    ['deep', 'sweep', 1, 70000],
    ['reinforced', 'cut', 0, 1],
    ['supported', 'sweep', 0, 600],
    ['shaft', 'sweep', 1, 80],
  ]) {
    const id = 'timoshenko_' + key;
    const chooser = page.waitForEvent('filechooser');
    await control('results').click();
    await (await chooser).setFiles(path.join(cases, id, 'beam-results.jsonl'));
    await page.locator('dialog #diagram.active').waitFor();
    await control('status').filter({ hasText: 'triangles' }).waitFor({ state: 'attached', timeout: 90000 });
    await control(mode).click();
    await control('field').selectOption({ index: field });
    if (mode === 'sweep') await control('scale').fill(String(scale));
    const canvas = page.locator('dialog canvas');
    console.log(id);
    const image = await canvas.evaluate((canvas) => {
      const frame = document.createElement('canvas');
      frame.width = 600;
      frame.height = 320;
      const ctx = frame.getContext('2d');
      ctx.fillStyle = '#0b141f';
      ctx.fillRect(0, 0, 600, 320);
      const scale = Math.min(600 / canvas.width, 320 / (canvas.height - 36));
      const w = canvas.width * scale,
        h = (canvas.height - 36) * scale;
      ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height - 36, (600 - w) / 2, (320 - h) / 2, w, h);
      return frame.toDataURL();
    });
    fs.writeFileSync(
      path.join(root, 'app/renderer/picker/previews', id + '.png'),
      Buffer.from(image.split(',')[1], 'base64'),
    );
  }
} finally {
  await closeApp(app);
  fs.rmSync(scratch, { recursive: true, force: true });
}
