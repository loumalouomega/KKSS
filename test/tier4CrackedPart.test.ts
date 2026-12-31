// Opt-in: a small circular crack in a large block under tension, through the
// study queue, against K = 2σ√(a/π) (an endless body) on three meshes.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { blockMdpa, blockCase } from './helpers/crackedBlock';
import type { Json, Study } from '../app/main/services/workflows/contracts';
import type { CrackResult } from '../app/main/services/workflows/crackedPart';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 cracked part', () => {
  it('matches the published stress intensity on three meshes and judges it only with a toughness', async () => {
    const { root, invoke, solve, close } = await liveProject('crack');
    try {
      const mesh = path.join(root, 'block.mdpa');
      await fs.writeFile(mesh, blockMdpa(8));
      const study = await invoke('study_create', { name: 'Block', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: blockCase(1e6) as unknown as Json });
      const radius = 0.1, exact = 2 * 1e6 * Math.sqrt(radius / Math.PI);
      const made = await invoke('study_cracked_copy', { studyId: study.id, shape: 'ellipse', center: [0.5, 0.5, 0.52], normal: [0, 0, 1], a: radius, sizes: [0.03, 0.02, 0.012] }) as { studies: { studyId: string }[]; summary: string };
      expect(made.studies).toHaveLength(3);
      const errors: number[] = [];
      let last: { studyId: string; runId: string } | undefined;
      console.info(made.summary);
      for (const { studyId } of made.studies) {
        const runId = await solve(await invoke('queue_plan_preview', { studyId, reuseMesh: true }) as Planned);
        const { evidence, verdicts } = await invoke('run_review', { studyId, runId }) as { evidence: { crack?: CrackResult; findings: { message: string }[] }; verdicts?: { status: string }[] };
        expect(evidence.crack?.status, evidence.crack?.reason).toBe('ok');
        errors.push(evidence.crack!.highest! / exact - 1);
        console.info('highest K / exact - 1 =', errors.at(-1), evidence.crack);
        expect(verdicts?.map(v => v.status)).toEqual(['not-assessed']);
        last = { studyId, runId };
      }
      for (const e of errors) expect(Math.abs(e)).toBeLessThan(0.06);
      expect(Math.abs(errors[2]!)).toBeLessThan(0.03);
      // The verdict follows the toughness without a new solve.
      for (const [toughness, status] of [[2 * exact, 'pass'], [0.5 * exact, 'fail']] as const) {
        await invoke('study_crack_set', { studyId: last!.studyId, crack: { part: 'Crack', toughness } });
        const review = await invoke('run_review', last!) as { verdicts?: { status: string }[] };
        expect(review.verdicts?.map(v => v.status)).toEqual([status]);
      }
    } finally {
      await close();
    }
  }, 1_800_000);
});
