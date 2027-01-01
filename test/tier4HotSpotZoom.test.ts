// Opt-in: the edge of a hole in a plate, looked at more closely through the study
// queue, against a mesh that is fine everywhere (33.34 MPa: 4 times finer, quadratic).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { plateCase, plateMdpa } from './helpers/plateWithHole';
import type { Json, Study } from '../app/main/services/workflows/contracts';
import type { ZoomResult } from '../app/main/services/workflows/hotSpotZoom';
import { applyOp } from '../mesh-host/src/parser/operations';
import { parseMdpa } from '../mesh-host/src/parser/mdpaParser';
import { writeMdpa } from '../mesh-host/src/parser/writers/mdpaWriter';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 closer look at a hot spot', () => {
  it('finds the peak of a fine mesh from a coarse one, and says when the box is too small', async () => {
    const { root, invoke, solve, close } = await liveProject('zoom');
    try {
      const mesh = path.join(root, 'plate.mdpa');
      await fs.writeFile(mesh, writeMdpa(applyOp(parseMdpa(plateMdpa()), { op: 'linearToQuadratic', round: true }).model));
      const study = await invoke('study_create', { name: 'Plate', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: plateCase() as unknown as Json });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const look = async (args: Record<string, unknown>, dropped: string[]): Promise<ZoomResult> => {
        const made = await invoke('study_zoom', { studyId: study.id, runId, ...args }) as { studyId: string; summary: string; dropped: string[] };
        console.info(made.summary);
        expect(made.dropped).toEqual(dropped);
        const run = await solve(await invoke('queue_plan_preview', { studyId: made.studyId, reuseMesh: true }) as Planned);
        const { evidence } = await invoke('run_review', { studyId: made.studyId, runId: run }) as { evidence: { zoom?: ZoomResult } };
        console.info(evidence.zoom);
        expect(evidence.zoom?.status, evidence.zoom?.reason).toBe('ok');
        return evidence.zoom!;
      };
      const found = await look({}, ['surfacePressure on Pulled']);
      expect(Math.abs(found.highest! / 33.34e6 - 1)).toBeLessThan(0.02);
      expect(found).toMatchObject({ tooSmall: false, peakAtCut: false });
      // Beside the hole the peak is not in the box.
      expect((await look({ center: [0, 2, 0], size: 0.6, levels: 1 }, ['displacement on OnX', 'surfacePressure on Pulled'])).peakAtCut).toBe(true);
    } finally {
      await close();
    }
  }, 900_000);
});
