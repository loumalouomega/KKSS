// Opt-in live benchmark with a textbook answer: a thin solid disc spinning
// about its axis. Plane stress gives, at the centre, σ = (3 + ν)/8 · ρω²R²,
// and the largest radial displacement, which lies inside the rim at
// r = R·√((3 + ν)/(3(1 + ν))): u = (1 − ν) ρω² r (3 + ν) R² / (12E).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh/src/problemtype/api';
import { structural } from '../mesh/src/problemtype/builtins/structural';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark rotating disc', () => {
  it('reaches the textbook centre stress and largest radial displacement', async () => {
    const { root, invoke, solve, lastResult, cadCall, close } = await liveProject('disc');
    try {
      const geometry = path.join(root, 'disc.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      // A quarter of a disc of radius 1 and thickness 0.05: the cylinder cut by the sample block.
      await cadCall('apply_edit_ops', { path: geometry, ops: [
        { op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [1, 1, 0.01] },
        { op: 'translate', targets: ['solid-0'], vec: [1.5, 2, 0] },
        { op: 'addCylinder', center: [0, 0, -0.1], axis: [0, 0, 1], radius: 1, height: 0.2 },
        { op: 'boolean', kind: 'intersect', a: ['solid-1'], b: ['solid-0'] },
      ] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      for (const [name, face] of [['CutX', 'face-2'], ['CutY', 'face-4'], ['Bottom', 'face-3']]) await cadCall('set_part', { path: geometry, name, surfaces: [face] });
      const [density, poisson, young, omega, radius] = [7850, 0.3, 2.1e11, 100, 1];
      const state = defaultCaseState(structural.decl);
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'displacement', smpPath: 'CutX', values: { value: [0, null, null], constrained: true } },
        { conditionId: 'displacement', smpPath: 'CutY', values: { value: [null, 0, null], constrained: true } },
        { conditionId: 'displacement', smpPath: 'Bottom', values: { value: [null, null, 0], constrained: true } },
        { conditionId: 'centrifugal', smpPath: 'Solid', values: { axis: 'z', omega } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: density, YOUNG_MODULUS: young, POISSON_RATIO: poisson } }];
      const study = await invoke('study_create', { name: 'Rotating disc', source: geometry }) as Study;
      const load = density * omega * omega * radius * radius;
      const stress = (3 + poisson) / 8 * load, at = radius * Math.sqrt((3 + poisson) / (3 * (1 + poisson))), moves = (1 - poisson) * load * at * (3 + poisson) / (12 * young);
      const solved = async (settings: unknown, size: number) => {
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size }, caseSettings: settings as Json });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
        const resultPath = path.resolve(root, await lastResult(study.id, runId));
        const read = async (field: string, component: string, unit: string) => ((await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath, field, kind: 'Nodal', component, region: 'global', reduction: 'max', unit })) as { quantity: { value: number } }).quantity.value;
        const peak = await read('VON_MISES_STRESS', 'scalar', 'Pa'), furthest = await read('DISPLACEMENT', 'x', 'm');
        console.info(`size ${size}: stress ${peak} (${stress}), radial ${furthest} (${moves})`);
        return { peak, furthest };
      };
      const close_to = ({ peak, furthest }: { peak: number; furthest: number }) => {
        expect(Math.abs(peak - stress) / stress).toBeLessThan(0.005);
        expect(Math.abs(furthest - moves) / moves).toBeLessThan(0.005);
      };
      await solved(state, 0.08);
      close_to(await solved(state, 0.025));
    } finally {
      await close();
    }
  }, 900_000);
});
