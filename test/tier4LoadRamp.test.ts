// Opt-in: a thin cantilever bent far by a tip load fails in one step and
// converges when the retry raises the load in steps.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { benchmarkFolder } from './helpers/benchmarks';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import type { Json, Study } from '../app/main/services/workflows/contracts';

function beamMesh(n: number): string {
  const nodes = Array.from({ length: n + 1 }, (_, i) => `${i + 1} ${i / n} 0 0`).join('\n');
  const elements = Array.from({ length: n }, (_, i) => `${i + 1} 0 ${i + 1} ${i + 2}`).join('\n');
  const part = (name: string, ids: number[], els: number[]) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${ids.join('\n')}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${els.join('\n')}${els.length ? '\n' : ''}End SubModelPartElements\nEnd SubModelPart\n`;
  return `Begin Nodes\n${nodes}\nEnd Nodes\nBegin Elements Element3D2N\n${elements}\nEnd Elements\n` +
    part('Beam', Array.from({ length: n + 1 }, (_, i) => i + 1), Array.from({ length: n }, (_, i) => i + 1)) + part('Root', [1], []) + part('Tip', [n + 1], []);
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 load steps', () => {
  it('fails in one step, and the proposed retry matches the textbook large-bend values', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('ramp');
    try {
      const mesh = path.join(root, 'beam.mdpa');
      await fs.writeFile(mesh, beamMesh(20));
      // PL^2/EI = 10 on a unit cantilever.
      const state = defaultCaseState(structural.decl);
      Object.assign(state.values.problem, { solverType: 'static', analysisType: 'non_linear', elementBase: 'CrBeamElement', maxIteration: 15, startTime: 0, endTime: 1, timeStep: 1.1 });
      state.output = { ...state.output, nodalVariables: ['DISPLACEMENT'] } as never;
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Beam', values: {} },
        { conditionId: 'displacement', smpPath: 'Root', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'rotation', smpPath: 'Root', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'pointLoad', smpPath: 'Tip', values: { modulus: 1750, direction: [0, -1, 0] } },
      ] as never;
      state.materials = [{ smpPath: 'Beam', lawId: 'beam_2d', values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0, CROSS_AREA: 1e-4, I33: 8.333333e-10 } }];
      const study = await invoke('study_create', { name: 'Beam', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state as unknown as Json });
      const first = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const diagnosis = await invoke('run_diagnose', { studyId: study.id, runId: first }) as { cause: string; retry: { changes: Array<{ path: string }> } };
      expect(diagnosis.cause).toBe('diverged');
      const retry = await invoke('queue_derived_retry_preview', { studyId: study.id, runId: first }) as Planned & { studyId: string; summary: string[] };
      console.info(retry.summary.join('\n'));
      const second = await solve(retry);
      expect((await invoke('run_diagnose', { studyId: retry.studyId, runId: second }) as { cause: string }).cause).toBe('succeeded');
      const model = parseVtk(await fs.readFile(path.resolve(root, await lastResult(retry.studyId, second)), 'utf8'));
      const u = model.fields.find(f => f.variable === 'DISPLACEMENT')!.values;
      console.info('tip', u[60], u[61]);
      // Published elastica values: 0.555 back and 0.8106 sideways.
      expect(-u[60]!).toBeCloseTo(0.555, 2);
      expect(-u[61]!).toBeCloseTo(0.8106, 2);
    } finally {
      await close();
    }
  }, 600_000);

  it('solves the published large-bend benchmark', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('large-bend');
    try {
      const published = benchmarkFolder('large-bend');
      const mesh = path.join(root, 'cantilever.mdpa');
      await fs.copyFile(path.join(published, 'cantilever.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'cantilever.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Large bend', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const u = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8')).fields.find(f => f.variable === 'DISPLACEMENT')!.values;
      expect(-u[60]!).toBeCloseTo(0.1606, 3);
      expect(-u[61]!).toBeCloseTo(0.4935, 3);
    } finally {
      await close();
    }
  }, 600_000);

  it('solves the published clamped-plate benchmark', async () => {
    const { root, invoke, solve, lastResult, close } = await liveProject('plate');
    try {
      const published = benchmarkFolder('clamped-plate');
      const mesh = path.join(root, 'plate.mdpa');
      await fs.copyFile(path.join(published, 'plate.mdpa'), mesh);
      const state = JSON.parse(await fs.readFile(path.join(published, 'plate.kratoscase.json'), 'utf8')) as Json;
      const study = await invoke('study_create', { name: 'Clamped plate', source: mesh }) as Study;
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: mesh });
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state });
      const run = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const u = parseVtk(await fs.readFile(path.resolve(root, await lastResult(study.id, run)), 'utf8')).fields.find(f => f.variable === 'DISPLACEMENT')!.values;
      let lowest = 0;
      for (let i = 2; i < u.length; i += 3) lowest = Math.min(lowest, u[i]!);
      // 0.001265 q a^4 / D, D = E t^3 / (12 (1 - nu^2)).
      const expected = 0.001265 * 1000 / (210e9 * 0.01 ** 3 / (12 * (1 - 0.3 ** 2)));
      console.info('centre', -lowest, 'expected', expected, (-lowest / expected - 1) * 100, '%');
      expect(Math.abs(-lowest / expected - 1)).toBeLessThan(0.01);
    } finally {
      await close();
    }
  }, 600_000);
});
