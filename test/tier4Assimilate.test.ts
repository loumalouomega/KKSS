// Opt-in: a heated bar that starts from a wrong temperature is corrected with
// synthetic readings from two sensors, and ends closer to the truth everywhere.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { convectionDiffusion } from '../mesh-host/src/problemtype/builtins/convectionDiffusion';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 correction with measurements', () => {
  it('ends closer to the true field than the uncorrected members, away from the sensors too', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('assimilate');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1 / 30, 0.004, 0.004] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Hot', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Cold', surfaces: ['face-5'] });
      const state = defaultCaseState(convectionDiffusion.decl);
      Object.assign(state.values.problem, { solverType: 'transient', startTime: 0, timeStep: 50, endTime: 1000 });
      state.output = { ...state.output, nodalVariables: ['TEMPERATURE'] } as never;
      // The truth starts at 340 everywhere; the correction is told 300.
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'temperature', smpPath: 'Hot', values: { value: 400 } },
        { conditionId: 'temperature', smpPath: 'Cold', values: { value: 300 } },
        { conditionId: 'initialTemperature', smpPath: 'Solid', values: { value: 340 } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: { DENSITY: 7850, CONDUCTIVITY: 55.6, SPECIFIC_HEAT: 460 } }];
      const study = await invoke('study_create', { name: 'Bar', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.012, sizeMax: 0.012 }, caseSettings: state as unknown as Json });
      // The truth at each measurement time, from runs of the study itself.
      const times = [200, 400, 600, 800, 1000];
      let readings: { time: number; x: number; y: number; z: number; value: number }[] = [];
      let truth: ReturnType<typeof parseVtk> | undefined;
      for (const time of times) {
        const settings = structuredClone(state);
        settings.values.problem.endTime = time;
        await invoke('study_set_settings', { studyId: study.id, caseSettings: settings as unknown as Json });
        const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: time !== times[0] }) as Planned);
        truth = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
        const model = truth, values = model.fields.find(f => f.variable === 'TEMPERATURE')!.values;
        const low = model.bounds.min[0]!, length = model.bounds.max[0]! - low;
        readings = [...readings, ...[0.3, 0.7].map(share => {
          let nearest = 0, best = Infinity;
          for (let n = 0; n < model.nodeCount; n++) { const d = Math.abs(model.coords[3 * n]! - low - share * length); if (d < best) { best = d; nearest = n; } }
          return { time, x: model.coords[3 * nearest]!, y: model.coords[3 * nearest + 1]!, z: model.coords[3 * nearest + 2]!, value: values[nearest]! };
        })];
      }
      const out = await invoke('study_assimilate', { studyId: study.id, readings, initial: 300, spread: 30, noise: 0.5, members: 10, seed: 3 }) as { estimate: string; summary: string; runs: number; bias?: string };
      console.info(out.summary);
      const estimate = parseVtk(await fs.readFile(out.estimate, 'utf8'));
      const exact = truth!.fields.find(f => f.variable === 'TEMPERATURE')!.values;
      const error = (name: string) => Math.sqrt(estimate.fields.find(f => f.variable === name)!.values.reduce((s, v, i) => s + (v - exact[i]!) ** 2, 0) / exact.length);
      console.info('rms error', 'corrected', error('TEMPERATURE_estimate'), 'uncorrected', error('TEMPERATURE_uncorrected'), 'runs', out.runs);
      expect(error('TEMPERATURE_estimate')).toBeLessThan(0.5 * error('TEMPERATURE_uncorrected'));
      expect(out.bias).toBeUndefined();
    } finally {
      await close();
    }
  }, 900_000);
  it('says the model is biased when the readings come from another heat transfer coefficient, and stops at a limit', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('assimilate-bias');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1 / 30, 0.004, 0.004] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Hot', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Cold', surfaces: ['face-5'] });
      const state = defaultCaseState(convectionDiffusion.decl);
      Object.assign(state.values.problem, { solverType: 'transient', startTime: 0, timeStep: 50, endTime: 1000 });
      state.output = { ...state.output, nodalVariables: ['TEMPERATURE'] } as never;
      // The truth starts at 340 everywhere; the correction is told 300.
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'temperature', smpPath: 'Hot', values: { value: 400 } },
        // The truth loses heat from this end a hundred times faster than the study assumes.
        { conditionId: 'thermalFace', smpPath: 'Cold', values: { ambientTemperature: 300, addConvection: true, convectionCoefficient: 2000 } },
        { conditionId: 'initialTemperature', smpPath: 'Solid', values: { value: 340 } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: { DENSITY: 7850, CONDUCTIVITY: 55.6, SPECIFIC_HEAT: 460 } }];
      const study = await invoke('study_create', { name: 'Bar', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.012, sizeMax: 0.012 }, caseSettings: state as unknown as Json });
      // The truth at each measurement time, from runs of the study itself.
      const times = [200, 400, 600, 800, 1000];
      let readings: { time: number; x: number; y: number; z: number; value: number }[] = [];
      let truth: ReturnType<typeof parseVtk> | undefined;
      for (const time of times) {
        const settings = structuredClone(state);
        settings.values.problem.endTime = time;
        await invoke('study_set_settings', { studyId: study.id, caseSettings: settings as unknown as Json });
        const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: time !== times[0] }) as Planned);
        truth = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
        const model = truth, values = model.fields.find(f => f.variable === 'TEMPERATURE')!.values;
        const low = model.bounds.min[0]!, length = model.bounds.max[0]! - low;
        readings = [...readings, ...[0.3, 0.7].map(share => {
          let nearest = 0, best = Infinity;
          for (let n = 0; n < model.nodeCount; n++) { const d = Math.abs(model.coords[3 * n]! - low - share * length); if (d < best) { best = d; nearest = n; } }
          return { time, x: model.coords[3 * nearest]!, y: model.coords[3 * nearest + 1]!, z: model.coords[3 * nearest + 2]!, value: values[nearest]! };
        })];
      }
      const wrong = structuredClone(state);
      wrong.values.problem.endTime = 1000;
      (wrong.assignments as unknown as Array<{ conditionId: string; values: { convectionCoefficient: number } }>).find(a => a.conditionId === 'thermalFace')!.values.convectionCoefficient = 20;
      await invoke('study_set_settings', { studyId: study.id, caseSettings: wrong as unknown as Json });
      await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const ask = { studyId: study.id, readings, initial: 340, spread: 5, noise: 0.5, members: 10, seed: 3 };
      const out = await invoke('study_assimilate', ask) as { summary: string; bias?: string };
      console.info(out.summary);
      expect(out.bias).toContain('probably biased');
      const stopped = await invoke('study_assimilate', { ...ask, min: 339, max: 341 }) as { summary: string; stopped?: string };
      console.info(stopped.summary);
      expect(stopped.summary).toContain('left the limits');
    } finally {
      await close();
    }
  }, 900_000);
});
