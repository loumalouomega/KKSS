// Run after the app build and tutorial results restore. Capture both backgrounds
// explicitly because some WebGL backends export an opaque canvas.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { resultsDir, root } from './results.mjs';
import { closeApp, sleep } from '../e2eShared.mjs';
import { launchWindow, waitForDocument, setField, setModes, setScalarBar, resetView, command, fit } from './capture.mjs';

for (const [id, field] of Object.entries({ structural: 'DISPLACEMENT', thermal: 'TEMPERATURE', fluid: 'VELOCITY' })) {
  const { vtkDir, families } = resultsDir(id);
  const frame = [...families.values()][0].at(-1).name;
  console.log(id, frame);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-preview-'));
  const file = path.join(scratch, frame);
  fs.copyFileSync(path.join(vtkDir, frame), file);
  const profile = path.join(scratch, 'profile');
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, 'state.json'), JSON.stringify({ uiTheme: 'light', uiLanguage: 'en' }));
  const { app, page } = await launchWindow(file, { profile, width: 1400, height: 900 });
  try {
    await waitForDocument(page, frame);
    await sleep(2000);
    await setField(page, field);
    await setModes(page, ['Contour']);
    await setScalarBar(page, false);
    await resetView(page);
    if (id === 'fluid') await command(page, 'view front');
    else await page.keyboard.press('i');
    await sleep(600);
    await fit(page);
    if (id === 'fluid') await page.locator('#nav-zoom-in').click({ clickCount: 2 });
    if (id === 'thermal') await page.locator('#nav-zoom-out').click();
    await sleep(1000);
    await page.evaluate(() => window.postMessage({ type: 'takeScreenshot' }, '*'));
    const panel = page.locator('#screenshot-panel');
    const image = panel.locator('img');
    await image.waitFor({ timeout: 8000 });
    for (const [suffix, color] of [['', '#ffffff'], ['-dark', '#202630']]) {
      for (const [key, value] of Object.entries({ resolution: 'custom', width: 1100, height: 540, background: 'custom', color, labels: false, legends: false })) {
        await panel.locator('[data-setting="' + key + '"]').evaluate((el, v) => {
          if (el.type === 'checkbox') el.checked = v;
          else el.value = String(v);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, value, { timeout: 4000 });
      }
      await panel.getByText('Refresh Preview').evaluate(el => el.click());
      const src = await image.evaluate(async img => { await img.decode(); return img.src; });
      fs.writeFileSync(path.join(root, 'app/renderer/project/previews', 'hub-' + id + suffix + '.png'), Buffer.from(src.split(',')[1], 'base64'));
    }
  } finally {
    await closeApp(app);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
