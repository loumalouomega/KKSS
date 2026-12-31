// Opt-in: FreeCAD's axisymmetric stepped shaft in tension, solved through the
// study queue from the published files.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark: stepped shaft', () => {
  it('carries the whole load and peaks at the fillet', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('stepped-shaft');
    try {
      const published = benchmarkFolder('stepped-shaft');
      const mesh = path.join(root, 'shaft.mdpa');
      await fs.copyFile(path.join(published, 'shaft.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'shaft.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Shaft', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const model = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
      const values = (name: string) => model.fields.find(f => f.variable === name)!.values;
      let held = 0;
      for (let n = 0; n < model.nodeCount; n++) held -= values('REACTION')[3 * n + 1]!;
      const peak = Math.max(...values('VON_MISES_STRESS'));
      const load = 0.509e6 * Math.PI * 0.025 ** 2;
      console.info(`stepped shaft: ${held} N (${load}), peak ${peak} Pa (965000)`);
      expect(Math.abs(held / load - 1)).toBeLessThan(0.001);
      expect(Math.abs(peak / 0.965e6 - 1)).toBeLessThan(0.02);
    } finally {
      await close();
    }
  }, 600_000);
});
