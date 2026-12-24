// Opt-in: a solved case restated in millimetres gives the same physics.
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { liveProject, type Planned, type ToolResult } from './helpers/liveProject';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 restated units', () => {
  it('agrees after restating a cantilever in millimetres', async () => {
    const { root, invoke, solve, lastResult, cantilever, close } = await liveProject('units');
    try {
      const { study, runId } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1e5, direction: [0, -1, 0] } });
      const saved = async (studyId: string, run: string) => {
        const resultPath = path.resolve(root, await lastResult(studyId, run));
        for (const [field, component, reduction] of [['DISPLACEMENT', 'magnitude', 'max'], ['DISPLACEMENT', 'y', 'min'], ['VON_MISES_STRESS', 'scalar', 'max'], ['REACTION', 'y', 'max']] as const) await invoke('run_quantity_evaluate', { studyId, runId: run, resultPath, field, kind: 'Nodal', component, region: 'global', reduction, unit: field === 'DISPLACEMENT' ? 'm' : field === 'REACTION' ? 'N' : 'Pa' });
      };
      await saved(study.id, runId);
      const copy = await invoke('study_turned_copy', { studyId: study.id, transform: 'millimetres' }) as { studyId: string };
      const restated = await solve(await invoke('queue_plan_preview', { studyId: copy.studyId, reuseMesh: true }) as Planned);
      await saved(copy.studyId, restated);
      const report = await invoke('run_turned_check', { studyId: copy.studyId, runId: restated }) as ToolResult & { status: string; rows: { quantity: string; status: string; detail: string }[] };
      console.info(report.rows.map(r => `${r.status} ${r.quantity}: ${r.detail}`).join('\n'));
      expect(report.status).toBe('consistent');
      expect(report.rows.every(r => r.status === 'consistent')).toBe(true);
    } finally {
      await close();
    }
  }, 900_000);
});
