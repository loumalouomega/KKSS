// Opt-in live acceptance for the long-study check (longStudyProbe.ts).
import { describe, expect, it } from 'vitest';
import { liveProject } from './helpers/liveProject';
import type { ProbeRow } from '../app/main/services/workflows/longStudyProbe';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 long-study check', () => {
  it('reads ready on a tight solver and noisy on a very loose one', async () => {
    const { invoke, solve, measure, cantilever, close } = await liveProject('probe');
    try {
      const { study, runId, state } = await cantilever({ conditionId: 'surfacePressure', values: { value: 100_000 } });
      const probe = async (tolerance: number) => {
        const settings = structuredClone(state);
        Object.assign(settings.values.problem, { linearSolver: 'cg', preconditioner: 'diagonal', linearTolerance: tolerance, linearMaxIteration: 5000,
          // The solver's own residual check would otherwise repair a sloppy linear solve.
          ...(tolerance > 1e-3 ? { linearMaxIteration: 40, residualRelTol: 1, residualAbsTol: 1e9 } : {}) });
        await invoke('study_set_settings', { studyId: study.id, caseSettings: settings as never });
        const base = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as { previewId: string; runId: string });
        await measure(study.id, base);
        const preview = await invoke('queue_probe_preview', { studyId: study.id, path: 'materials.0.values.YOUNG_MODULUS' }) as { previewId: string; variants: { id: string; runId: string }[] };
        await solve(preview);
        for (const v of preview.variants) await measure(v.id, v.runId);
        const out = await invoke('run_probe_check', { studyId: study.id }) as { quantities: ProbeRow[] };
        console.info(tolerance, JSON.stringify(out.quantities.map(r => [r.quantity, r.verdict, r.detail])));
        return out.quantities.find(r => r.quantity.startsWith('max DISPLACEMENT magnitude'))!.verdict;
      };
      expect(runId).toBeTruthy();
      expect(await probe(1e-9)).toBe('looks-ready');
      expect(await probe(0.5)).toBe('noisy');
    } finally {
      await close();
    }
  }, 900_000);
});
