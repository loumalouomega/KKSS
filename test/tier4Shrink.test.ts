// Opt-in: shrink a real failing case with the real generator and solver.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject } from './helpers/liveProject';
import { readPoints } from '../app/main/services/workflows/calibrateRun';
import type { CalibrationOutcome } from '../app/main/services/workflows/calibrate';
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

  it('cuts the mesh down to one Part when the failure does not need the other', async () => {
    const { root, invoke, cantilever, studyOf, close } = await liveProject('shrink-parts');
    try {
      const { study, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 1.5);
      // The meshed beam with its elements shared out between two Parts, by which half they sit in.
      const text = await fs.readFile(path.resolve(root, (await studyOf(study.id)).mesh!.path), 'utf8');
      const x = new Map((/Begin Nodes\n([\s\S]*?)End Nodes/.exec(text)![1]!).trim().split('\n').map(line => { const v = line.trim().split(/\s+/).map(Number); return [v[0]!, v[1]!]; }));
      const halves: Record<'First' | 'Second', number[]> = { First: [], Second: [] };
      for (const line of /Begin Elements \S+\n([\s\S]*?)End Elements/.exec(text)![1]!.trim().split('\n')) {
        const [id, , ...nodes] = line.trim().split(/\s+/).map(Number);
        halves[nodes.reduce((sum, n) => sum + x.get(n)!, 0) < 0 ? 'First' : 'Second'].push(id!);
      }
      const parts = Object.entries(halves).map(([name, ids]) => `Begin SubModelPart ${name}\nBegin SubModelPartElements\n${ids.join('\n')}\nEnd SubModelPartElements\nEnd SubModelPart\n`).join('');
      await fs.writeFile(path.join(root, 'halves.mdpa'), `${text}\n${parts}`);
      await invoke('study_attach_mesh', { studyId: study.id, meshPath: path.join(root, 'halves.mdpa') });
      state.assignments = [{ conditionId: 'parts', smpPath: 'First', values: {} }, { conditionId: 'parts', smpPath: 'Second', values: {} },
        { conditionId: 'displacement', smpPath: 'Nowhere', values: { value: [0, 0, 0], constrained: true } }] as never;
      state.materials = ['First', 'Second'].map(smpPath => ({ ...state.materials[0]!, smpPath }));
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state as unknown as Json });
      const out = await invoke('study_shrink_failure', { studyId: study.id }) as { status: string; failure: string; removed: string[]; directory: string; summary: string };
      console.info(out.summary);
      expect(out.status).toBe('reduced');
      expect(out.failure).toContain('Nowhere');
      expect(out.removed.filter(r => r.startsWith('part '))).toHaveLength(1);
      const kept = out.removed.includes('part First') ? 'Second' : 'First';
      const mesh = await fs.readFile(path.join(out.directory, 'mesh.mdpa'), 'utf8');
      expect(mesh).toContain(`Begin SubModelPart ${kept}`);
      expect(mesh).not.toContain(`Begin SubModelPart ${kept === 'First' ? 'Second' : 'First'}`);
      expect(mesh.length).toBeLessThan(text.length);
    } finally {
      await close();
    }
  }, 600_000);

  it('halves a single large Part and still fails the same way', async () => {
    const { root, invoke, cantilever, studyOf, close } = await liveProject('shrink-half');
    try {
      const { study, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 0.6);
      const text = await fs.readFile(path.resolve(root, (await studyOf(study.id)).mesh!.path), 'utf8');
      // A material the solver rejects: the failure does not depend on the shape.
      state.materials = [{ ...state.materials[0]!, values: { ...(state.materials[0] as { values: Record<string, number> }).values, POISSON_RATIO: 0.5 } }] as never;
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state as unknown as Json });
      const out = await invoke('study_shrink_failure', { studyId: study.id, maxRuns: 40 }) as { status: string; failure: string; removed: string[]; directory: string; summary: string };
      console.info(out.summary);
      expect(out.status).toBe('reduced');
      expect(out.removed.filter(r => r.includes(' half of Solid')).length).toBeGreaterThan(1);
      const small = await fs.readFile(path.join(out.directory, 'mesh.mdpa'), 'utf8');
      expect(small.length).toBeLessThan(text.length / 2);
    } finally {
      await close();
    }
  }, 600_000);

  it('recovers a stiffness 30% off from deflections, checked on a held-back point', async () => {
    const { root, invoke, cantilever, lastResult, studyOf, close } = await liveProject('calibrate');
    try {
      const { study, runId, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 0.5);
      // The measurements are the deflections of the solve with the true stiffness.
      const vtk = await fs.readFile(path.resolve(root, await lastResult(study.id, runId)), 'utf8');
      const places = [3, 9, -3].map(x => ({ x, y: 0.5, z: 0.5 }));
      const points = places.map(p => ({ ...p, field: 'DISPLACEMENT', component: 'z' as const, value: 0 }));
      const truth = readPoints(vtk, points);
      const wrong = structuredClone(state);
      (wrong.materials[0] as unknown as { values: { YOUNG_MODULUS: number } }).values.YOUNG_MODULUS = 147e9;
      await invoke('study_set_settings', { studyId: study.id, caseSettings: wrong as unknown as Json });
      const out = await invoke('study_calibrate', { studyId: study.id, maxRuns: 10,
        parameters: [{ path: 'materials.0.values.YOUNG_MODULUS', min: 50e9, max: 500e9 }],
        measurements: points.map((p, i) => ({ ...p, value: truth[i], holdout: i === 2 })) }) as CalibrationOutcome & { summary: string };
      console.info(out.summary);
      expect(out.status).toBe('fitted');
      expect(out.runs).toBeLessThanOrEqual(10);
      expect(Math.abs(out.best!.values['materials.0.values.YOUNG_MODULUS']! / 210e9 - 1)).toBeLessThan(0.01);
      expect(Math.abs(out.heldBack[0]!.errorPercent!)).toBeLessThan(1);
      expect((await studyOf(study.id)).caseSettings).toEqual(wrong);
    } finally {
      await close();
    }
  }, 600_000);

  it('marks two sensors that describe a sweep of two load shapes completely', async () => {
    const { root, invoke, solve, cantilever, close } = await liveProject('sensors');
    try {
      const { study, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 0.8);
      // Each variant mixes the same two load cases (along z and along y) differently.
      const rows = [[0, 1, 0], [0, 1, -1]].map((direction, i) => {
        const settings = structuredClone(state);
        (settings.assignments[2] as unknown as { values: { direction: number[] } }).values.direction = direction;
        return { name: `mix ${i}`, settings };
      });
      const preview = await invoke('queue_variants_preview', { studyId: study.id, reuseMesh: true, rows }) as { previewId: string; variants: Array<{ runId: string }> };
      await solve(preview);
      const out = await invoke('sensor_mark', { studyId: study.id, field: 'DISPLACEMENT', component: 'x', count: 2 }) as { marked: string; summary: string; sensors: Array<{ remainingError: number }> };
      console.info(out.summary);
      expect(out.sensors).toHaveLength(2);
      expect(out.sensors[1]!.remainingError).toBeLessThan(1e-4);
      expect(out.marked).toContain(path.join(root, '.kkss', 'sensors'));
      expect(await fs.readFile(out.marked, 'utf8')).toMatch(/SENSOR/);
    } finally {
      await close();
    }
  }, 600_000);
});

describe.skipIf(!process.env.KKSS_RUN_TIER4_ACCEPTANCE)('common color scale on real runs', () => {
  it('writes two comparable copies of a solved sweep', async () => {
    const { service, invoke, solve, cantilever, close } = await liveProject('scale');
    try {
      const { study, state } = await cantilever({ conditionId: 'surfaceLoad', values: { modulus: 1000, direction: [0, 0, -1] } }, 0.8);
      const settings = structuredClone(state);
      (settings.assignments[2] as unknown as { values: { modulus: number } }).values.modulus = 2000;
      const preview = await invoke('queue_variants_preview', { studyId: study.id, reuseMesh: true, rows: [{ name: 'double', settings }] }) as { previewId: string; variants: Array<{ studyId: string; runId: string }> };
      await solve(preview);
      const studies = (await service.store().read())!.studies.filter(x => x.id === study.id || x.parentId === study.id);
      const runs = studies.map(x => ({ studyId: x.id, runId: x.runs.at(-1)!.id, unit: 'm' }));
      expect(runs).toHaveLength(2);
      const out = await invoke('run_compare_scale', { runs, field: 'DISPLACEMENT', unit: 'mm' }) as { summary: string; runs: Array<{ copy: string }> };
      console.info(out.summary);
      expect(out.summary).toContain('in mm');
    } finally {
      await close();
    }
  }, 600_000);
});
