import { expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../app/main/services/workflows/kkssCore';
import { DivergenceMonitor } from '../app/main/services/workflows/divergenceMonitor';
import { divergenceFired } from '../app/main/services/workflows/runGuards';
import { parseStructuralConvergence, readRunMonitor } from '../app/main/services/workflows/review';
import { fileRevision } from '../app/main/services/workflows/project';
import { convergencePlots, selectEnvelope } from '../app/shared/convergencePlots';

const adapter = 'kkss.structural-convergence';
const step = (iteration: number, residual?: number) => JSON.stringify({
  adapter, version: 2, event: 'step', iteration, time: iteration / 10, residual,
  converged: null, criterion: 'Δ', runtime: { rank: 0 },
}) + '\n';
const end = JSON.stringify({ adapter, version: 2, event: 'end', completed: true });

it('projects only valid v2 steps into guard pairs', () => {
  expect(core.guardPairs(step(1, 1e-22) + step(2) + step(3, -1), adapter))
    .toEqual(Float64Array.of(1, 1e-22, 2, NaN, 3, NaN));
  for (const text of ['{', end, step(1.5), step(1).replace('null', '3'), step(1).replace(adapter, 'other'),
    step(1).replace('"converged":null,', ''), step(1).replace('"version":2', '"version":1')]) {
    expect(core.guardPairs(text, adapter)).toBeUndefined();
  }
  expect(core.guardPairs(step(3), adapter)).toBeDefined();
});

it('reuses verified prefixes and matches full parsing after restarts, edits and partial writes', ({ onTestFinished }) => {
  const monitor = new DivergenceMonitor();
  const project = vi.spyOn(core, 'guardPairs');
  onTestFinished(() => { project.mockRestore(); });
  const a = step(1, 1) + step(2);
  const b = a + step(3, 5);
  const spec = { windowSteps: 2, factor: 2 };
  function check(text: string) {
    expect(monitor.check('id', text, adapter, spec)).toEqual(divergenceFired(parseStructuralConvergence(text).samples, spec));
  }
  check(a);
  check(a);
  check(b);
  expect(project).toHaveBeenCalledTimes(2);
  expect(project).toHaveBeenLastCalledWith(step(3, 5), adapter);
  for (const text of [b + step(1), b + step(1) + step(4, 10), a, b.slice(0, -4), b, b + end, b + end + '\n' + step(0)]) check(text);
  project.mockReturnValue(undefined);
  check(step(1, 0) + step(2, 1));
});

it('streams UTF-8 across chunks and checks the revision before accepting evidence', async ({ onTestFinished }) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkss-monitor-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'monitor.jsonl');
  const run = { settings: { problemtypeId: 'structural' } };
  const row = step(1, 1);
  const padding = ' '.repeat(256 * 1024 - row.indexOf('Δ') - 1);
  for (const text of [padding + row + step(2) + end, row.repeat(2000) + end + '\r\n{', row.repeat(2000).replaceAll('"version":2', '"version":1')]) {
    await writeFile(file, text);
    expect(await readRunMonitor(file, await fileRevision(file), run)).toEqual(parseStructuralConvergence(text));
    expect(await readRunMonitor(file, 'stale', run)).toBeUndefined();
  }
});

it('preserves extrema, endpoint order and missing-value gaps in both renderers', () => {
  const values = Float64Array.from({ length: 150_000 }, (_, i) => i % 23 < 7 ? NaN : Math.sin(i));
  for (const width of [5, 180]) expect(core.wasmEnvelope(values, width)).toEqual(selectEnvelope(values, width));
  const samples = Array.from(values, (_, iteration) => ({
    iteration, converged: iteration !== 75_000, residual: iteration === 90_000 ? 100 : 1,
  }));
  const html = convergencePlots(samples, core.wasmEnvelope);
  expect(html).toBe(convergencePlots(samples));
  expect(html).toContain('Step 75000, time unavailable: 0');
  expect(html).toContain('Step 90000, time unavailable: 100');
  expect(html.match(/<circle /g)!.length).toBeLessThanOrEqual(2 * 840 * 4);
  expect(convergencePlots([{ iteration: 1, converged: true }, { iteration: 2, converged: null },
    { iteration: 3, converged: false }])).not.toContain('<line ');
});

it('refreshes changed local monitors and respects the live read cap', async ({ onTestFinished }) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkss-live-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'monitor.jsonl');
  const monitor = new DivergenceMonitor();
  await writeFile(file, step(1));
  expect(await monitor.readLocal(file)).toEqual(step(1));
  expect(await monitor.readLocal(file)).toEqual(step(1));
  await writeFile(file, step(1) + step(2));
  expect(await monitor.readLocal(file)).toEqual(step(1) + step(2));
  await writeFile(file, 'x'.repeat(4_000_001));
  expect(await monitor.readLocal(file)).toBeUndefined();
});
