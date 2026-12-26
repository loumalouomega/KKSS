// Capture local, offline cards with KKSS's mesh screenshot exporter. Run after
// build:app with a directory containing one solved project per catalog ID.
// Unsolved cases use their own mesh. Never write into a published case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { root, closeApp, sleep, launchApp, appWindow, softwareGL } from '../e2eShared.mjs';
import { setField, setModes, setScalarBar, resetView, command, fit } from './capture.mjs';

const out = path.join(root, 'app/renderer/picker/previews');
const projects = process.env.KKSS_PREVIEW_CASES;
const examples = process.env.KKSS_EXAMPLES ?? path.resolve(root, '../KKSS-Examples');
const setups = {
  double_arch: ['DISPLACEMENT', 'front'],
  hertz: ['DISPLACEMENT'],
  shallow_ironing_3D: ['DISPLACEMENT', 'front'],
  'shallow-water': ['HEIGHT', 'front'],
  'plate-hole': ['VON_MISES_STRESS', 'front'],
  'thermal-generation': ['TEMPERATURE'],
  'thermal-convective': ['TEMPERATURE'],
  'adaptive-l': ['DISPLACEMENT', 'front'],
  'thermal-stress-bimetal': ['DISPLACEMENT'],
  'thermal-stress-free': ['DISPLACEMENT'],
  'thermal-stress-clamped': ['VON_MISES_STRESS'],
  body_fitted_cylinder_100Re: ['VELOCITY', 'front', 2],
  low_mach_thermally_driven_cavity: ['TEMPERATURE', 'front'],
  press_fit_2D: ['DISPLACEMENT', 'front', 1],
  press_fit_3D: ['DISPLACEMENT'],
  self_contact: ['DISPLACEMENT'],
  consolidation_2D: ['LIQUID_PRESSURE', 'front'],
  undrained_soil_column_2D: ['LIQUID_PRESSURE', 'front'],
  naca0012_potential_incompressible_flow: ['PRESSURE_COEFFICIENT', 'front'],
  naca0012_transonic_scheme: ['VELOCITY', 'front'],
  beam_roll_up: ['DISPLACEMENT', 'front'],
  beam_nonlinear_cantilever: ['DISPLACEMENT', 'front'],
  beam_eigenvalue_analysis: ['1_EigenFrequency_[Hz]_0.559591_DISPLACEMENT', 'front'],
  solitary_wave: ['FREE_SURFACE_ELEVATION', 'front'],
  'shake-table': ['DISPLACEMENT'],
  'eigen-coarse': [],
  'eigen-fine': [],
  'eigen-free-free': [],
  'buoyancy-cavity': [],
  'conjugate-channel': [],
};

// Centre the camera on the wave crest or the airfoil in the far-field domain.
const views = {
  beam_roll_up: [0, 0.055, 0.075],
  solitary_wave: [4, 0.5, 2.1],
  naca0012_potential_incompressible_flow: [0.5, 0, 0.42],
  naca0012_transonic_scheme: [0.5, 0, 0.42],
};
// Display-only warp factors for the slender beam views.
const warp = { beam_roll_up: 1, beam_nonlinear_cantilever: 500, beam_eigenvalue_analysis: 5 };
const selected = process.argv.slice(2);
// Reuse existing case-specific field captures, downsampling for the picker.
// The three Project Hub images are reused directly from the app bundle.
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
for (const [id, [field, view, zoom = 0]] of Object.entries(setups)) {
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
        .filter((f) => f.endsWith('.vtk'))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      source = path.join(dir, frames.at(-1));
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
      await setModes(page, id.startsWith('beam_') ? ['Deformed', 'Contour'] : ['Contour']);
      if (warp[id]) {
        await page
          .locator('#field-panel .field-row')
          .filter({ has: page.locator('label', { hasText: 'Warp scale' }) })
          .locator('input.field-slider')
          .evaluate((el, scale) => {
            el.max = Math.max(Number(el.max), scale);
            el.value = String(scale);
            el.dispatchEvent(new Event('input', { bubbles: true }));
          }, warp[id]);
      }
      await setScalarBar(page, false);
    }
    await resetView(page);
    if (view) await command(page, 'view ' + view);
    else await page.keyboard.press('i');
    await fit(page);
    if (id === 'hertz') {
      // The support is in the xy plane. Keep the loaded hemisphere above it.
      await page.evaluate(() => window.postMessage({
        type: 'setCamera',
        camera: { position: [9, -18, 8], focalPoint: [0, 0, 2.8], viewUp: [0, 0, 1], parallelScale: 5.3 },
      }, '*'));
    }
    if (views[id]) {
      await page.evaluate(
        ([x, y, r]) =>
          window.postMessage(
            {
              type: 'setCamera',
              camera: {
                position: [x, y, r * 3.86],
                focalPoint: [x, y, 0],
                viewUp: [0, 1, 0],
                parallelScale: r,
              },
            },
            '*',
          ),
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
