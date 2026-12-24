// Opt-in: a transient run that starts from a steady heat result stays put when
// nothing changes, and cools once the heat is taken away.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh/src/problemtype/api';
import { convectionDiffusion } from '../mesh/src/problemtype/builtins/convectionDiffusion';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 transient from steady', () => {
  it('keeps the steady field, then cools when the hot end is switched off', async () => {
    const { root, invoke, solve, studyOf, lastResult, cadCall, close } = await liveProject('transient');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1 / 30, 0.004, 0.004] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Hot', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Cold', surfaces: ['face-5'] });
      const state = defaultCaseState(convectionDiffusion.decl);
      Object.assign(state.values.problem, { solverType: 'stationary' });
      state.output = { ...state.output, nodalVariables: ['TEMPERATURE'] } as never;
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'temperature', smpPath: 'Hot', values: { value: 400 } },
        { conditionId: 'temperature', smpPath: 'Cold', values: { value: 300 } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: { DENSITY: 7850, CONDUCTIVITY: 55.6, SPECIFIC_HEAT: 460 } }];
      const steady = await invoke('study_create', { name: 'Bar', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: steady.id, meshing: { dimension: 3, sizeMin: 0.012, sizeMax: 0.012 }, caseSettings: state as unknown as Json });
      const first = await solve(await invoke('queue_plan_preview', { studyId: steady.id, reuseMesh: false }) as Planned);
      const temperatures = async (studyId: string, runId: string) => {
        const resultPath = path.resolve(root, await lastResult(studyId, runId));
        const read = async (reduction: string) => ((await invoke('run_quantity_evaluate', { studyId, runId, resultPath, field: 'TEMPERATURE', kind: 'Nodal', component: 'scalar', region: 'global', reduction, unit: 'K' })) as { quantity: { value: number } }).quantity.value;
        return { min: await read('min'), mean: await read('mean'), max: await read('max') };
      };
      const before = await temperatures(steady.id, first);
      const made = await invoke('study_transient_from_steady', { studyId: steady.id, runId: first, timeStep: 50, endTime: 500 }) as { studyId: string };
      const same = await temperatures(made.studyId, await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned));
      console.info('steady', JSON.stringify(before), 'unchanged', JSON.stringify(same));
      for (const key of ['min', 'mean', 'max'] as const) expect(Math.abs(same[key] - before[key])).toBeLessThan(0.01);
      // Switch the heat off: the hot end is released.
      const transient = (await studyOf(made.studyId)).caseSettings as unknown as typeof state;
      transient.assignments = transient.assignments.filter(a => a.smpPath !== 'Hot');
      transient.values.problem.timeStep = 10;
      await invoke('study_set_settings', { studyId: made.studyId, caseSettings: transient as unknown as Json });
      const cooled = await temperatures(made.studyId, await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned));
      console.info('cooled', JSON.stringify(cooled));
      // Known solution: with x from the insulated end, T - 300 = sum of cosine modes of the initial line.
      const alpha = 55.6 / (7850 * 460), L = 0.1;
      const exactMax = 300 + Array.from({ length: 200 }, (_, n) => { const k = (2 * n + 1) * Math.PI / (2 * L); return 2 / L * 100 / (L * k * k) * Math.exp(-alpha * k * k * 500); }).reduce((a, b) => a + b, 0);
      console.info('exact hottest end', exactMax);
      expect(Math.abs(cooled.max - exactMax)).toBeLessThan(0.8);
    } finally {
      await close();
    }
  }, 900_000);
});
