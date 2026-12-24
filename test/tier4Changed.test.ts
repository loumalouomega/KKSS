// Opt-in: a changed case and a deliberately wrong one for the verified thermal
// stress claim. A bar held on three faces, each only in its normal direction,
// grows freely by αΔT·L.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh/src/problemtype/api';
import { structural } from '../mesh/src/problemtype/builtins/structural';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 changed and wrong thermal stress', () => {
  it('an aluminium bar matches αΔT·L, and α in the wrong units does not', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('expand');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 0.25, 0.2] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      for (const [name, face] of [['X', 'face-3'], ['Y', 'face-2'], ['Z', 'face-1']]) await cadCall('set_part', { path: geometry, name, surfaces: [face] });
      const [alpha, rise, length] = [2.3e-5, 80, 18];
      const grows = async (name: string, expansion: number) => {
        const state = defaultCaseState(structural.decl);
        state.assignments = [
          { conditionId: 'parts', smpPath: 'Solid', values: {} },
          { conditionId: 'displacement', smpPath: 'X', values: { value: [0, null, null], constrained: true } },
          { conditionId: 'displacement', smpPath: 'Y', values: { value: [null, 0, null], constrained: true } },
          { conditionId: 'displacement', smpPath: 'Z', values: { value: [null, null, 0], constrained: true } },
          { conditionId: 'temperature', smpPath: 'Solid', values: { value: 293.15 + rise } },
        ] as never;
        state.materials = [{ smpPath: 'Solid', lawId: 'thermal_elastic_3d', values: { DENSITY: 2700, YOUNG_MODULUS: 7e10, POISSON_RATIO: 0.33, THERMAL_EXPANSION_COEFFICIENT: expansion, REFERENCE_TEMPERATURE: 293.15 } }];
        const study = await invoke('study_create', { name, source: geometry }) as Study;
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.4, sizeMax: 0.4 }, caseSettings: state as unknown as Json });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
        const resultPath = path.resolve(root, await lastResult(study.id, runId));
        return ((await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath, field: 'DISPLACEMENT', kind: 'Nodal', component: 'x', region: 'global', reduction: 'max', unit: 'm' })) as { quantity: { value: number } }).quantity.value;
      };
      const exact = alpha * rise * length;
      // The second enters the coefficient in µm/(m·K).
      const changed = await grows('changed', alpha), wrong = await grows('wrong', alpha * 1e6);
      console.info('expansion', changed, wrong, exact);
      expect(Math.abs(changed - exact) / exact).toBeLessThan(1e-4);
      expect(Math.abs(wrong - exact) / exact).toBeGreaterThan(0.5);
    } finally {
      await close();
    }
  }, 900_000);
});
