// Opt-in: NAFEMS LE1 and LE10 and Cook's membrane against their published values.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

/** Solves the published files and returns how to read a nodal field at a point. */
async function solvePublished(folder: string, stem: string): Promise<(field: string, at: [number, number, number]) => number[]> {
  const { root, invoke, solve, lastResult, close } = await liveProject(stem);
  try {
    const published = benchmarkFolder(folder), mesh = path.join(root, `${stem}.mdpa`);
    await fs.copyFile(path.join(published, `${stem}.mdpa`), mesh);
    const state = JSON.parse(await fs.readFile(path.join(published, `${stem}.kratoscase.json`), 'utf8')) as Json;
    const study = await invoke('study_create', { name: stem, source: mesh }) as Study;
    await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
    await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
    const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
    const model = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8'));
    return (name, at) => {
      const node = Array.from({ length: model.nodeCount }, (_, n) => n)
        .find(n => at.every((x, k) => Math.abs(model.coords[3 * n + k]! - x) < 1e-5));
      const field = model.fields.find(f => f.kind === 'Nodal' && f.variable === name);
      if (node === undefined || !field) throw new Error(`No ${name} at ${at.join(', ')}.`);
      return Array.from(field.values.slice(node * field.components, (node + 1) * field.components));
    };
  } finally {
    await close();
  }
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmarks with published stress', () => {
  it('reads the published stress of NAFEMS LE1 at D', async () => {
    const at = await solvePublished('nafems-stress', 'le1');
    // The inner edge is free, so the vertical stress at D is all there is.
    const stress = at('VON_MISES_STRESS', [2, 0, 0])[0]! / 1e6;
    console.info(`LE1: ${stress} MPa (92.7)`);
    expect(Math.abs(stress / 92.7 - 1)).toBeLessThan(0.01);
  }, 600_000);

  it('reads the published stress of NAFEMS LE10 at D', async () => {
    const at = await solvePublished('nafems-stress', 'le10');
    // At D the plate has the published -5.38 MPa along y, the 1 MPa pressure on top and nothing along x.
    const [y, z] = [-5.38, -1], expected = Math.sqrt((y ** 2 + z ** 2 + (y - z) ** 2) / 2);
    const stress = at('VON_MISES_STRESS', [2, 0, 0.6])[0]! / 1e6;
    console.info(`LE10: ${stress} MPa (${expected})`);
    expect(Math.abs(stress / expected - 1)).toBeLessThan(0.02);
  }, 600_000);

  it("reads the published deflection of Cook's membrane", async () => {
    const at = await solvePublished('cooks-membrane', 'membrane');
    const up = at('DISPLACEMENT', [48, 52, 0])[1]!;
    console.info(`Cook's membrane: ${up} (23.96)`);
    expect(Math.abs(up / 23.96 - 1)).toBeLessThan(0.005);
  }, 600_000);
});
