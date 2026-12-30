// Capture local, offline cards with KKSS's mesh screenshot exporter. Run after
// build:app with a directory containing one solved project per catalog ID.
// Unsolved cases use their own mesh. Never write into a published case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { previewSettings } from './previewSettings.mjs';
import { root, closeApp, sleep, launchApp, appWindow, softwareGL } from '../e2eShared.mjs';
import { setDeformBy, setWarp, setField, setModes, setScalarBar, resetView, command, fit } from './capture.mjs';

const out = path.join(root, 'app/renderer/picker/previews');
const projects = process.env.KKSS_PREVIEW_CASES;
const examples = process.env.KKSS_EXAMPLES ?? path.resolve(root, '../KKSS-Examples');
function frontView(x, y, radius) {
  return {
    position: [x, y, radius * 3.86],
    focalPoint: [x, y, 0],
    viewUp: [0, 1, 0],
    parallelScale: radius,
  };
}

const views = {
  mac_donald_shock: frontView(66.67, 2.5, 6),
  backward_step: frontView(5, 0.5, 1.15),
  compressible_sod_shock_tube: frontView(0.52, 0.05, 0.145),
  beam_roll_up: frontView(0, 0.055, 0.075),
  solitary_wave: frontView(4, 0.5, 2.1),
  naca0012_potential_incompressible_flow: frontView(0.5, 0, 0.42),
  naca0012_transonic_scheme: frontView(0.5, 0, 0.42),
  // Look down the strip so its compressed S profile remains visible.
  self_contact: {
    position: [0.15, 0.1, 0.365],
    focalPoint: [0.06, 0.04, 0.05],
    viewUp: [0, 1, 0],
    parallelScale: 0.077,
  },
  // The support is in the xy plane. Keep the loaded hemisphere above it.
  hertz: {
    position: [11.25, -22.5, 9.5],
    focalPoint: [0, 0, 2.25],
    viewUp: [0, 0, 1],
    parallelScale: 6.35,
  },
};
const selected = process.argv.slice(2);
// Reuse existing case-specific field captures, downsampling for the picker.
// The two Project Hub images are reused directly from the app bundle.
const existing = {
  eigen: 'mode-1',
  'potential-flow': 'results',
  fsi: 'results',
  cosim: 'results',
  rans: 'results',
  'two-fluids': 'interface',
  'wind-tunnel': 'pressure',
};
fs.mkdirSync(out, { recursive: true });
for (const [id, shot] of Object.entries(existing)) {
  if (selected.length && !selected.includes(id)) continue;
  const source = path.join(root, 'doc/public/screenshots', `tutorial-${id}-${shot}.png`);
  execFileSync(process.env.IMAGEMAGICK ?? 'magick', [
    source,
    '-gravity',
    'north',
    '-chop',
    '0x110',
    '-fuzz',
    '5%',
    '-trim',
    '+repage',
    '-thumbnail',
    '536x274',
    '-gravity',
    'center',
    '-background',
    '#232323',
    '-extent',
    '600x320',
    '-strip',
    path.join(out, id + '.png'),
  ]);
}
for (const [id, settings] of Object.entries(previewSettings)) {
  const { field, view, zoom, modes, vector, scale } = settings;
  if (selected.length && !selected.includes(id)) continue;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-tutorial-card-'));
  let app;
  try {
    let source = path.join(examples, 'examples', id, 'mesh.mdpa');
    if (field) {
      const dir = path.join(
        projects,
        id,
        id === 'shake-table'
          ? 'vtk_output_harmonic'
          : id === 'beam_eigenvalue_analysis'
            ? 'EigenResults'
            : 'vtk_output',
      );
      const frames = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.vtk') && (id !== 'flexible_wall' || f.startsWith('FluidModelPart_')))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      // Show the pulse crossing the expansion, before it reflects from the outlet.
      const frame = id === 'backward_step' ? frames.find(name => name.endsWith('_120.vtk')) : frames.at(-1);
      if (!frame) throw new Error(`Missing preview frame for ${id}`);
      source = path.join(dir, frame);
    }
    const file = path.join(scratch, path.basename(source));
    fs.copyFileSync(source, file);
    const session = await launchApp(file, {
      userDataDir: path.join(scratch, 'profile'),
      extraArgs: softwareGL,
    });
    app = session.app;
    const page = await appWindow(app, '/renderer/mesh/', Date.now() + 45000);
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1000, 700));
    page.setDefaultTimeout(20000);
    await page.waitForFunction(
      (name) => document.querySelector('#doc-chip-name')?.textContent === name,
      path.basename(file),
      { timeout: 90000 },
    );

    await sleep(500);
    if (field) {
      await setField(page, field);
      await setModes(page, modes);
      if (vector) {
        await setDeformBy(page, vector);
        await setWarp(page, scale);
      }
      await setScalarBar(page, false);
    }
    await resetView(page);
    if (view) await command(page, 'view ' + view);
    else await page.keyboard.press('i');
    await fit(page);
    if (views[id]) {
      await page.evaluate(
        (camera) => window.postMessage({ type: 'setCamera', camera }, '*'),
        views[id],
      );
    }
    if (zoom)
      await page.locator('#nav-zoom-in').evaluate(
        (el, n) => {
          for (let i = 0; i < n; i++) el.click();
        },
        zoom,
        { timeout: 60000 },
      );
    await sleep(500);
    await page.evaluate(() => window.postMessage({ type: 'takeScreenshot' }, '*'));
    const panel = page.locator('#screenshot-panel');
    const image = panel.locator('img');
    await image.waitFor({ timeout: 30000 });
    for (const [key, value] of Object.entries({
      resolution: 'custom',
      width: 600,
      height: 320,
      background: 'custom',
      color: '#202630',
      labels: false,
      legends: false,
    })) {
      await panel.locator('[data-setting="' + key + '"]').evaluate(
        (el, v) => {
          if (el.type === 'checkbox') el.checked = v;
          else el.value = String(v);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        },
        value,
        { timeout: 15000 },
      );
    }
    await panel.getByText('Refresh Preview').evaluate((el) => el.click());
    const src = await image.evaluate(async (img) => {
      await img.decode();
      return img.src;
    });
    const bytes = Buffer.from(src.split(',')[1], 'base64');
    fs.writeFileSync(path.join(out, id + '.png'), bytes);
    console.log(id, bytes.length);
  } catch (e) {
    console.error(id, e.stack.slice(0, 650));
    process.exitCode = 1;
  } finally {
    if (app) await closeApp(app);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
