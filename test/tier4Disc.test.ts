// Opt-in live benchmark with a textbook answer: a thin solid disc spinning
// about its axis. Plane stress gives, at the centre, σ = (3 + ν)/8 · ρω²R²,
// and the largest radial displacement, which lies inside the rim at
// r = R·√((3 + ν)/(3(1 + ν))): u = (1 − ν) ρω² r (3 + ν) R² / (12E).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark rotating disc', () => {
  it('reaches the textbook centre stress and largest radial displacement', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('disc');
    try {
      // The published model and case (doc/public/examples/benchmarks) are what gets solved.
      const published = path.join(__dirname, '../doc/public/examples/benchmarks');
      const geometry = path.join(root, 'disc.stp');
      for (const suffix of ['', '.edits.json', '.parts.json']) await fs.copyFile(path.join(published, `disc.stp${suffix}`), geometry + suffix);
      const state = JSON.parse(await fs.readFile(path.join(published, 'disc.kratoscase.json'), 'utf8')) as Json;
      const [density, poisson, young, omega, radius] = [7850, 0.3, 2.1e11, 100, 1];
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

  it('gives the same answer for a sector held by cyclic symmetry', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('disc-cyclic');
    try {
      const published = path.join(__dirname, '../doc/public/examples/benchmarks');
      const mesh = path.join(root, 'disc-sector.mdpa');
      await fs.copyFile(path.join(published, 'disc-sector.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'disc-sector.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Disc sector', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const resultPath = path.resolve(root, await lastResult(study.id, runId));
      const read = async (field: string, component: string, unit: string) => ((await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath, field, kind: 'Nodal', component, region: 'global', reduction: 'max', unit })) as { quantity: { value: number } }).quantity.value;
      const [density, poisson, young, omega] = [7850, 0.3, 2.1e11, 100];
      const load = density * omega * omega, at = Math.sqrt((3 + poisson) / (3 * (1 + poisson)));
      const stress = (3 + poisson) / 8 * load, moves = (1 - poisson) * load * at * (3 + poisson) / (12 * young);
      const peak = await read('VON_MISES_STRESS', 'scalar', 'Pa'), furthest = await read('DISPLACEMENT', 'x', 'm');
      console.info(`cyclic: stress ${peak} (${stress}), radial ${furthest} (${moves})`);
      expect(Math.abs(peak - stress) / stress).toBeLessThan(0.01);
      expect(Math.abs(furthest - moves) / moves).toBeLessThan(0.01);
    } finally {
      await close();
    }
  }, 600_000);
});
