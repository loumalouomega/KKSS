// Opt-in: a wire heated by its own current against the closed forms, solved and
// reviewed through the study queue.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import type { Evidence, Json, Study } from '../app/main/services/workflows/contracts';

const [area, sigma] = [Math.PI * 0.002 ** 2, 1.45e6];

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark: heated wire', () => {
  it('reaches the calculated temperatures, insulated and with cooled ends', async () => {
    const { root, invoke, solve, close } = await liveProject('heated-wire');
    const results: Record<string, NonNullable<Evidence['jouleHeating']>> = {};
    try {
      const published = benchmarkFolder('heated-wire');
      const mesh = path.join(root, 'wire.mdpa');
      await fs.copyFile(path.join(published, 'wire.mdpa'), mesh);
      for (const name of ['wire-insulated', 'wire-cooled-ends']) {
        const state = JSON.parse(await fs.readFile(path.join(published, `${name}.kratoscase.json`), 'utf8')) as Json;
        const study = await invoke('study_create', { name, source: mesh }) as Study;
        await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
        await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
        const review = await invoke('run_review', { studyId: study.id, runId }) as { evidence: Evidence };
        results[name] = review.evidence.jouleHeating!;
        console.info(name, JSON.stringify(results[name]), review.evidence.findings);
      }
    } finally {
      await close();
    }
    const insulated = results['wire-insulated']!, cooled = results['wire-cooled-ends']!;
    const rise = (30 / area) ** 2 / sigma * 50 / (7850 * 490);
    expect(insulated.maxTemperature!.value).toBeCloseTo(300 + rise, 2);
    expect(insulated.maxTemperature!.value).toBeCloseTo(351.09, 1);
    expect(insulated.energy! / (900 * 0.06 / (sigma * area) * 50)).toBeCloseTo(1, 5);
    expect(cooled.maxTemperature!.value - 300).toBeCloseTo(sigma * 0.02 ** 2 / (8 * 16), 2);
    expect(cooled.terminals.find(t => t.name === 'Top')!.current / (0.02 * sigma * area / 0.06)).toBeCloseTo(1, 5);
  }, 600_000);
});
