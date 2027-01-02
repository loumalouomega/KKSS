import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkZoomable, readZoom, regionAround, regionCase, zoomFindings, zoomRows, zoomStudy, type StudyZoom, type ZoomResult } from '../app/main/services/workflows/hotSpotZoom';
import { fileRevision, fingerprint, ProjectStore, reference } from '../app/main/services/workflows/project';
import { parseMdpaGeometry } from '../app/main/services/workflows/preflight';
import type { Json, Run } from '../app/main/services/workflows/contracts';
import { applyOp } from '../mesh-host/src/parser/operations';
import { parseMdpa } from '../mesh-host/src/parser/mdpaParser';
import { writeMdpa } from '../mesh-host/src/parser/writers/mdpaWriter';
import { plateCase, plateMdpa } from './helpers/plateWithHole';

type State = Record<string, any>;
const plate = (change?: (s: State) => void): Json => { const s = structuredClone(plateCase()) as State; change?.(s); return s as Json; };
const ids = (settings: Json): string[] => (settings as State).assignments.map((a: State) => `${a.conditionId} ${a.smpPath}`);
const left = (...parts: [string, number, number][]) => new Map(parts.map(([name, before, after]) => [name, { before, after }]));
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }); });

describe('the case of a region', () => {
  it('drives the cut faces, and leaves out what lies outside', () => {
    const { settings, dropped } = regionCase(plate(), 'Cut', left(['Plate', 64, 20], ['OnX', 18, 0], ['OnY', 18, 8], ['Pulled', 4, 0]), '../../r/input/vtk_output/a.vtk');
    expect(ids(settings)).toEqual(['parts Plate', 'displacement OnY', 'displacement Bottom', 'displacement Cut']);
    expect(dropped).toEqual(['displacement on OnX', 'surfacePressure on Pulled']);
    expect((settings as State).assignments.at(-1).values).toEqual({ value: { fieldSource: { file: '../../r/input/vtk_output/a.vtk', field: 'DISPLACEMENT', match: 'spatial' } }, constrained: true });
    expect((settings as State).values.problem.linearSolver).toBe('amgcl');
    expect((regionCase(plate(s => { s.values.problem.linearSolver = 'cg'; }), 'Cut', left(), 'a') .settings as State).values.problem.linearSolver).toBe('cg');
  });
  it('refuses to cut what acts as a whole', () => {
    const total = (s: State) => { s.assignments.push({ conditionId: 'surfaceLoad', smpPath: 'Pulled', values: { modulus: 1000, direction: [1, 0, 0], loadMode: 'total' } }); };
    expect(() => regionCase(plate(total), 'Cut', left(['Pulled', 4, 2]), 'a')).toThrow(/total force.*holds all of it, or none/);
    expect(ids(regionCase(plate(total), 'Cut', left(), 'a').settings)).toContain('surfaceLoad Pulled');
    const link = (s: State) => { s.assignments.push({ conditionId: 'rigidLink', smpPath: 'OnX', values: { masterPart: 'OnY' } }); };
    expect(() => regionCase(plate(link), 'Cut', left(['OnY', 18, 3]), 'a')).toThrow(/rigidLink on "OnY"/);
    const nodal = (s: State) => { s.assignments[4].values.value = { fieldSource: { file: 'p.vtk', field: 'PRESSURE', match: 'same' } }; };
    expect(() => regionCase(plate(nodal), 'Cut', left(['Pulled', 4, 2]), 'a')).toThrow(/node by node/);
  });
  it('is offered for linear static solids only', () => {
    const problem = (values: State) => () => checkZoomable(plate(s => { Object.assign(s.values.problem, values); }));
    expect(problem({})).not.toThrow();
    expect(problem({ solverType: 'dynamic' })).toThrow(/static run/);
    expect(problem({ analysisType: 'non_linear' })).toThrow(/nonlinear/);
    expect(problem({ elementBase: 'ShellThinElementCorotational' })).toThrow(/rotations/);
    expect(() => checkZoomable({ problemtypeId: 'fluid' })).toThrow(/structural/);
  });
});

describe('the box', () => {
  it('spans a few elements around the point, or the size asked for', () => {
    const geometry = parseMdpaGeometry(plateMdpa());
    const box = regionAround(geometry, [0, 1, 0]);
    // Four elements: they are 0.20 long around the hole and 0.18 outwards, with 0.27 across.
    expect(box.hi[0]).toBeCloseTo(0.87, 2);
    expect(box.lo[1]).toBeCloseTo(1 - box.hi[0]!, 10);
    expect(regionAround(geometry, [0, 1, 0], 2)).toEqual({ lo: [-1, 0, -1], hi: [1, 2, 1] });
    expect(() => regionAround(geometry, [0, 90, 0])).toThrow(/not on the part/);
  });
});

describe('the study', () => {
  const project = async (change?: (s: State) => void) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-zoom-')); roots.push(root);
    const file = path.join(root, 'plate.mdpa'), vtk = path.join(root, '.kkss', 'runs', 'r', 'input', 'vtk_output', 'Structure_0_1.vtk');
    await fs.writeFile(file, plateMdpa());
    await fs.mkdir(path.dirname(vtk), { recursive: true });
    await fs.writeFile(vtk, '# vtk DataFile Version 4.0\nPOINT_DATA 1\nFIELD FieldData 2\nDISPLACEMENT 3 1  float\n0 0 0\nRECOVERED_STRESS 6 1  float\n0 0 0 0 0 0\n');
    const store = new ProjectStore(root), ref = reference(root, file, await fileRevision(file));
    const run = { id: 'r', studyId: 's', state: 'succeeded', settings: plate(change), meshRevision: ref.revision, directory: '.kkss/runs/r', artifacts: [
      { role: 'mesh', ownerId: 'r', reference: ref }, { role: 'result', ownerId: 'r', reference: reference(root, vtk, await fileRevision(vtk)) }] } as unknown as Run;
    await store.update(p => { p.studies.push({ id: 's', name: 'Plate', source: ref, mesh: ref, meshSourceRevision: ref.revision, meshOptionsRevision: fingerprint({}), caseMeshRevision: ref.revision, meshing: {}, caseSettings: plate(change), runs: [run] } as never); });
    const calls: [string, Record<string, any>][] = [];
    const host = {
      store: () => store,
      change: <T,>(fn: (p: any) => T) => store.update(async p => fn(p)),
      call: async (name: string, args: Record<string, any>) => {
        calls.push([name, args]);
        if (name === 'mesh__mesh_critical_points') return { hotSpots: [{ value: 33e6, position: [0, 1, 0] }] };
        if (name === 'mesh__mesh_zoom_check') return { highest: { value: 33.5e6, at: [0, 1, 0] }, before: { value: 31e6 }, onCut: { share: 0.03 }, tooSmall: false, peakAtCut: false };
        let model = parseMdpa(await fs.readFile(args.path, 'utf8'));
        const outcomes = [];
        for (const op of args.ops) { const r = applyOp(model, op); model = r.model; outcomes.push({ op: op.op, message: r.message, noop: r.noop === true, ...(r.details ? { details: r.details } : {}) }); }
        await fs.writeFile(args.outputPath, writeMdpa(model));
        return { outcomes };
      },
    };
    return { root, store, host, calls };
  };

  it('holds the refined region around the highest stress, and remembers the run it came from', async () => {
    const { root, store, host, calls } = await project();
    const made = await zoomStudy(host, { studyId: 's', size: 2, levels: 1 }) as { studyId: string; dropped: string[]; summary: string };
    expect(calls[0]).toEqual(['mesh__mesh_critical_points', { path: expect.stringContaining('Structure_0_1.vtk'), variable: 'RECOVERED_STRESS', hotSpots: { limit: 1 } }]);
    const { studies } = (await store.read())!, study = studies.find(s => s.id === made.studyId)!;
    expect(studies).toHaveLength(2);
    expect(study.zoom).toEqual({ part: 'Cut', from: { studyId: 's', runId: 'r', result: studies[0]!.runs[0]!.artifacts[1]!.reference }, lo: [-1, 0, -1], hi: [1, 2, 1], linear: 'other' });
    expect(made.dropped).toEqual(['surfacePressure on Pulled']);
    const mesh = parseMdpaGeometry(await fs.readFile(path.join(root, study.mesh!.path), 'utf8'));
    expect(mesh.regions.get('Cut')!.conditions.size).toBeGreaterThan(0);
    expect(mesh.elements.every(e => e.shape === 'hex' && e.edgeNodes === 12)).toBe(true);
    // The path is right from any run's case folder, and no draft is left.
    const source = (study.caseSettings as State).assignments.at(-1).values.value.fieldSource.file;
    await fs.access(path.join(root, '.kkss', 'runs', 'another', 'input', source).replace('another', 'r'));
    expect(await fs.readdir(path.join(root, '.kkss', 'sources'))).toEqual([path.basename(study.mesh!.path)]);
    expect(made.summary).toMatch(/left out: surfacePressure on Pulled[^]*linear elements/);
  });

  it('leaves nothing behind when the region is refused', async () => {
    const total = await project(s => { s.assignments[4] = { conditionId: 'surfaceLoad', smpPath: 'Pulled', values: { modulus: 1000, direction: [1, 0, 0], loadMode: 'total' } }; });
    await expect(zoomStudy(total.host, { studyId: 's', center: [5, 2, 0], size: 2 })).rejects.toThrow(/total force/);
    expect((await total.store.read())!.studies).toHaveLength(1);
    expect(await fs.readdir(path.join(total.root, '.kkss', 'sources'))).toEqual([]);
    await expect(zoomStudy(total.host, { studyId: 's', center: [0, 1, 0], size: 40 })).rejects.toThrow(/holds the whole mesh/);
    await total.store.update(p => { p.studies[0]!.runs[0]!.meshRevision = 'older'; });
    await expect(zoomStudy(total.host, { studyId: 's' })).rejects.toThrow(/mesh has changed/);
  });

  it('is compared with the whole part once for each result, and says why when it cannot be', async () => {
    const { root, store, host, calls } = await project();
    const source = (await store.read())!.studies[0]!, run = source.runs[0]!;
    const zoom: StudyZoom = { part: 'Cut', from: { studyId: 's', runId: 'r', result: run.artifacts[1]!.reference }, lo: [0, 0, 0], hi: [1, 1, 1] };
    expect(await readZoom(root, { zoom }, run, host.call)).toEqual({ status: 'ok', highest: 33.5e6, at: [0, 1, 0], before: 31e6, apart: 0.03, tooSmall: false, peakAtCut: false });
    await readZoom(root, { zoom }, run, host.call);
    expect(calls).toHaveLength(1);
    expect(await readZoom(root, {}, run, host.call)).toBeUndefined();
    const older = { ...zoom, from: { ...zoom.from, result: { ...zoom.from.result, revision: 'older' } } };
    expect(await readZoom(root, { zoom: older }, run, host.call)).toMatchObject({ status: 'unavailable', reason: expect.stringMatching(/whole part changed/) });
  });
});

describe('the review', () => {
  const ok: ZoomResult = { status: 'ok', highest: 33.5e6, at: [0, 1, 0], before: 31e6, apart: 0.03, tooSmall: false, peakAtCut: false };
  it('shows both stresses and names what makes the answer doubtful', () => {
    expect(zoomRows(ok).map(r => r[1])).toEqual(['33.5 MPa at (0, 1, 0)', '31 MPa (now +8.1%)', '3.0%']);
    expect(zoomFindings(ok)).toEqual([]);
    const all = zoomFindings({ ...ok, apart: 0.08, tooSmall: true, peakAtCut: true, innerCorner: 90, linear: 'tetrahedra' }).map(f => f.message);
    expect(all).toEqual([expect.stringMatching(/lies at the cut/), expect.stringMatching(/8\.0% apart.*larger region/), expect.stringMatching(/sharp inner corner \(90°\)/), expect.stringMatching(/linear elements.*5% with tetrahedra/)]);
    expect(zoomFindings({ status: 'unavailable', reason: 'Why.' })).toMatchObject([{ severity: 'unavailable', message: expect.stringMatching(/Why\./) }]);
  });
});
