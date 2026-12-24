// Opt-in: shrink a real failing case with the real generator and solver.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject } from './helpers/liveProject';
import type { Json } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 shrink a failing case', () => {
  it('keeps the broken assignment and drops the unrelated loads', async () => {
    const { invoke, cantilever, studyOf, close } = await liveProject('shrink');
    try {
      const { study, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } });
      // A healthy case has nothing to shrink.
      expect(await invoke('study_shrink_failure', { studyId: study.id })).toMatchObject({ status: 'does not fail', runs: 1 });
      state.assignments = [...state.assignments, { conditionId: 'selfWeight', smpPath: 'Solid', values: { modulus: 9.81, direction: [0, 0, -1] } },
        { conditionId: 'displacement', smpPath: 'Nowhere', values: { value: [0, 0, 0], constrained: true } }] as never;
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state as unknown as Json });
      const out = await invoke('study_shrink_failure', { studyId: study.id }) as { status: string; failure: string; removed: string[]; files: string[]; directory: string; summary: string };
      console.info(out.summary);
      expect(out.status).toBe('reduced');
      expect(out.failure).toContain('Nowhere');
      expect(out.removed).toEqual(expect.arrayContaining(['surfaceLoad on Load', 'selfWeight on Solid']));
      expect(out.removed.join()).not.toContain('Nowhere');
      expect(out.files).toContain('mesh.mdpa');
      expect((await fs.readFile(path.join(out.directory, 'mesh.mdpa'), 'utf8')).length).toBeGreaterThan(0);
      expect((await studyOf(study.id)).caseSettings).toEqual(state);
    } finally {
      await close();
    }
  }, 600_000);
});
