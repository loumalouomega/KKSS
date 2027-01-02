/**
 * A closer look at a stress peak: a new study on the region around it, cut out of
 * the mesh, refined, and driven on its cut faces with the displacements of the
 * solved part. The mesh work and the comparison belong to Mesh (cutOut, zoomCheck);
 * this file decides what of the case may be cut and says what the answer covers.
 *
 * Structural cases are in SI, so stresses are in Pa.
 */
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AppTool } from '../chat/appTools';
import type { Artifact, Finding, Json, Project, Reference, Run, Study } from './contracts';
import { sourcePath } from './fieldSources';
import { duplicateStudy, fileRevision, reference, resolveReference, type ProjectStore } from './project';
import { parseMdpaGeometry, type MdpaGeometry } from './preflight';

type Vec3 = [number, number, number];

/** What a study on a cut-out region was made from. */
export interface StudyZoom {
  /** The SubModelPart of the cut faces. */
  part: string;
  /** The run of the whole part that drives them. */
  from: { studyId: string; runId: string; result: Reference };
  lo: Vec3;
  hi: Vec3;
  /** That run used linear elements, whose error in the deflection stays in the region. */
  linear?: 'tetrahedra' | 'other';
}

export interface ZoomResult {
  status: 'ok' | 'unavailable';
  reason?: string;
  /** Highest von Mises stress in the region, now and in the run of the whole part, Pa. */
  highest?: number;
  at?: Vec3;
  before?: number;
  /** How far the two runs are apart on the cut faces, as a share of the highest stress there. */
  apart?: number;
  tooSmall?: boolean;
  peakAtCut?: boolean;
  /** Degrees the surface turns inwards at the peak. */
  innerCorner?: number;
  linear?: StudyZoom['linear'];
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const number = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const vec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(x => number(x) !== undefined);
const rows = (settings: Json, key: string): Record<string, unknown>[] => {
  const list: unknown = record(settings) ? settings[key] : undefined;
  return Array.isArray(list) ? list.filter(record) : [];
};
const short = (v: number): string => String(Number(v.toPrecision(4)));
const mega = (v: number): string => `${short(v / 1e6)} MPa`;

export function checkZoom(zoom: unknown): StudyZoom {
  const from = record(zoom) && record(zoom.from) ? zoom.from : undefined;
  if (!record(zoom) || typeof zoom.part !== 'string' || !zoom.part || !from || typeof from.runId !== 'string' || !record(from.result) || !vec3(zoom.lo) || !vec3(zoom.hi)) {
    throw new Error('The record of the region this study looks at is damaged.');
  }
  return zoom as unknown as StudyZoom;
}

/** Conditions that act on each face, node or volume by itself, so that a part of them is still right. */
const DIVISIBLE = new Set(['parts', 'displacement', 'rollerXY', 'temperature', 'centrifugal', 'selfWeight', 'pointLoad', 'lineLoad', 'surfaceLoad', 'surfacePressure']);
const PARTNERS = ['masterPart', 'partnerPart', 'floorPart'];

/** Throws the reason why a region of this case cannot be solved on its own. */
export function checkZoomable(settings: Json): void {
  if (!record(settings) || settings.problemtypeId !== 'structural') throw new Error('A closer look is offered for structural cases.');
  const problem = record(settings.values) && record(settings.values.problem) ? settings.values.problem : {};
  if ((problem.solverType ?? 'static') !== 'static') throw new Error('A closer look starts from a static run: the region takes one state of displacement.');
  if ((problem.analysisType ?? 'linear') !== 'linear') throw new Error('The run is nonlinear. The region would need the whole path of displacements, not only the last ones.');
  const element = String(problem.elementBase ?? 'SmallDisplacementElement');
  if (!/^SmallDisplacement/.test(element)) throw new Error(`Only solids with small displacements are covered, not ${element}: beams and shells also have rotations.`);
}

/**
 * The case of the region. `left` is what remains of each SubModelPart the cut
 * touched; parts it does not name are whole.
 */
export function regionCase(settings: Json, cut: string, left: ReadonlyMap<string, { before: number; after: number }>, resultFile: string): { settings: Json; dropped: string[] } {
  const copy = structuredClone(settings) as Record<string, unknown>;
  const whole = (part: string): boolean => !left.has(part), gone = (part: string): boolean => left.get(part)?.after === 0;
  const dropped: string[] = [], kept: unknown[] = [];
  for (const a of rows(copy as Json, 'assignments')) {
    const part = String(a.smpPath), id = String(a.conditionId), values = record(a.values) ? a.values : {};
    if (gone(part)) { if (id !== 'parts') dropped.push(`${id} on ${part}`); continue; }
    const source = Object.values(values).find(v => record(v) && record(v.fieldSource));
    if (record(source) && record(source.fieldSource) && source.fieldSource.match !== 'spatial') throw new Error(`${id} on ${part} takes its value from a field node by node, and the region has new nodes. Read that field by place ("spatial") and solve again.`);
    const partner = PARTNERS.map(k => values[k]).find((p): p is string => typeof p === 'string' && p !== '' && !whole(p));
    const divisible = DIVISIBLE.has(id) && !(values.loadMode === 'total');
    if (partner !== undefined || (!whole(part) && !divisible)) {
      const why = values.loadMode === 'total' ? 'it gives a total force, and only a share of it would act in the region' : 'it only works as a whole';
      throw new Error(`The region cuts through ${id} on "${partner ?? part}", and ${why}. Take a region that holds all of it, or none of it.`);
    }
    kept.push(a);
  }
  if (!kept.some(a => (a as Record<string, unknown>).conditionId === 'parts')) throw new Error('Nothing of the solid is left in the region.');
  kept.push({ conditionId: 'displacement', smpPath: cut, values: { value: { fieldSource: { file: resultFile, field: 'DISPLACEMENT', match: 'spatial' } }, constrained: true } });
  copy.assignments = kept;
  copy.materials = rows(copy as Json, 'materials').filter(m => !gone(String(m.smpPath)));
  const values = record(copy.values) ? copy.values : {}, problem = record(values.problem) ? values.problem : {};
  copy.values = { ...values, problem: { ...problem, ...((problem.linearSolver ?? 'automatic') === 'automatic' ? { linearSolver: 'amgcl' } : {}) } };
  // The comparison reads the stress at the nodes.
  if (record(copy.output) && copy.output.surfaceStress === false) copy.output = { ...copy.output, surfaceStress: true };
  return { settings: copy as Json, dropped };
}

/** A box around the point: a few elements each way, and not less than a small share of the part. */
export function regionAround(geometry: MdpaGeometry, center: Vec3, size?: number): { lo: Vec3; hi: Vec3 } {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  let nearest = -1, gap = Infinity;
  for (const [id, p] of geometry.nodes) {
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!); }
    const d = Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]);
    if (d < gap) { gap = d; nearest = id; }
  }
  const longest = Math.max(...hi.map((v, k) => v - lo[k]!));
  if (!(longest > 0)) throw new Error('The mesh holds no nodes.');
  if (gap > 0.1 * longest) throw new Error(`The point (${center.map(short).join(', ')}) is not on the part. Coordinates are in the unit of the mesh.`);
  // The element size there: how far the nearest corners of its elements are.
  const at = geometry.nodes.get(nearest)!, edges: number[] = [];
  for (const e of geometry.elements) if (e.nodes.includes(nearest)) {
    const reach = e.nodes.slice(0, e.corners ?? e.nodes.length).map(n => geometry.nodes.get(n)!).map(p => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2])).filter(d => d > 0);
    edges.push(...reach.sort((x, y) => x - y).slice(0, e.shape === 'face' ? 2 : 3));
  }
  const edge = edges.length ? edges.reduce((sum, d) => sum + d, 0) / edges.length : 0;
  const half = size === undefined ? Math.max(4 * edge, longest / 16) : size / 2;
  return { lo: center.map(v => v - half) as Vec3, hi: center.map(v => v + half) as Vec3 };
}

type Call = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
interface Host { store(): ProjectStore; call: Call; change<T>(fn: (project: Project) => T): Promise<T> }
const ELEMENT_LIMIT = 250_000;

const ownResult = (run: Run): Artifact | undefined => run.artifacts.filter(a => a.role === 'result' && a.ownerId === run.id && /\.vt[ku]$/.test(a.reference.path))
  .sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true })).at(-1);

/** The names of the fields a legacy VTK result holds. */
async function resultFields(file: string): Promise<(name: string) => boolean> {
  const names = new Set<string>();
  let rest = '';
  for await (const chunk of createReadStream(file, { encoding: 'latin1', highWaterMark: 1 << 20 })) {
    const lines = (rest + String(chunk)).split('\n');
    rest = lines.pop()!;
    for (const line of lines) { const name = /^([A-Z][A-Z0-9_]*) +\d+ +\d+ +\w+/.exec(line)?.[1]; if (name) names.add(name); }
  }
  return name => names.has(name);
}

/** Creates the study; nothing is solved here. */
export async function zoomStudy(host: Host, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const store = host.store(), project = await store.read();
  const source = project?.studies.find(s => s.id === args.studyId);
  if (!source) throw new Error('No such study.');
  const run = args.runId === undefined ? [...source.runs].reverse().find(r => r.state === 'succeeded') : source.runs.find(r => r.id === args.runId);
  if (run?.state !== 'succeeded') throw new Error('Solve this study first: the region needs the displacements of the whole part.');
  if (source.crack) throw new Error('This study holds a crack. The stress at its front has no limit: read the stress intensity in the run review instead.');
  if (!source.mesh || run.meshRevision !== source.mesh.revision) throw new Error('The study mesh has changed since that run; solve the study again.');
  checkZoomable(run.settings);
  const artifact = ownResult(run);
  if (!artifact) throw new Error('That run has no VTK result to start from.');
  const resultFile = resolveReference(store.root, artifact.reference), meshFile = resolveReference(store.root, source.mesh);
  if (!meshFile.toLowerCase().endsWith('.mdpa')) throw new Error('Only MDPA meshes can be cut here.');
  if (await fileRevision(resultFile) !== artifact.reference.revision || await fileRevision(meshFile) !== source.mesh.revision) throw new Error('The result or the mesh has changed since the run.');
  const has = await resultFields(resultFile);
  const variable = ['RECOVERED_STRESS', 'VON_MISES_STRESS'].find(has);
  if (!has('DISPLACEMENT') || !variable) throw new Error('The result needs the displacements and a stress at the nodes. Add them to the output of this study and solve again.');
  if (args.center !== undefined && !vec3(args.center)) throw new Error('Give the point as three numbers.');
  if (args.size !== undefined && !(number(args.size)! > 0)) throw new Error('Give the region a size above zero.');
  if (args.levels !== undefined && ![1, 2, 3, 4].includes(args.levels as number)) throw new Error('Refine the region 1 to 4 times.');
  let center = args.center as Vec3 | undefined;
  if (!center) {
    const found = await host.call('mesh__mesh_critical_points', { path: resultFile, variable, hotSpots: { limit: 1 } });
    const top: unknown = Array.isArray(found.hotSpots) ? found.hotSpots[0] : undefined;
    if (!record(top) || !vec3(top.position)) throw new Error('No stress peak was found in the result. Give the point.');
    center = top.position;
  }
  const geometry = parseMdpaGeometry(await fs.readFile(meshFile, 'utf8'));
  const box = regionAround(geometry, center, number(args.size));
  let cut = 'Cut';
  for (let n = 2; geometry.regions.has(cut); n++) cut = `Cut${n}`;
  const copy = duplicateStudy(source, `${source.name}, closer look`, true, run.settings);
  const folder = path.join(store.root, '.kkss', 'sources'), target = path.join(folder, `${copy.id}-region.mdpa`), draft = path.join(folder, `${copy.id}-draft.mdpa`);
  await fs.mkdir(folder, { recursive: true });
  const transform = async (from: string, to: string, ops: Record<string, unknown>[]): Promise<Record<string, unknown>[]> => {
    const report = await host.call('mesh__mesh_transform', { path: from, outputPath: to, ops });
    const steps = Array.isArray(report.outcomes) ? report.outcomes.filter(record) : [];
    const refused = steps.find(s => s.noop === true && s.op !== 'linearize');
    if (refused || steps.length !== ops.length) throw new Error(String(refused?.message ?? 'Mesh did not say what it did to the region.'));
    return steps;
  };
  try {
    const [, cutStep] = await transform(meshFile, draft, [{ op: 'linearize' }, { op: 'cutOut', kind: 'bbox', ...box, name: cut }]);
    const details = record(cutStep?.details) ? cutStep.details : {};
    if (!Array.isArray(details.parts)) throw new Error('Mesh did not say which parts the region cuts.');
    const left = new Map(details.parts.filter(record).map(p => [String(p.path), { before: Number(p.before), after: Number(p.after) }]));
    const made = regionCase(run.settings, cut, left, sourcePath(store.root, resultFile));
    const region = parseMdpaGeometry(await fs.readFile(draft, 'utf8'));
    const flat = region.elements.every(e => e.shape === 'face'), times = flat ? 4 : 8;
    let levels = (args.levels as number | undefined) ?? 2;
    while (args.levels === undefined && levels > 1 && region.elements.length * times ** levels > ELEMENT_LIMIT) levels--;
    const count = region.elements.length * times ** levels;
    if (count > 4 * ELEMENT_LIMIT) throw new Error(`The region would have about ${count.toLocaleString('en-US')} elements. Make it smaller or refine it fewer times.`);
    // Kratos's quadratic prism and pyramid cannot follow a bending surface.
    const quadratic = !region.elements.some(e => e.shape === 'wedge' || e.shape === 'pyramid');
    const steps = await transform(draft, target, [{ op: 'refine', levels, round: true }, ...(quadratic ? [{ op: 'linearToQuadratic', round: true }] : [])]);
    copy.caseSettings = made.settings;
    copy.mesh = reference(store.root, target, await fileRevision(target));
    copy.caseMeshRevision = copy.mesh.revision;
    const first = geometry.elements.find(e => e.nodes.length > 0);
    const linear = geometry.elements.some(e => e.edgeNodes !== undefined) ? undefined : first?.tet || (flat && first?.corners === 3) ? 'tetrahedra' as const : 'other' as const;
    copy.zoom = { part: cut, from: { studyId: source.id, runId: run.id, result: structuredClone(artifact.reference) }, ...box, ...(linear ? { linear } : {}) };
    delete copy.handoff; delete copy.intent;
    await host.change(p => { p.studies.push(copy); });
    return {
      hotSpotZoom: true, studyId: copy.id, name: copy.name, center, ...box, levels, dropped: made.dropped,
      summary: [
        `${copy.name}: the region from (${box.lo.map(short).join(', ')}) to (${box.hi.map(short).join(', ')}) around (${center.map(short).join(', ')}).`,
        [cutStep, ...steps].map(s => String(s?.message ?? '')).filter(Boolean).join(' '),
        made.dropped.length ? `Outside the region, so left out: ${made.dropped.join('; ')}. Their effect comes in through the displacements of the cut faces.` : '',
        'Run it and open its review: it compares the stress with the run of the whole part and says whether the region is large enough.',
        linear ? linearNote(linear) : '',
      ].filter(Boolean).join('\n\n'),
    };
  } catch (error) {
    await fs.rm(target, { force: true });
    throw error;
  } finally {
    await fs.rm(draft, { force: true });
  }
}

const linearNote = (linear: NonNullable<StudyZoom['linear']>): string =>
  `The run of the whole part used linear elements, and the region keeps part of their error: about ${linear === 'tetrahedra' ? '5% with tetrahedra' : '2%'} on a plate with a hole. Solve the whole part with quadratic elements for a closer value.`;

const cache = new Map<string, Promise<ZoomResult>>();

/** Compares the run with the one it was made from. Never throws: a refusal is part of the review. */
export async function readZoom(root: string, study: Pick<Study, 'zoom'>, run: Run, call: Call): Promise<ZoomResult | undefined> {
  if (!study.zoom || run.state !== 'succeeded') return undefined;
  const { part, from, linear } = study.zoom;
  const unavailable = (reason: string): ZoomResult => ({ status: 'unavailable', reason });
  const result = ownResult(run), mesh = run.artifacts.find(a => a.role === 'mesh' && a.ownerId === run.id);
  if (!result || !mesh) return unavailable('The run has no result or no mesh of its own to compare.');
  const key = [run.id, mesh.reference.revision, result.reference.revision, from.result.revision, part].join('|');
  try {
    const files = [result.reference, mesh.reference, from.result].map(r => resolveReference(root, r));
    const revisions = await Promise.all(files.map(f => fileRevision(f)));
    if (revisions[0] !== result.reference.revision || revisions[1] !== mesh.reference.revision) return unavailable('The result or the mesh changed after the run.');
    if (revisions[2] !== from.result.revision) return unavailable('The result of the whole part changed after this region was cut out.');
    let pending = cache.get(key);
    if (!pending) {
      pending = call('mesh__mesh_zoom_check', { path: files[0], meshPath: files[1], wholePath: files[2], part }).then(zoomResult);
      cache.set(key, pending);
      // A failure may be a tool that was still starting.
      pending.catch(() => cache.delete(key));
      if (cache.size > 50) cache.delete(cache.keys().next().value!);
    }
    return { ...await pending, ...(linear ? { linear } : {}) };
  } catch (error) {
    return unavailable(error instanceof Error ? error.message : String(error));
  }
}

function zoomResult(r: Record<string, unknown>): ZoomResult {
  const top = record(r.highest) ? r.highest : {}, before = record(r.before) ? r.before : {}, cut = record(r.onCut) ? r.onCut : {};
  const highest = number(top.value), apart = number(cut.share);
  if (highest === undefined || !vec3(top.at) || number(before.value) === undefined || apart === undefined) throw new Error('The comparison returned no values.');
  return {
    status: 'ok', highest, at: top.at, before: number(before.value), apart, tooSmall: r.tooSmall === true, peakAtCut: r.peakAtCut === true,
    ...(number(r.innerCorner) === undefined ? {} : { innerCorner: number(r.innerCorner) }),
  };
}

const percent = (v: number): string => `${(100 * v).toFixed(1)}%`;

export function zoomRows(zoom?: ZoomResult): [string, string][] {
  if (zoom?.status !== 'ok') return [];
  const change = zoom.before ? zoom.highest! / zoom.before - 1 : 0;
  return [
    ['Highest stress in the region', `${mega(zoom.highest!)} at (${zoom.at!.map(short).join(', ')})`],
    ['There before, in the whole part', `${mega(zoom.before!)} (now ${change >= 0 ? '+' : ''}${percent(change)})`],
    ['Apart on the cut faces', percent(zoom.apart!)],
  ];
}

export function zoomFindings(zoom?: ZoomResult): Finding[] {
  if (!zoom) return [];
  const warning = (message: string): Finding => ({ severity: 'warning', message: `Closer look: ${message}`, target: 'results' });
  if (zoom.status !== 'ok') return [{ severity: 'unavailable', message: `Closer look: the two runs could not be compared. ${zoom.reason}`, target: 'results' }];
  return [
    ...(zoom.peakAtCut ? [warning('the highest stress lies at the cut, so this region does not hold the peak. Move it or make it larger.')] : []),
    ...(zoom.tooSmall ? [warning(`the stress on the cut faces is ${percent(zoom.apart!)} apart between the two runs, which is more than 5%. Take a larger region, or refine the mesh of the whole part.`)] : []),
    ...(zoom.innerCorner === undefined ? [] : [warning(`the peak lies in a sharp inner corner (${zoom.innerCorner}°). The stress there has no limit and keeps rising with a finer mesh, so this value is not an answer. Give the corner its real radius.`)]),
    ...(zoom.linear ? [warning(linearNote(zoom.linear))] : []),
  ];
}

export function zoomTools(host: Host): AppTool[] {
  return [{
    name: 'app__study_zoom',
    description: 'Look closer at a stress peak: create a NEW study on a box around it, cut out of the mesh of a solved static linear structural study, refined, made quadratic and driven on its cut faces with the displacements of that run. center: the point, in mesh units (default the highest stress of the run). size: edge length of the box (default a few elements each way). levels: how many times to halve the elements (default 2). Supports and loads inside stay, those outside are dropped and listed; a total force or a link that would be cut is refused. Nothing is solved here: plan and run the new study. Its run review compares the peak with the whole part and says when the box is too small, when the peak lies at the cut, and when it lies in a sharp inner corner, where no mesh settles the stress. The box keeps the deflection of the first run, so that one should use quadratic elements.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['studyId'],
      properties: {
        studyId: { type: 'string' }, runId: { type: 'string', description: 'A succeeded run of it (default the latest)' },
        center: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, size: { type: 'number' }, levels: { type: 'integer', minimum: 1, maximum: 4 },
      },
    },
    invoke: args => zoomStudy(host, args),
  }];
}
