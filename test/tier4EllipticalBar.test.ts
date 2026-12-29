// Opt-in: a twisted elliptical bar against the torsion formula.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark twisted elliptical bar', () => {
  it('matches the torsion formula halfway along the bar', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('bar');
    try {
      const published = benchmarkFolder('elliptical-bar');
      const mesh = path.join(root, 'bar.mdpa');
      await fs.copyFile(path.join(published, 'bar.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'bar.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Bar', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const model = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
      const stress = model.fields.find(f => f.variable === 'VON_MISES_STRESS')!.values;
      let peak = 0;
      for (let n = 0; n < model.nodeCount; n++) {
        if (Math.abs(model.coords[3 * n + 2]! - 0.3) < 1e-6) peak = Math.max(peak, stress[n]! / Math.sqrt(3));
      }
      const [a, b, torque] = [0.1, 0.05, 1000];
      const expected = 2 * torque / (Math.PI * a * b * b);
      console.info(`elliptical bar: shear ${peak} (${expected})`);
      expect(Math.abs(peak / expected - 1)).toBeLessThan(0.05);
    } finally {
      await close();
    }
  }, 600_000);
});
