// Opt-in live benchmark with a published answer: NAFEMS T2, one-dimensional
// conduction with radiation to ambient at one end (927 K at that end).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { convectionDiffusion } from '../mesh-host/src/problemtype/builtins/convectionDiffusion';
import type { Json, Study } from '../app/main/services/workflows/contracts';

/** Temperature on the line y = z = const edges at (x, y), interpolated between the two nearest nodes along `axis`. */
async function probe(file: string, at: [number, number], axis: 0 | 1): Promise<number> {
  const lines = (await fs.readFile(file, 'utf8')).split('\n');
  const block = (from: number, count: number) => { const out: number[] = []; for (let i = from; out.length < count; i++) out.push(...lines[i]!.trim().split(/\s+/).map(Number)); return out; };
  const pointsAt = lines.findIndex(l => l.startsWith('POINTS'));
  const count = Number(lines[pointsAt]!.split(/\s+/)[1]);
  const points = block(pointsAt + 1, 3 * count);
  const values = block(lines.findIndex(l => l.startsWith('TEMPERATURE ')) + 1, count);
  const other = 1 - axis;
  const line = values.map((t, i) => ({ s: points[3 * i + axis]!, off: Math.abs(points[3 * i + other]! - at[other]!), t })).filter(n => n.off < 1e-6);
  const below = line.filter(n => n.s <= at[axis] + 1e-9).sort((a, b) => b.s - a.s)[0]!, above = line.filter(n => n.s >= at[axis] - 1e-9).sort((a, b) => a.s - b.s)[0]!;
  return above.s === below.s ? below.t : below.t + (above.t - below.t) * (at[axis] - below.s) / (above.s - below.s);
}

/** Copies a published benchmark model (KKSS-Examples benchmarks) into the project. */
async function published(root: string, name: string): Promise<string> {
  for (const suffix of ['', '.edits.json', '.parts.json']) await fs.copyFile(path.join(benchmarkFolder('nafems-heat'), `${name}.stp${suffix}`), path.join(root, `${name}.stp${suffix}`));
  return path.join(root, `${name}.stp`);
}

/** A box of the given size with one heat case, meshed and solved at `size`. */
async function heat(live: Awaited<ReturnType<typeof liveProject>>, name: string, model: { size: [number, number, number]; parts: Record<string, string> } | 'published', mesh: number, problem: Record<string, unknown>, assignments: unknown[], material: Record<string, number>): Promise<string> {
  const { root, invoke, solve, lastResult, cadCall } = live;
  const geometry = model === 'published' ? await published(root, name) : path.join(root, `${name}.stp`);
  if (model !== 'published') {
    await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
    // The source block is 3 × 4 × 5.
    const [x, y, z] = model.size;
    await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [x / 3, y / 4, z / 5] }] });
    await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
    for (const [part, face] of Object.entries(model.parts)) await cadCall('set_part', { path: geometry, name: part, surfaces: [face] });
  }
  const state = defaultCaseState(convectionDiffusion.decl);
  Object.assign(state.values.problem, problem);
  state.output = { ...state.output, nodalVariables: ['TEMPERATURE'] } as never;
  state.assignments = [{ conditionId: 'parts', smpPath: 'Solid', values: {} }, ...assignments] as never;
  state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: material }];
  const study = await invoke('study_create', { name, source: geometry }) as Study;
  await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: mesh, sizeMax: mesh }, caseSettings: state as unknown as Json });
  const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
  return path.resolve(root, await lastResult(study.id, runId));
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 published heat benchmarks', () => {
  it('NAFEMS T4: convection on two edges gives 18.3 °C at (0.6, 0.2)', async () => {
    const live = await liveProject('t4');
    try {
      const convection = { ambientTemperature: 0, addRadiation: false, addConvection: true, convectionCoefficient: 750 };
      // 0.6 wide, 1.0 high; hot bottom, insulated left, convection right and top.
      const file = await heat(live, 'nafems-t4', 'published', 0.012,
        { solverType: 'stationary' },
        [{ conditionId: 'temperature', smpPath: 'Bottom', values: { value: 100 } }, { conditionId: 'thermalFace', smpPath: 'Right', values: convection }, { conditionId: 'thermalFace', smpPath: 'Top', values: convection }],
        { DENSITY: 7850, CONDUCTIVITY: 52, SPECIFIC_HEAT: 460 });
      const value = await probe(file, [0.3, -0.3], 1);
      console.info('T4', value);
      expect(Math.abs(value - 18.3)).toBeLessThan(0.1);
    } finally {
      await live.close();
    }
  }, 900_000);

  it('NAFEMS T3: a sinusoidal end temperature gives 36.60 °C at x = 0.08, t = 32 s', async () => {
    const live = await liveProject('t3');
    try {
      const file = await heat(live, 'nafems-t3', 'published', 0.0025,
        { solverType: 'transient', startTime: 0, timeStep: 0.25, endTime: 32 },
        [{ conditionId: 'initialTemperature', smpPath: 'Solid', values: { value: 0 } }, { conditionId: 'temperature', smpPath: 'Left', values: { value: 0 } }, { conditionId: 'temperature', smpPath: 'Right', values: { value: '100*sin(pi*t/40)' } }],
        { DENSITY: 7200, CONDUCTIVITY: 35, SPECIFIC_HEAT: 440.5 });
      // x = 0.08 from the left end; the line y = z = a corner edge of the square section.
      const value = await probe(file, [0.03, -0.005], 0);
      console.info('T3', value);
      expect(Math.abs(value - 36.6)).toBeLessThan(0.12);
    } finally {
      await live.close();
    }
  }, 900_000);
});

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 changed and wrong cases', () => {
  // The verified heated slab, with another conductivity, against its formula
  // T = 300 + q(L² − x²)/(2k); then the source entered per mm³ instead of per m³.
  it('a changed slab matches its formula and a wrong-units source does not', async () => {
    const live = await liveProject('slab');
    try {
      const [q, k, length] = [800_000, 2.5, 0.018];
      const slab = async (name: string, source: number) => {
        const file = await heat(live, name, { size: [length, 0.004, 0.005], parts: { Held: 'face-5' } }, 0.0012, { solverType: 'stationary' },
          [{ conditionId: 'heatFlux', smpPath: 'Solid', values: { value: source } }, { conditionId: 'temperature', smpPath: 'Held', values: { value: 300 } }],
          { DENSITY: 7850, CONDUCTIVITY: k, SPECIFIC_HEAT: 460 });
        // The insulated end, along one corner edge.
        return await probe(file, [-length / 2, -0.002], 0) - 300;
      };
      const exact = q * length * length / (2 * k);
      const changed = await slab('changed', q), wrong = await slab('wrong', q * 1e-9);
      console.info('slab', changed, wrong, exact);
      expect(Math.abs(changed - exact) / exact).toBeLessThan(0.01);
      expect(Math.abs(wrong - exact) / exact).toBeGreaterThan(0.5);
    } finally {
      await live.close();
    }
  }, 900_000);
});

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 benchmark NAFEMS T2', () => {
  it('reaches 927 K at the radiating end on three meshes', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('t2');
    try {
      // A 0.1 m bar; the sides are insulated, so the cross-section does not matter.
      const geometry = await published(root, 'nafems-t2');
      const state = defaultCaseState(convectionDiffusion.decl);
      Object.assign(state.values.problem, { solverType: 'stationary', analysisType: 'non_linear', computeReactions: true, maxIteration: 30 });
      state.output = { ...state.output, nodalVariables: ['TEMPERATURE', 'REACTION_FLUX'] } as never;
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'temperature', smpPath: 'Hot', values: { value: 1000 } },
        { conditionId: 'thermalFace', smpPath: 'Radiating', values: { ambientTemperature: 300, addRadiation: true, emissivity: 0.98, addConvection: false } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'thermal', values: { DENSITY: 7850, CONDUCTIVITY: 55.6, SPECIFIC_HEAT: 460 } }];
      const study = await invoke('study_create', { name: 'NAFEMS T2', source: geometry }) as Study;
      for (const size of [0.03, 0.02, 0.012]) {
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size }, caseSettings: state as unknown as Json });
        const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
        const file = path.resolve(root, await lastResult(study.id, runId));
        const end = await invoke('run_quantity_evaluate', { studyId: study.id, runId, resultPath: file, field: 'TEMPERATURE', kind: 'Nodal', component: 'scalar', region: 'global', reduction: 'min', unit: 'K' }) as { quantity: { value: number } };
        console.info(`size ${size}: radiating end ${end.quantity.value} K`);
        expect(Math.abs(end.quantity.value - 927)).toBeLessThan(1);
      }
    } finally {
      await close();
    }
  }, 900_000);
});
