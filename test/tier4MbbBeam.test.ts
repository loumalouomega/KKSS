// Opt-in: the half MBB beam of the topology optimisation literature, solved
// through the study queue from the published files.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { parseOptimizationSummary } from '../mesh-host/src/problemtype/optimization/summaryLog';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark: MBB beam', () => {
  it('reaches the published compliance with half the material', async () => {
    const { root, invoke, solve, studyOf, close } = await liveProject('mbb-beam');
    let text = '';
    try {
      const published = benchmarkFolder('mbb-beam');
      const mesh = path.join(root, 'beam.mdpa');
      await fs.copyFile(path.join(published, 'beam.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'beam.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'MBB beam', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const run = (await studyOf(study.id)).runs.find(r => r.id === runId)!;
      text = await fs.readFile(path.join(root, run.directory, 'solve', 'summary.csv'), 'utf8');
    } finally {
      await close();
    }
    const { columns, rows } = parseOptimizationSummary(text);
    const value = (row: typeof rows[number], name: string) => Number(row.cells[columns.indexOf(`${name}:value`)]);
    const last = rows.at(-1)!;
    // The papers give F·u, twice the strain energy.
    const [first, final] = [2 * value(rows[0]!, 'strain_energy'), 2 * value(last, 'strain_energy')];
    console.info('MBB beam', { steps: last.step, first, final, share: value(last, 'mass') / 1200 });
    expect(first).toBeCloseTo(1007.0221, 1);
    expect(Math.abs(final / 189.14 - 1)).toBeLessThan(0.03);
    expect(value(last, 'mass') / 1200).toBeCloseTo(0.5, 2);
  }, 600_000);
});
