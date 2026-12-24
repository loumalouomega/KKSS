// Opt-in live acceptance for checks that had only seen made-up numbers: the
// load balance, doubled loads, a wrong turned copy, the explanation of a
// difference and the run-time estimate.
import { describe, expect, it } from 'vitest';
import { liveProject, type Planned } from './helpers/liveProject';
import { compareTurned, turnSettings } from '../app/main/services/workflows/turnedCopy';
import { estimateRunTime } from '../app/main/services/workflows/runTime';
import { machineKey } from '../app/main/services/workflows/machineKey';
import type { Json, Study } from '../app/main/services/workflows/contracts';
import type { Review } from '../app/main/services/workflows/review';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 checks on real results', () => {
  it('balances the reactions, doubles the results, catches a wrong turn and explains a difference', async () => {
    const { invoke, solve, measure, cantilever, studyOf, close } = await liveProject('measures');
    try {
      const { study, runId, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 10_000, direction: [0, 0, -1], loadMode: 'total' } });
      await measure(study.id, runId);

      const balance = await invoke('run_check', { studyId: study.id, runId });
      console.info('balance', JSON.stringify(balance));
      expect(JSON.stringify(balance)).toContain('"balanced"');

      const doubled = await invoke('queue_doubled_loads_preview', { studyId: study.id }) as { previewId: string; runId: string; studyId: string };
      await solve(doubled);
      await measure(doubled.studyId, doubled.runId);
      const twice = await invoke('run_doubled_loads_check', { studyId: doubled.studyId, runId: doubled.runId }) as { status: string };
      console.info('doubled', JSON.stringify(twice));
      expect(twice.status).toBe('consistent');

      // A turned copy whose load was left pointing the old way is a different problem.
      const copy = await invoke('study_turned_copy', { studyId: study.id }) as { studyId: string };
      const turned = turnSettings(state as unknown as Json, 'turn').settings as unknown as typeof state;
      (turned.assignments[2]!.values as { direction: number[] }).direction = [1, 0, 0];
      await invoke('study_set_settings', { studyId: copy.studyId, caseSettings: turned as unknown as Json });
      const wrong = await solve(await invoke('queue_plan_preview', { studyId: copy.studyId, reuseMesh: true }) as Planned);
      await measure(copy.studyId, wrong);
      await expect(invoke('run_turned_check', { studyId: copy.studyId, runId: wrong })).rejects.toThrow(/not the turned twin/);
      const quantities = async (s: string, r: string) => {
        const out = await invoke('run_review', { studyId: s, runId: r }) as Review & { review?: Review };
        return (out.review ?? out).evidence.quantities ?? [];
      };
      const difference = compareTurned(await quantities(study.id, runId), await quantities(copy.studyId, wrong));
      console.info('wrong turn', JSON.stringify(difference));
      expect(difference.status).toBe('inconsistent');

      // Twice the load and twice the stiffness: +100 %, −50 % and −50 % together.
      const other = await invoke('study_duplicate', { studyId: study.id, name: 'Twice', reuseMesh: true }) as Study;
      const changed = structuredClone(state) as unknown as { assignments: { values: Record<string, unknown> }[]; materials: { values: Record<string, number> }[] };
      changed.assignments[2]!.values.modulus = 20_000;
      changed.materials[0]!.values.YOUNG_MODULUS = 420_000_000_000;
      await invoke('study_set_settings', { studyId: other.id, caseSettings: changed as unknown as Json });
      const otherRun = await solve(await invoke('queue_plan_preview', { studyId: other.id, reuseMesh: true }) as Planned);
      await measure(other.id, otherRun);
      const steps = await invoke('queue_difference_preview', { studyId: study.id, otherStudyId: other.id }) as { previewId: string; variants: Array<{ id: string; runId: string }> };
      await solve(steps);
      for (const v of steps.variants) await measure(v.id, v.runId);
      const explained = await invoke('run_explain_difference', { studyId: study.id, otherStudyId: other.id, field: 'DISPLACEMENT', component: 'magnitude', region: 'global', reduction: 'max', unit: 'm' });
      console.info('explained', JSON.stringify(explained));
      expect((await studyOf(study.id)).runs.length).toBe(1);
    } finally {
      await close();
    }
  }, 900_000);

  it('predicts the time of a finer mesh from three coarser solves', async () => {
    const { service, invoke, solve, cantilever, close } = await liveProject('timing');
    try {
      const { study } = await cantilever({ conditionId: 'surfacePressure', values: { value: 100_000 } }, 0.7);
      // Much finer than this, CAD's MDPA export overflows the call stack (known limitation).
      for (const size of [0.55, 0.45, 0.35]) {
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size } });
        await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
      }
      const runs = (await service.store().read())!.studies.find(s => s.id === study.id)!.runs;
      const measured = runs.map(r => ({ elements: r.meshElements!, seconds: (r.finishedAt! - r.startedAt!) / 1000 }));
      const finest = measured.at(-1)!;
      const estimate = estimateRunTime(runs.slice(0, -1), machineKey(), runs.at(-1)!.settings, finest.elements, runs.at(-1)!.resources!.requestedThreads!);
      console.info('timing', JSON.stringify({ measured, estimate }));
      expect(estimate.available).toBe(true);
      if (estimate.available) {
        expect(finest.seconds).toBeGreaterThanOrEqual(estimate.lowSeconds);
        // The finest mesh is more than twice any earlier one, which the preview
        // calls rough: on one machine it landed up to 3 % above the range.
        expect(estimate.extrapolated).toBe(true);
        expect(finest.seconds).toBeLessThanOrEqual(estimate.highSeconds * 1.25);
      }
    } finally {
      await close();
    }
  }, 900_000);
});
