// Opt-in: does the run review notice the mistakes the pre-solve check misses?
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { liveProject, type Planned, type ToolResult } from './helpers/liveProject';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 planted mistakes', () => {
  it('notices a stiffer material through a limit, on a solved copy', async () => {
    const { root, invoke, solve, lastResult, cantilever, close } = await liveProject('planted');
    try {
      const { study, runId } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1e5, direction: [0, -1, 0] } });
      const resultPath = path.resolve(root, await lastResult(study.id, runId));
      const tip = await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath, field: 'DISPLACEMENT', kind: 'Nodal', component: 'magnitude', region: 'global', reduction: 'max', unit: 'm' }) as { quantity: { value: number } };
      const value = tip.quantity.value;
      await invoke('study_limits_set', { studyId: study.id, limits: [{ label: 'tip', kind: 'band', field: 'DISPLACEMENT', component: 'magnitude', region: 'global', unit: 'm', low: 0.9 * value, high: 1.1 * value }], apply: true });
      const planned = await invoke('queue_planted_mistakes_preview', { studyId: study.id }) as Planned & { runCount: number; summary: string[] };
      console.info(planned.summary.join('\n'));
      await solve(planned);
      const report = await invoke('run_planted_mistakes_score', { studyId: study.id }) as ToolResult & { mistakes: { id: string; outcome: string; noticed: string[] }[] };
      console.info(report.mistakes.map(m => `${m.id}: ${m.outcome} ${m.noticed.join(' | ')}`).join('\n'));
      expect(report.mistakes.find(m => m.id === 'young-half-again')!.outcome).toBe('noticed');
    } finally {
      await close();
    }
  }, 900_000);
});
