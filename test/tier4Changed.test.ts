// Opt-in: a changed case and a deliberately wrong one for the verified
// structural claims. A bar held on faces only in their normal direction has
// exact answers: it grows by αΔT·L, stretches by σL/E and, with ν = 0, rings
// first at √(E/ρ)/(4L).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';
import type { Json, Study } from '../app/main/services/workflows/contracts';

type Live = Awaited<ReturnType<typeof liveProject>>;
/** An 18 × 1 × 1 bar; faces held only in their normal direction. */
async function bar(live: Live, supports: [string, string, (number | null)[]][], parts: [string, string][] = []): Promise<string> {
  const geometry = path.join(live.root, 'bar.stp');
  await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
  await live.cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 0.25, 0.2] }] });
  await live.cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
  for (const [name, face] of [...supports, ...parts]) await live.cadCall('set_part', { path: geometry, name, surfaces: [face] });
  return geometry;
}
const held = (supports: [string, string, (number | null)[]][]) => supports.map(([name, , value]) => ({ conditionId: 'displacement', smpPath: name, values: { value, constrained: true } }));

/** Solves one variant as its own study. */
async function run(live: Live, name: string, geometry: string, problem: Record<string, unknown>, assignments: unknown[], lawId: string, material: Record<string, number>) {
  const state = defaultCaseState(structural.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = [{ conditionId: 'parts', smpPath: 'Solid', values: {} }, ...assignments] as never;
  state.materials = [{ smpPath: 'Solid', lawId, values: material }];
  const study = await live.invoke('study_create', { name, source: geometry }) as Study;
  await live.invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.4, sizeMax: 0.4 }, caseSettings: state as unknown as Json });
  const runId = await live.solve(await live.invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
  return { studyId: study.id, runId };
}
async function furthestX(live: Live, { studyId, runId }: { studyId: string; runId: string }): Promise<number> {
  const resultPath = path.resolve(live.root, await live.lastResult(studyId, runId));
  return ((await live.invoke('run_quantity_evaluate', { studyId, runId, resultPath, field: 'DISPLACEMENT', kind: 'Nodal', component: 'x', region: 'global', reduction: 'max', unit: 'm' })) as { quantity: { value: number } }).quantity.value;
}
const off = (value: number, exact: number) => Math.abs(value - exact) / exact;

const FREE: [string, string, (number | null)[]][] = [['X', 'face-3', [0, null, null]], ['Y', 'face-2', [null, 0, null]], ['Z', 'face-1', [null, null, 0]]];

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 changed and wrong structural cases', () => {
  it('thermal stress: an aluminium bar matches αΔT·L, and α in the wrong units does not', async () => {
    const live = await liveProject('expand');
    try {
      const geometry = await bar(live, FREE);
      const [alpha, rise] = [2.3e-5, 80], exact = alpha * rise * 18;
      // The wrong case enters the coefficient in µm/(m·K).
      const grows = async (name: string, expansion: number) => furthestX(live, await run(live, name, geometry, {}, [...held(FREE), { conditionId: 'temperature', smpPath: 'Solid', values: { value: 293.15 + rise } }],
        'thermal_elastic_3d', { DENSITY: 2700, YOUNG_MODULUS: 7e10, POISSON_RATIO: 0.33, THERMAL_EXPANSION_COEFFICIENT: expansion, REFERENCE_TEMPERATURE: 293.15 }));
      expect(off(await grows('changed', alpha), exact)).toBeLessThan(1e-4);
      expect(off(await grows('wrong', alpha * 1e6), exact)).toBeGreaterThan(0.5);
    } finally {
      await live.close();
    }
  }, 900_000);

  it('static: an aluminium bar in tension matches σL/E, and a pull in the wrong units does not', async () => {
    const live = await liveProject('tension');
    try {
      const geometry = await bar(live, FREE, [['Pull', 'face-5']]);
      const [stress, young] = [5e7, 7e10];
      // Kratos puts the traction on the current face, which has contracted sideways by νσ/E each way.
      const exact = stress * 18 / young * (1 - 2 * 0.33 * stress / young);
      // The wrong case enters the pull in MPa.
      const stretches = async (name: string, pull: number) => furthestX(live, await run(live, name, geometry, {}, [...held(FREE), { conditionId: 'surfaceLoad', smpPath: 'Pull', values: { modulus: pull, direction: [1, 0, 0] } }],
        'linear_elastic_3d', { DENSITY: 2700, YOUNG_MODULUS: young, POISSON_RATIO: 0.33 }));
      const value = await stretches('changed', stress);
      expect(off(value, exact)).toBeLessThan(1e-5);
      expect(off(await stretches('wrong', stress / 1e6), exact)).toBeGreaterThan(0.5);
    } finally {
      await live.close();
    }
  }, 900_000);

  it('eigenvalue: the first axial frequency matches √(E/ρ)/(4L), and a density in the wrong units does not', async () => {
    const live = await liveProject('modes');
    try {
      const geometry = await bar(live, FREE);
      const [young, density] = [7e10, 2700], exact = Math.sqrt(young / density) / (4 * 18);
      const rings = async (name: string, rho: number) => {
        const { studyId, runId } = await run(live, name, geometry, { solverType: 'eigen_value', eigenCount: 3 }, held(FREE), 'linear_elastic_3d', { DENSITY: rho, YOUNG_MODULUS: young, POISSON_RATIO: 0 });
        const artifacts = (await live.studyOf(studyId)).runs.find(r => r.id === runId)!.artifacts;
        const log = await fs.readFile(path.resolve(live.root, artifacts.find(a => a.role === 'log')!.reference.path), 'utf8');
        const found = [...log.matchAll(/Eigenvalues = \[(.*?)\]/g)].at(-1)![1]!;
        return Math.sqrt(Math.min(...found.split(/[\s,]+/).filter(Boolean).map(Number))) / (2 * Math.PI);
      };
      const changed = await rings('changed', density), wrong = await rings('wrong', density / 1000);
      expect(off(changed, exact)).toBeLessThan(0.002);
      expect(off(wrong, exact)).toBeGreaterThan(0.5);
    } finally {
      await live.close();
    }
  }, 900_000);
});
