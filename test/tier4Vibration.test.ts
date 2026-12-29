// Opt-in: a vibration started from a static result stays at rest under the same
// load and swings about the loaded shape when the load is doubled.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 vibration from a static result', () => {
  it('rests under the same load and swings between one and three static deflections under twice the load', async () => {
    const { root, invoke, solve, studyOf, lastResult, cantilever, close } = await liveProject('vibration');
    try {
      const { study, runId: first } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 0.8);
      /** The largest downward displacement in a result. */
      const tip = async (file: string) => {
        const values = parseVtk(await fs.readFile(file, 'utf8')).fields.find(f => f.variable === 'DISPLACEMENT')!.values;
        let lowest = 0;
        for (let i = 2; i < values.length; i += 3) lowest = Math.min(lowest, values[i]!);
        return lowest;
      };
      const history = async (studyId: string, runId: string) => {
        const run = (await studyOf(studyId)).runs.find(r => r.id === runId)!;
        const files = run.artifacts.filter(a => a.role === 'result' && a.reference.path.endsWith('.vtk')).map(a => path.resolve(root, a.reference.path)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        return Promise.all(files.map(tip));
      };
      const still = await tip(path.resolve(root, await lastResult(study.id, first)));
      // The first period of a cantilever of this size: steel, length 6, thickness 1.
      const period = 2 * Math.PI / (3.516 / 36 * Math.sqrt(2.069e11 * (1 / 12) / 7850));
      const made = await invoke('study_transient_from_steady', { studyId: study.id, runId: first, timeStep: period / 20, endTime: 2 * period }) as { studyId: string };
      const same = await history(made.studyId, await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned));
      console.info('static', still, 'same load', Math.min(...same), Math.max(...same), same.length, 'period', period);
      for (const value of same) expect(Math.abs(value - still)).toBeLessThan(0.02 * Math.abs(still));
      const state = (await studyOf(made.studyId)).caseSettings as unknown as { assignments: Array<{ conditionId: string; values: { modulus: number } }> };
      state.assignments.find(a => a.conditionId === 'surfaceLoad')!.values.modulus = 2000;
      await invoke('study_set_settings', { studyId: made.studyId, caseSettings: state as unknown as Json });
      const swing = await history(made.studyId, await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned));
      console.info('twice the load', swing.map(v => (v / still).toFixed(2)).join(' '));
      expect(Math.max(...swing.map(v => v / still))).toBeGreaterThan(2.7);
      expect(Math.max(...swing.map(v => v / still))).toBeLessThan(3.2);
      expect(Math.min(...swing.map(v => v / still))).toBeGreaterThan(0.8);
    } finally {
      await close();
    }
  }, 900_000);
});
