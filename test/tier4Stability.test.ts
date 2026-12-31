// Opt-in: a buckling column against Euler's load, and a bar whose frequency
// follows its load, both solved and reviewed through the study queue.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import type { Evidence, Json, Study } from '../app/main/services/workflows/contracts';

async function review(folder: string, meshName: string, caseName: string): Promise<Evidence> {
  const { root, invoke, solve, close } = await liveProject(folder);
  try {
    const published = benchmarkFolder(folder);
    const mesh = path.join(root, meshName);
    await fs.copyFile(path.join(published, meshName), mesh);
    const state = JSON.parse(await fs.readFile(path.join(published, `${caseName}.kratoscase.json`), 'utf8')) as Json;
    const study = await invoke('study_create', { name: caseName, source: mesh }) as Study;
    await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
    await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
    const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
    return (await invoke('run_review', { studyId: study.id, runId }) as { evidence: Evidence }).evidence;
  } finally {
    await close();
  }
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmarks: buckling and frequencies under load', () => {
  it('buckles the clamped column at Euler\'s load', async () => {
    const { stability } = await review('buckling-column', 'column.mdpa', 'column');
    const euler = Math.PI ** 2 * 210e9 * (0.1 * 0.02 ** 3 / 12) / 4;
    const load = stability!.buckling!.factors[0]! * 1000;
    console.info(`column: ${load} N (${euler})`, stability!.buckling!.factors);
    expect(Math.abs(load / euler - 1)).toBeLessThan(0.01);
  }, 600_000);

  it.each([['tension', 55.2], ['compression', 33.8]])('matches the published frequency under %s', async (load, published) => {
    const { stability } = await review('loaded-bar', 'bar.mdpa', `bar-${load}`);
    const { unloaded, loaded } = stability!.loadedFrequencies!;
    console.info(`bar in ${load}: ${unloaded[0]} -> ${loaded[0]} Hz (45.8 -> ${published})`);
    expect(Math.abs(unloaded[0]! / 45.8 - 1)).toBeLessThan(0.01);
    expect(Math.abs(loaded[0]! / published - 1)).toBeLessThan(0.01);
  }, 600_000);
});
