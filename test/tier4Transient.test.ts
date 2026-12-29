// Opt-in: a transient run that starts from a steady heat result stays put when
// nothing changes, and cools once the heat is taken away.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { fluid } from '../mesh-host/src/problemtype/builtins/fluid';
import { convectionDiffusion } from '../mesh-host/src/problemtype/builtins/convectionDiffusion';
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

  it('a flow started from a settled run stays as it was', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('transient-flow');
    try {
      const geometry = path.join(root, 'channel.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      // A 1 x 0.2 x 0.2 m duct.
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1 / 3, 0.05, 0.04] }] });
      await cadCall('set_part', { path: geometry, name: 'Fluid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Inlet', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Outlet', surfaces: ['face-5'] });
      await cadCall('set_part', { path: geometry, name: 'Walls', surfaces: ['face-1', 'face-2', 'face-4', 'face-6'] });
      const state = defaultCaseState(fluid.decl);
      Object.assign(state.values.problem, { timeStep: 0.1, endTime: 3 });
      state.output = { ...state.output, nodalVariables: ['VELOCITY', 'PRESSURE'] } as never;
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Fluid', values: {} },
        { conditionId: 'inlet', smpPath: 'Inlet', values: { modulus: 1, direction: 'automatic_inwards_normal' } },
        { conditionId: 'outlet', smpPath: 'Outlet', values: { value: 0 } },
        { conditionId: 'noSlip', smpPath: 'Walls', values: {} },
      ] as never;
      state.materials = [{ smpPath: 'Fluid', lawId: 'newtonian_3d', values: { DENSITY: 1, DYNAMIC_VISCOSITY: 0.05 } }];
      const settled = await invoke('study_create', { name: 'Duct', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: settled.id, meshing: { dimension: 3, sizeMin: 0.06, sizeMax: 0.06 }, caseSettings: state as unknown as Json });
      const first = await solve(await invoke('queue_plan_preview', { studyId: settled.id, reuseMesh: false }) as Planned);
      const fields = async (studyId: string, runId: string) => {
        const resultPath = path.resolve(root, await lastResult(studyId, runId));
        const read = async (field: string, component: string, reduction: string, unit: string) => ((await invoke('run_quantity_evaluate', { studyId, runId, resultPath, field, kind: 'Nodal', component, region: 'global', reduction, unit })) as { quantity: { value: number } }).quantity.value;
        return [await read('VELOCITY', 'magnitude', 'max', 'm/s'), await read('VELOCITY', 'magnitude', 'mean', 'm/s'), await read('PRESSURE', 'scalar', 'max', 'Pa')];
      };
      const before = await fields(settled.id, first);
      const made = await invoke('study_transient_from_steady', { studyId: settled.id, runId: first, timeStep: 0.1, endTime: 0.2 }) as { studyId: string; note: string };
      console.info(made.note);
      expect(made.note).toContain('velocity changed by');
      expect(made.note).not.toContain('had not settled');
      const after = await fields(made.studyId, await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned));
      console.info('flow', before, after);
      for (const [i, value] of before.entries()) expect(Math.abs(after[i]! - value)).toBeLessThan(0.02 * Math.abs(value));
      // The same two steps from rest do not get there, so the field read from the result is what did.
      Object.assign(state.values.problem, { endTime: 0.2 });
      await invoke('study_set_settings', { studyId: settled.id, caseSettings: state as unknown as Json });
      const rest = await fields(settled.id, await solve(await invoke('queue_plan_preview', { studyId: settled.id, reuseMesh: true }) as Planned));
      console.info('from rest', rest);
      expect(before.some((value, i) => Math.abs(rest[i]! - value) > 0.02 * Math.abs(value))).toBe(true);
    } finally {
      await close();
    }
  }, 900_000);
});
