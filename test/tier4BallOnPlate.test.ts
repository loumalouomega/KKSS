// Opt-in: a ball that hits a plate against the Hertz law and the plate's own
// vibration, solved and reviewed through the study queue.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import type { Evidence, Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark: ball on a plate', () => {
  it('rebounds and bends the plate as calculated without finite elements', async () => {
    const { root, invoke, solve, close } = await liveProject('ball-on-plate');
    try {
      const published = benchmarkFolder('ball-on-plate');
      const mesh = path.join(root, 'ball-on-plate.mdpa');
      await fs.copyFile(path.join(published, 'ball-on-plate.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'ball-on-plate.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'ball', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const { evidence } = await invoke('run_review', { studyId: study.id, runId }) as { evidence: Evidence };
      const contact = evidence.particleContact!;
      console.info(JSON.stringify(contact), evidence.findings);
      const mass = 7850 * 4 / 3 * Math.PI * 0.05 ** 3;
      expect((-contact.impulse[2] / mass - 2) / 0.4238).toBeCloseTo(1, 1);
      expect(Math.abs(contact.maxForce!.value / 10578 - 1)).toBeLessThan(0.03);
      expect(Math.abs(contact.maxDisplacement!.value / 0.0024056 - 1)).toBeLessThan(0.01);
      expect(contact.severalFaces).toBe(0);
    } finally {
      await close();
    }
  }, 600_000);
});
