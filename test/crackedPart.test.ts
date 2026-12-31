import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkCrack, crackedCopies, crackFindings, crackInputs, crackRows, crackVerdict, readCrack, type CrackResult } from '../app/main/services/workflows/crackedPart';
import { fileRevision, fingerprint, ProjectStore, reference } from '../app/main/services/workflows/project';
import type { Json, Run } from '../app/main/services/workflows/contracts';
import { applyOp } from '../mesh-host/src/parser/operations';
import { parseMdpa } from '../mesh-host/src/parser/mdpaParser';
import { writeMdpa } from '../mesh-host/src/parser/writers/mdpaWriter';
import { blockCase, blockMdpa } from './helpers/crackedBlock';

type State = Record<string, any>;
const block = (change?: (s: State) => void): Json => { const s = structuredClone(blockCase(1e6)) as State; change?.(s); return s as Json; };
const ok: CrackResult = { status: 'ok', part: 'Crack', highest: 30e6, at: [0.1, 0, 0], opening: 29e6, sliding: 1e6, tearing: 0, warnings: [] };

describe('what the case says about a crack', () => {
  it('takes the stiffness, and the pressure when both faces carry it', () => {
    expect(crackInputs(block(), 'Crack')).toEqual({ young: 210e9, poisson: 0.3, notes: [] });
    const load = (smpPath: string, value: number) => ({ conditionId: 'surfacePressure', smpPath, values: { value } });
    expect(crackInputs(block(s => s.assignments.push(load('Crack', 5))), 'Crack').pressure).toBe(5);
    expect(crackInputs(block(s => s.assignments.push(load('Crack.Upper', 5), load('Crack.Lower', 5))), 'Crack').pressure).toBe(5);
    // A part that only starts with the same letters is not the crack.
    expect(crackInputs(block(s => s.assignments.push(load('CrackedWall', 5))), 'Crack').pressure).toBeUndefined();
    expect(() => crackInputs(block(s => s.assignments.push(load('Crack.Upper', 5))), 'Crack')).toThrow(/Only one face/);
    expect(() => crackInputs(block(s => s.assignments.push(load('Crack.Upper', 5), load('Crack.Lower', 6))), 'Crack')).toThrow(/one even pressure/);
  });
  it('refuses what the method does not cover and doubts a plastic law', () => {
    expect(() => crackInputs(block(s => { s.values.problem.solverType = 'dynamic'; }), 'Crack')).toThrow(/static/);
    expect(() => crackInputs(block(s => { s.materials.push({ ...s.materials[0], smpPath: 'Other', values: { YOUNG_MODULUS: 70e9, POISSON_RATIO: 0.3 } }); }), 'Crack')).toThrow(/several stiffnesses/);
    expect(() => crackInputs(block(s => { s.materials[0].lawId = 'thermal_elastic_3d'; }), 'Crack')).toThrow(/Thermal/);
    expect(crackInputs(block(s => { s.materials[0].lawId = 'small_strain_j2_plasticity_3d'; }), 'Crack').notes[0]).toMatch(/only while nothing yields/);
    expect(() => checkCrack({ part: 'Crack', toughness: 0 })).toThrow(/above zero/);
  });
});

describe('the verdict', () => {
  it('needs a toughness', () => {
    expect(crackVerdict(ok)).toMatchObject({ status: 'not-assessed', value: 30e6 });
    expect(crackVerdict({ ...ok, toughness: 60e6 })).toMatchObject({ status: 'pass', limit: 60e6, detail: expect.stringMatching(/below the toughness of 60 MPa·√m \(2 times\)/) });
    expect(crackVerdict({ ...ok, toughness: 30e6 })).toMatchObject({ status: 'fail', detail: expect.stringMatching(/would grow/) });
    expect(crackVerdict({ status: 'unavailable', part: 'Crack', reason: 'Why.', toughness: 1 })).toMatchObject({ status: 'not-assessed', detail: expect.stringMatching(/Why\./) });
    expect(crackRows(ok)[0]![1]).toBe('30 MPa·√m at (0.1, 0, 0)');
    expect(crackFindings({ ...ok, warnings: ['plastic'] })).toMatchObject([{ severity: 'warning', message: 'Crack: plastic' }]);
  });
});

describe('a cracked copy of a study', () => {
  const project = async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-crack-'));
    const file = path.join(root, 'block.mdpa');
    await fs.writeFile(file, blockMdpa(4));
    const store = new ProjectStore(root), ref = reference(root, file, await fileRevision(file));
    await store.update(p => { p.studies.push({ id: 's', name: 'Block', source: ref, mesh: ref, meshSourceRevision: ref.revision, meshOptionsRevision: fingerprint({}), caseMeshRevision: ref.revision, meshing: {}, caseSettings: block(), runs: [] } as never); });
    const calls: string[] = [];
    const host = {
      store: () => store,
      change: <T,>(fn: (p: any) => T) => store.update(async p => fn(p)),
      // Mesh's own operations, in place of its server.
      call: async (name: string, args: Record<string, any>) => {
        calls.push(name);
        if (name !== 'mesh__mesh_transform') return { highest: { kEnergy: 30e6, x: 0, y: 0, z: 0 }, warnings: [] };
        let model = parseMdpa(await fs.readFile(args.path, 'utf8'));
        const outcomes = [];
        for (const op of args.ops) { const r = applyOp(model, op); model = r.model; outcomes.push({ message: r.message, noop: r.noop === true }); }
        await fs.writeFile(args.outputPath, writeMdpa(model));
        return { outcomes };
      },
    };
    return { root, store, host, calls };
  };
  const crack = { studyId: 's', shape: 'ellipse', center: [0.5, 0.5, 0.52], normal: [0, 0, 1], a: 0.2 };

  it('is one study for each size, with the crack in its mesh and only the linear solver changed', async () => {
    const { root, store, host } = await project();
    try {
      const made = await crackedCopies(host, { ...crack, sizes: [0.1, 0.07], toughness: 50e6 }) as { studies: { studyId: string }[]; summary: string };
      const studies = (await store.read())!.studies;
      expect(studies).toHaveLength(3);
      const expected = structuredClone(studies[0]!.caseSettings) as State;
      expected.values.problem.linearSolver = 'amgcl';
      for (const { studyId } of made.studies) {
        const study = studies.find(s => s.id === studyId)!;
        expect(study.crack).toEqual({ part: 'Crack', toughness: 50e6 });
        expect(study.caseSettings).toEqual(expected);
        expect(await fs.readFile(path.join(root, study.mesh!.path), 'utf8')).toMatch(/SubModelPart Crack/);
      }
      expect(studies[0]!.crack).toBeUndefined();
      expect(made.summary).toMatch(/Inserted a crack[^]*Inserted a crack[^]*AMGCL/);
      await expect(crackedCopies(host, { ...crack, studyId: made.studies[0]!.studyId })).rejects.toThrow(/already holds a crack/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('leaves nothing behind when the crack is refused', async () => {
    const { root, store, host, calls } = await project();
    try {
      await expect(crackedCopies(host, { ...crack, center: [5, 5, 5] })).rejects.toThrow(/does not reach/);
      expect((await store.read())!.studies).toHaveLength(1);
      expect(await fs.readdir(path.join(root, '.kkss', 'sources'))).toEqual([]);
      calls.length = 0;
      await store.update(p => { (p.studies[0]!.caseSettings as State).values.problem.solverType = 'dynamic'; });
      await expect(crackedCopies(host, crack)).rejects.toThrow(/static/);
      expect(calls).toEqual([]);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('is read once for a result, and says why when it cannot be read', async () => {
    const { root, store, host, calls } = await project();
    try {
      const mesh = (await store.read())!.studies[0]!.mesh!;
      const vtk = path.join(root, 'r.vtk'); await fs.writeFile(vtk, 'x');
      const run = { id: 'r', studyId: 's', state: 'succeeded', settings: block(), directory: '.kkss/runs/r', artifacts: [
        { role: 'mesh', ownerId: 'r', reference: mesh }, { role: 'result', ownerId: 'r', reference: reference(root, vtk, await fileRevision(vtk)) }] } as unknown as Run;
      const read = (r: Run, toughness?: number) => readCrack(root, { crack: { part: 'Crack', ...(toughness ? { toughness } : {}) } }, r, host.call);
      expect(await read(run)).toMatchObject({ status: 'ok', highest: 30e6 });
      expect(await read(run, 9)).toMatchObject({ toughness: 9 });
      expect(calls).toHaveLength(1);
      expect(await readCrack(root, {}, run, host.call)).toBeUndefined();
      await fs.writeFile(vtk, 'changed');
      expect(await read(run)).toMatchObject({ status: 'unavailable', reason: expect.stringMatching(/changed after/) });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});
