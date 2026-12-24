// Opt-in live benchmark with a published answer: NAFEMS T2, one-dimensional
// conduction with radiation to ambient at one end (927 K at that end).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh/src/problemtype/api';
import { convectionDiffusion } from '../mesh/src/problemtype/builtins/convectionDiffusion';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark NAFEMS T2', () => {
  it('reaches 927 K at the radiating end on three meshes', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('t2');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      // A 0.1 m bar; the sides are insulated, so the cross-section does not matter.
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1 / 30, 0.004, 0.004] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Hot', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Radiating', surfaces: ['face-5'] });
      const state = defaultCaseState(convectionDiffusion.decl);
      Object.assign(state.values.problem, { solverType: 'stationary', analysisType: 'non_linear', computeReactions: true, maxIteration: 30 });
      state.output = { ...state.output, nodalVariables: ['TEMPERATURE', 'REACTION_FLUX'] } as never;
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'temperature', smpPath: 'Hot', values: { value: 1000 } },
        { conditionId: 'thermalFace', smpPath: 'Radiating', values: { ambientTemperature: 300, addRadiation: true, emissivity: 0.98, addConvection: false } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: { DENSITY: 7850, CONDUCTIVITY: 55.6, SPECIFIC_HEAT: 460 } }];
      const study = await invoke('study_create', { name: 'NAFEMS T2', source: geometry }) as Study;
      for (const size of [0.03, 0.02, 0.012]) {
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size }, caseSettings: state as unknown as Json });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
        const file = path.resolve(root, await lastResult(study.id, runId));
        const end = await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath: file, field: 'TEMPERATURE', kind: 'Nodal', component: 'scalar', region: 'global', reduction: 'min', unit: 'K' }) as { quantity: { value: number } };
        console.info(`size ${size}: radiating end ${end.quantity.value} K`);
        expect(Math.abs(end.quantity.value - 927)).toBeLessThan(1);
      }
    } finally {
      await close();
    }
  }, 900_000);
});
