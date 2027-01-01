// Opt-in: two charged spheres against the exact image-charge series, solved and
// reviewed through the study queue.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import type { Evidence, Json, Study } from '../app/main/services/workflows/contracts';

function exactCapacitance(a: number, d: number): number {
  const beta = Math.acosh(d / (2 * a));
  let sum = 0;
  for (let n = 1; n < 40; n++) sum += 1 / Math.sinh(n * beta);
  return 2 * Math.PI * 8.8541878128e-12 * a * Math.sinh(beta) * sum;
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark: two charged spheres', () => {
  it('matches the exact capacitance and improves on the finer mesh', async () => {
    const { root, invoke, solve, close } = await liveProject('two-spheres');
    const exact = exactCapacitance(0.1, 0.6);
    const errors: number[] = [];
    try {
      const published = benchmarkFolder('two-spheres');
      const state = JSON.parse(await fs.readFile(path.join(published, 'spheres.kratoscase.json'), 'utf8')) as Json;
      for (const name of ['spheres-coarse', 'spheres-fine']) {
        const mesh = path.join(root, `${name}.mdpa`);
        await fs.copyFile(path.join(published, `${name}.mdpa`), mesh);
        const study = await invoke('study_create', { name, source: mesh }) as Study;
        await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
        await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
        const review = await invoke('run_review', { studyId: study.id, runId }) as { evidence: Evidence };
        const results = review.evidence.electrostatics!;
        // The mesh is a quarter of the model.
        const capacitance = 4 * results.capacitances[0]!.value;
        console.info(`${name}: ${capacitance} F (${exact})`, results.maxField, review.evidence.findings);
        errors.push(Math.abs(capacitance / exact - 1));
        // One volt between the spheres: the charge is C and the energy C/2.
        expect(4 * results.electrodes[0]!.charge / capacitance).toBeCloseTo(1, 3);
        expect(8 * results.energy / capacitance).toBeCloseTo(1, 3);
      }
    } finally {
      await close();
    }
    expect(errors[0]).toBeLessThan(0.03);
    expect(errors[1]).toBeLessThan(0.01);
  }, 600_000);
});
