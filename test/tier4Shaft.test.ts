// Opt-in live acceptance for the shaft comparison: a clamped stepped shaft in
// mm and MPa, solved and compared with beam theory.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';
import { parseVtkFile } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';
import type { Review } from '../app/main/services/workflows/review';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 shaft comparison', () => {
  it('solves near beam theory away from the step, and shows both in the review', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('shaft');
    try {
      // Diameter 40 for 160 mm, then 30 for 150 mm; clamped at the thick end.
      const geometry = path.join(root, 'shaft.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [
        { op: 'addCylinder', center: [-10, 0, 0], axis: [1, 0, 0], radius: 20, height: 160 },
        { op: 'addCylinder', center: [150, 0, 0], axis: [1, 0, 0], radius: 15, height: 150 },
        { op: 'boolean', kind: 'union', a: ['solid-0', 'solid-1'], b: ['solid-2'] },
      ] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Support', surfaces: ['face-2'] });
      await cadCall('set_part', { path: geometry, name: 'Load', surfaces: ['face-4'] });
      const state = defaultCaseState(structural.decl);
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'displacement', smpPath: 'Support', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'surfaceLoad', smpPath: 'Load', values: { modulus: 1000, direction: [0, -1, 0], loadMode: 'total' } },
      ];
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: 7.85e-9, YOUNG_MODULUS: 210_000, POISSON_RATIO: 0.3 } }];
      const study = await invoke('study_create', { name: 'Stepped shaft', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 5, sizeMax: 5 }, caseSettings: state as unknown as Json });
      const shaft = { segments: [{ length: 160, diameter: 40 }, { length: 150, diameter: 30 }], supports: { type: 'clamped', end: 'start' }, forces: [{ position: 310, force: -1000 }] };
      await invoke('study_shaft_set', { studyId: study.id, shaft });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
      const file = path.resolve(root, await lastResult(study.id, runId));
      await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath: file, field: 'VON_MISES_STRESS', kind: 'Nodal', component: 'scalar', region: 'global', reduction: 'max', unit: 'MPa' });
      const out = await invoke('run_review', { studyId: study.id, runId }) as Review & { review?: Review };
      const comparison = (out.review ?? out).shaft!;
      console.info('shaft', JSON.stringify(comparison));

      // Away from the clamp, the step and the load: the outer fibre at x' = 80 mm.
      const model = await parseVtkFile(file);
      const mises = model.fields.find(f => f.variable === 'VON_MISES_STRESS')!;
      const at = new Map(Array.from(model.nodeIds, (id, i) => [id, i]));
      const near: number[] = [];
      mises.ids.forEach((id, row) => {
        const n = at.get(id)!;
        if (Math.abs(model.coords[3 * n]! - 70) < 8 && Math.abs(model.coords[3 * n + 1]!) > 18) near.push(mises.values[row]!);
      });
      const peak = Math.max(...near);
      // M = 1000 × (310 − 80); σ = 32 M / (π d³) at d = 40, nodes a few mm either side of it.
      const beam = 32 * 1000 * 230 / (Math.PI * 40 ** 3);
      console.info(`Outer fibre at 80 mm: solved ${peak} MPa (${near.length} nodes), beam ${beam} MPa.`);
      expect(peak / beam).toBeGreaterThan(0.75);
      expect(peak / beam).toBeLessThan(1.15);
      expect(comparison.beamVonMises).toBeCloseTo(32 * 1000 * 150 / (Math.PI * 30 ** 3), 3);
      expect(comparison.solvedVonMises).toBeGreaterThan(comparison.beamVonMises * 0.8);
    } finally {
      await close();
    }
  }, 900_000);
});
