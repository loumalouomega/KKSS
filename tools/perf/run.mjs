/** Fresh processes and fresh profiles; OS filesystem caches are not flushed.
 *  Times the launch/open markers (services/performance.ts) and samples each
 *  process tree's working set at the marker (Electron app.getAppMetrics).
 *  Roadmap item 35: weekly/on-demand CI (workflows/perf.yml), never ordinary
 *  CI; PERF_STRICT=1 turns a >3x regression into a failure. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { launchApp, closeApp, softwareGL, root, until, menu, selectFile, appWindow } from '../e2eShared.mjs';
import { aggregateMemory, median, regressions, sample, exitCodeForRegressions } from './core.mjs';
const baselinePath = path.join(root, 'tools/perf/baseline.json');
/** marker: the perf-trace open type the app records for this fixture. */
const fixtureSpecs = {
  launch: null,
  geometry: { source: 'cad/examples/STP/bull.stp', marker: 'geometry' },
  assembly: { source: 'cad/examples/STP/as1_pe.stp', marker: 'geometry' },
  model: { source: 'mesh/src/test/fixtures/regions/UUea.inp', marker: 'model' },
  series: { generated: true, marker: 'model' },
};
const samples = Object.fromEntries(Object.keys(fixtureSpecs).map((k) => [k, []]));
const memorySamples = { main: [], tab: [], utility: [] };
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/** A 10-frame series of 100x100x10 hexes (~100k cells/frame, ~1M across the
 *  series), generated once and reopened read-only by every repetition. */
function generateSeries(dir) {
  const nx = 100, ny = 100, nz = 10, frames = 10;
  fs.mkdirSync(dir, { recursive: true });
  const px = nx + 1, py = ny + 1;
  const points = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) points.push(`${(i / 10).toFixed(2)} ${(j / 10).toFixed(2)} ${(k / 10).toFixed(2)}`);
  const id = (i, j, k) => i + px * (j + py * k);
  const cells = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    cells.push(`8 ${id(i, j, k)} ${id(i + 1, j, k)} ${id(i + 1, j + 1, k)} ${id(i, j + 1, k)} ${id(i, j, k + 1)} ${id(i + 1, j, k + 1)} ${id(i + 1, j + 1, k + 1)} ${id(i, j + 1, k + 1)}`);
  }
  const cellTypes = new Array(nx * ny * nz).fill('12').join(' ');
  const pvd = ['<?xml version="1.0"?>', '<VTKFile type="Collection" version="0.1" byte_order="LittleEndian">', '<Collection>'];
  for (let f = 0; f < frames; f++) {
    const values = [];
    for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) values.push(Math.sin((i + j) / 10 + f).toFixed(4));
    fs.writeFileSync(path.join(dir, `frame_${f}.vtk`), [
      '# vtk DataFile Version 3.0', `kkss perf series frame ${f}`, 'ASCII', 'DATASET UNSTRUCTURED_GRID',
      `POINTS ${points.length} float`, points.join('\n'),
      `CELLS ${cells.length} ${cells.length * 9}`, cells.join('\n'),
      `CELL_TYPES ${cells.length}`, cellTypes,
      `POINT_DATA ${points.length}`, 'SCALARS pressure float', 'LOOKUP_TABLE default', values.join('\n'), '',
    ].join('\n'));
    pvd.push(`<DataSet timestep="${f}" group="" part="0" file="frame_${f}.vtk"/>`);
  }
  pvd.push('</Collection>', '</VTKFile>');
  const pvdPath = path.join(dir, 'series.pvd');
  fs.writeFileSync(pvdPath, pvd.join('\n') + '\n');
  return pvdPath;
}

const seriesDir = path.join(root, 'test-results', 'perf-fixture');
const seriesFile = fixtureSpecs.series.generated ? generateSeries(seriesDir) : undefined;

for (const kind of Object.keys(samples)) {
  const spec = fixtureSpecs[kind];
  for (let i = 0; i < 5; i++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-perf-'));
    const trace = path.join(dir, 'trace.jsonl');
    const file = spec?.generated ? seriesFile : spec?.source ? path.join(dir, path.basename(spec.source)) : undefined;
    if (spec?.source) fs.copyFileSync(path.join(root, spec.source), file);
    const profile = path.join(dir, 'profile');
    fs.mkdirSync(profile); fs.writeFileSync(path.join(profile, 'state.json'), JSON.stringify({ uiTheme: 'dark', showWhatsNew: false }));
    let app;
    try {
      const started = performance.timeOrigin + performance.now();
      ({ app } = await launchApp(file, { userDataDir: profile, extraArgs: softwareGL, env: { KKSS_PERF_TRACE: trace, KKSS_NO_RESTORE: '1' }, timeout: 150_000 }));
      const read = () => fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
      const markerType = spec?.marker ?? kind;
      await until(() => { const events = read(); if (events.some(e => e.event === 'failure')) throw new Error('Renderer failed: ' + JSON.stringify(events)); return events.some(e => kind === 'launch' ? e.event === 'interactive' : e.event === 'open' && e.file === file && e.type === markerType); }, `${kind} timing marker`, 150_000);
      const ms = sample(read(), kind, file, started, markerType);
      samples[kind].push(ms);
      const metrics = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics()).catch(() => []);
      const agg = aggregateMemory(metrics);
      memorySamples.main.push(agg.main);
      memorySamples.tab.push(agg.tab);
      if (agg.utility > 0) memorySamples.utility.push(agg.utility);
      console.log(`${kind} ${i + 1}/5: ${ms.toFixed(1)} ms · main ${Math.round(agg.main / 1024)} MB · tab ${Math.round(agg.tab / 1024)} MB · utility ${Math.round(agg.utility / 1024)} MB`);
    } finally { if (app) await closeApp(app); fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
// Tab-switch first frame (roadmap item 35 remainder): one process, two mesh
// tabs; five alternating switches through the tab strip, each timed from the
// click until the newly visible view's renderer presents its next frame
// (requestAnimationFrame registered on the hidden tab before the click —
// hidden views do not fire rAF, so resolution means visible + framed).
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-perf-switch-'));
  const trace = path.join(dir, 'trace.jsonl');
  const fileA = path.join(dir, 'switch-a.inp');
  const fileB = path.join(dir, 'switch-b.inp');
  fs.copyFileSync(path.join(root, fixtureSpecs.model.source), fileA);
  fs.copyFileSync(path.join(root, fixtureSpecs.model.source), fileB);
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(profile); fs.writeFileSync(path.join(profile, 'state.json'), JSON.stringify({ uiTheme: 'dark', showWhatsNew: false }));
  let app;
  try {
    ({ app } = await launchApp(fileA, { userDataDir: profile, extraArgs: softwareGL, env: { KKSS_PERF_TRACE: trace, KKSS_NO_RESTORE: '1' }, timeout: 150_000 }));
    const read = () => fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    const opened = (file) => read().some(e => e.event === 'open' && e.file === file && e.type === 'model');
    await until(() => opened(fileA), 'tab-switch fixture A open marker', 150_000);
    await selectFile(app, fileB);
    await menu(app, 'New Mesh Tab');
    await menu(app, 'Open…');
    await until(() => opened(fileB), 'tab-switch fixture B open marker', 150_000);
    const meshPages = app.windows().filter(w => w.url().includes('/renderer/mesh/'));
    const byChip = async (name) => {
      for (const p of meshPages) {
        const chip = (await p.evaluate(() => document.querySelector('#doc-chip')?.textContent ?? '').catch(() => ''));
        if (chip.includes(name)) return p;
      }
      throw new Error(`No mesh tab page found for ${name}`);
    };
    const pageA = await byChip('switch-a.inp');
    const pageB = await byChip('switch-b.inp');
    const tabs = await appWindow(app, '/renderer/tabs/', Date.now() + 60_000);
    const switchSamples = [];
    for (let i = 0; i < 5; i++) {
      const toA = i % 2 === 0;
      const target = toA ? pageA : pageB;
      const frame = target.evaluate(() => new Promise(res => requestAnimationFrame(() => res(performance.now()))));
      const started = performance.now();
      await tabs.locator('button', { hasText: toA ? 'switch-a.inp' : 'switch-b.inp' }).first().click();
      await frame;
      const ms = performance.now() - started;
      if (!Number.isFinite(ms) || ms <= 0) throw new Error(`Invalid tab-switch sample: ${ms}`);
      switchSamples.push(ms);
      console.log(`tabSwitch ${i + 1}/5: ${ms.toFixed(1)} ms`);
    }
    samples.tabSwitch = switchSamples;
  } finally { if (app) await closeApp(app); fs.rmSync(dir, { recursive: true, force: true }); }
}
const medians = Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, median(values)]));
const memoryMedians = Object.fromEntries(Object.entries(memorySamples).map(([key, values]) => [key, values.length ? median(values) : null]));
const fixtureMeta = (kind) => {
  const spec = fixtureSpecs[kind];
  if (spec?.generated) return { file: seriesFile, sha256: createHash('sha256').update(fs.readFileSync(seriesFile)).digest('hex') };
  if (!spec?.source) return undefined;
  return { file: spec.source, sha256: createHash('sha256').update(fs.readFileSync(path.join(root, spec.source))).digest('hex') };
};
const report = {
  schema: 3, measuredAt: new Date().toISOString(), method: 'five fresh processes/profiles per kind; no WASM warmup; filesystem cache uncontrolled; memory sampled at each timing marker via app.getAppMetrics (KiB working set: main, largest tab, utility summed); tabSwitch: five alternating tab-strip switches in one process, click to the newly visible view\u2019s next presented frame (rAF)',
  revisions: { app: git('rev-parse', 'HEAD'), cad: git('-C', 'cad', 'rev-parse', 'HEAD'), mesh: git('-C', 'mesh', 'rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain') },
  runtime: { node: process.version, electron: JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'))).version },
  machine: { platform: process.platform, release: os.release(), arch: process.arch, cpu: os.cpus()[0]?.model, cores: os.cpus().length, memory: os.totalmem(), rendering: softwareGL },
  fixtures: Object.fromEntries(Object.entries(fixtureSpecs).map(([k]) => [k, fixtureMeta(k)]).filter(([, v]) => v !== undefined)),
  samples, medians, memorySamples, memoryMedians,
};
fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
fs.writeFileSync(path.join(root, 'test-results/perf.json'), JSON.stringify(report, null, 2) + '\n');
console.table(medians);
console.table(memoryMedians);
if (process.argv.includes('--update-baseline')) {
  fs.writeFileSync(baselinePath, JSON.stringify(report, null, 2) + '\n');
  console.log('Baseline updated; review machine metadata and samples before committing.');
} else {
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const flagged = regressions(medians, baseline.medians);
  for (const key of flagged) console.warn(`Performance regression: ${key} exceeds 3× baseline`);
  let memoryFlagged = [];
  if (baseline.memoryMedians) {
    memoryFlagged = regressions(
      Object.fromEntries(Object.entries(memoryMedians).filter(([, v]) => typeof v === 'number')),
      baseline.memoryMedians
    ).map((k) => `memory:${k}`);
    for (const key of memoryFlagged) console.warn(`Memory regression: ${key} exceeds 3× baseline`);
  }
  process.exitCode = exitCodeForRegressions([...flagged, ...memoryFlagged], process.env.PERF_STRICT === '1');
}
