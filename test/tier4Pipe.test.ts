// Opt-in: a thick pipe under inner pressure against the Lamé solution.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark pressurised pipe', () => {
  it('matches the Lamé solution at the inner face', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('pipe');
    try {
      const published = benchmarkFolder('pressurised-pipe');
      const mesh = path.join(root, 'pipe.mdpa');
      await fs.copyFile(path.join(published, 'pipe.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'pipe.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Pipe', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const model = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
      const values = (name: string) => model.fields.find(f => f.variable === name)!.values;
      const u = values('DISPLACEMENT'), stress = values('VON_MISES_STRESS');
      let moves = 0, peak = 0;
      for (let n = 0; n < model.nodeCount; n++) {
        moves = Math.max(moves, Math.hypot(u[3 * n]!, u[3 * n + 1]!));
        peak = Math.max(peak, stress[n]!);
      }
      // Plane strain, a = 1, b = 2, p = 1 MPa.
      const [a, b, p, young, nu] = [1, 2, 1e6, 210e9, 0.3];
      const k = p * a * a / (b * b - a * a);
      const radial = -p, hoop = k * (1 + b * b / (a * a)), axial = nu * (radial + hoop);
      const mises = Math.sqrt(((radial - hoop) ** 2 + (hoop - axial) ** 2 + (axial - radial) ** 2) / 2);
      const expected = (1 + nu) / young * k * ((1 - 2 * nu) * a + b * b / a);
      console.info(`pipe: radial ${moves} (${expected}), von Mises ${peak} (${mises})`);
      expect(Math.abs(moves / expected - 1)).toBeLessThan(0.01);
      expect(Math.abs(peak / mises - 1)).toBeLessThan(0.03);
    } finally {
      await close();
    }
  }, 600_000);
});
