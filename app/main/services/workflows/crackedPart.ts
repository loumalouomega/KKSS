/**
 * Is a crack in this part safe? Copies of a study with a crack put into their
 * mesh, and the stress intensity along its front read back when a run is
 * reviewed. The mesh work belongs to Mesh (insertCrack, crackIntensity); this
 * file chooses the inputs from the case and says what the answer covers.
 *
 * Structural cases are in SI, so K is in Pa·√m.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AppTool } from '../chat/appTools';
import type { Artifact, Finding, Json, Project, Run, Study } from './contracts';
import type { Verdict } from './verdicts';
import { duplicateStudy, fileRevision, readiness, reference, resolveReference, type ProjectStore } from './project';

/** The crack a study's mesh holds. */
export interface StudyCrack {
  /** Its SubModelPart. */
  part: string;
  /** Critical stress intensity of the material, Pa·√m. */
  toughness?: number;
}

export interface CrackResult {
  status: 'ok' | 'unavailable';
  reason?: string;
  part: string;
  toughness?: number;
  /** Highest stress intensity along the front, from the energy, Pa·√m, and where. */
  highest?: number;
  at?: [number, number, number];
  opening?: number;
  sliding?: number;
  tearing?: number;
  frontLength?: number;
  elementSize?: number;
  /** The analysis's own doubts. */
  warnings?: string[];
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const rows = (settings: Json, key: string): Record<string, unknown>[] => {
  const list: unknown = record(settings) ? settings[key] : undefined;
  return Array.isArray(list) ? list.filter(record) : [];
};
const number = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const inCrack = (smp: unknown, part: string): boolean => typeof smp === 'string' && (smp === part || smp.startsWith(`${part}.`) || smp.startsWith(`${part}/`));

export function checkCrack(crack: unknown): StudyCrack {
  if (!record(crack) || typeof crack.part !== 'string' || !crack.part.trim()) throw new Error("Name the crack's SubModelPart.");
  if (crack.toughness !== undefined && !(number(crack.toughness)! > 0)) throw new Error('Give a toughness above zero, in Pa·√m.');
  return { part: crack.part.trim(), ...(crack.toughness !== undefined ? { toughness: Number(crack.toughness) } : {}) };
}

/** What the analysis needs from the case, or a thrown reason why K has no meaning for it. */
export function crackInputs(settings: Json, part: string): { young: number; poisson: number; pressure?: number; notes: string[] } {
  if (!record(settings) || settings.problemtypeId !== 'structural') throw new Error('The stress intensity is read from structural cases only.');
  const problem = record(settings.values) && record(settings.values.problem) ? settings.values.problem : {};
  if (problem.solverType !== undefined && problem.solverType !== 'static') throw new Error('The stress intensity is read from static solutions only.');
  const notes: string[] = [];
  const elastic = new Map<string, { young: number; poisson: number }>();
  for (const m of rows(settings, 'materials')) {
    const values = record(m.values) ? m.values : {}, young = number(values.YOUNG_MODULUS), poisson = number(values.POISSON_RATIO);
    if (young === undefined || poisson === undefined) throw new Error(`The material of ${String(m.smpPath)} has no single Young's modulus and Poisson's ratio.`);
    if (/thermal/i.test(String(m.lawId))) throw new Error('Thermal strain is not covered: the energy at the front would be wrong.');
    if (!/^linear_elastic/.test(String(m.lawId))) notes.push(`The material law ${String(m.lawId)} is not linear elastic. The value holds only while nothing yields; save the plastic strain to have that checked.`);
    elastic.set(`${young}|${poisson}`, { young, poisson });
  }
  if (elastic.size === 0) throw new Error('The case has no material.');
  if (elastic.size > 1) throw new Error('The case has several stiffnesses, and it is not known which one surrounds the crack.');
  const loads = rows(settings, 'assignments').filter(a => inCrack(a.smpPath, part) && a.conditionId !== 'parts');
  const pressures = loads.filter(a => a.conditionId === 'surfacePressure').map(a => number((a.values as Record<string, unknown> | undefined)?.value));
  if (loads.length > pressures.length || pressures.some(p => p === undefined) || new Set(pressures).size > 1) throw new Error('The crack faces carry something other than one even pressure.');
  // One assignment on the whole crack, or one on each face.
  const covered = loads.some(a => a.smpPath === part) || new Set(loads.map(a => a.smpPath)).size >= 2;
  if (loads.length > 0 && !covered) throw new Error('Only one face of the crack is loaded. Put the same pressure on both.');
  return { ...[...elastic.values()][0]!, ...(pressures[0] ? { pressure: pressures[0] } : {}), notes };
}

type Call = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
const cache = new Map<string, Promise<CrackResult>>();

/** Reads the crack from the run's last result. Never throws: a refusal is part of the review. */
export async function readCrack(root: string, study: Pick<Study, 'crack'>, run: Run, call: Call): Promise<CrackResult | undefined> {
  if (!study.crack || run.state !== 'succeeded') return undefined;
  const { part, toughness } = study.crack;
  const unavailable = (reason: string): CrackResult => ({ status: 'unavailable', reason, part, ...(toughness === undefined ? {} : { toughness }) });
  const own = (role: string): Artifact[] => run.artifacts.filter(a => a.role === role && a.ownerId === run.id);
  const result = own('result').filter(a => /\.vt[ku]$/.test(a.reference.path)).sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true })).at(-1);
  const mesh = own('mesh')[0];
  if (!result || !mesh) return unavailable('The run has no result or no mesh of its own to read the crack from.');
  const key = [run.id, mesh.reference.revision, result.reference.revision, part].join('|');
  try {
    const { notes, ...inputs } = crackInputs(run.settings, part);
    const [resultFile, meshFile] = [resolveReference(root, result.reference), resolveReference(root, mesh.reference)];
    if (await fileRevision(resultFile) !== result.reference.revision || await fileRevision(meshFile) !== mesh.reference.revision) return unavailable('The result or the mesh changed after the run.');
    let pending = cache.get(key);
    if (!pending) {
      pending = call('mesh__mesh_crack_intensity', { path: resultFile, meshPath: meshFile, crack: part, ...inputs }).then(r => crackResult(r, part, notes));
      cache.set(key, pending);
      // A failure may be a tool that was still starting.
      pending.catch(() => cache.delete(key));
      if (cache.size > 50) cache.delete(cache.keys().next().value!);
    }
    return { ...await pending, ...(toughness === undefined ? {} : { toughness }) };
  } catch (error) {
    return unavailable(error instanceof Error ? error.message : String(error));
  }
}

function crackResult(r: Record<string, unknown>, part: string, notes: string[]): CrackResult {
  const top = record(r.highest) ? r.highest : {}, highest = number(top.kEnergy);
  if (highest === undefined) throw new Error('The stress intensity analysis returned no value.');
  return {
    status: 'ok', part, highest, at: [Number(top.x), Number(top.y), Number(top.z)],
    opening: number(top.k1), sliding: number(top.k2), tearing: number(top.k3),
    frontLength: number(r.frontLength), elementSize: number(r.elementSize),
    warnings: [...notes, ...(Array.isArray(r.warnings) ? r.warnings.map(String) : [])],
  };
}

const short = (v: number): string => String(Number(v.toPrecision(4)));
const mega = (v: number): string => `${short(v / 1e6)} MPa·√m`;

export function crackRows(crack?: CrackResult): [string, string][] {
  if (crack?.status !== 'ok') return [];
  return [
    ['Highest stress intensity', `${mega(crack.highest!)} at (${crack.at!.map(short).join(', ')})`],
    ...(crack.opening === undefined ? [] : [['Opening, sliding, tearing there', [crack.opening, crack.sliding!, crack.tearing!].map(mega).join(', ')] as [string, string]]),
  ];
}

export function crackFindings(crack?: CrackResult): Finding[] {
  return (crack?.warnings ?? []).map(message => ({ severity: 'warning', message: `Crack: ${message}`, target: 'results' }));
}

/** Does it grow? Assessed only against a toughness the user gave. */
export function crackVerdict(crack: CrackResult): Verdict {
  const { highest, toughness } = crack;
  const base = { label: 'Crack', kind: 'max' as const, target: 'results' as const, unit: 'Pa·√m', ...(toughness === undefined ? {} : { limit: toughness }) };
  if (highest === undefined) return { ...base, status: 'not-assessed', detail: `no stress intensity could be read. ${crack.reason}` };
  const value = `the highest stress intensity is ${mega(highest)}`;
  if (toughness === undefined) return { ...base, value: highest, status: 'not-assessed', detail: `${value}. Give the toughness of the material to get a verdict.` };
  return highest < toughness
    ? { ...base, value: highest, status: 'pass', detail: `${value}, below the toughness of ${mega(toughness)} (${short(toughness / highest)} times): it does not grow under this load.` }
    : { ...base, value: highest, status: 'fail', detail: `${value} and reaches the toughness of ${mega(toughness)}: it would grow under this load.` };
}

interface Host { store(): ProjectStore; call: Call; change<T>(fn: (project: Project) => T): Promise<T> }

/** Copies of a study with the same case and a crack in the mesh, one for each element size at the front. */
export async function crackedCopies(host: Host, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { studyId, sizes, toughness, quadratic, ...shape } = args;
  const store = host.store(), project = await store.read();
  const source = project?.studies.find(s => s.id === studyId);
  if (!source) throw new Error('No such study.');
  if (!source.mesh || (await readiness(store.root, source)).mesh !== 'ready') throw new Error('The study needs a current mesh.');
  if (source.crack) throw new Error('This study already holds a crack. Start from the study without one.');
  const file = resolveReference(store.root, source.mesh);
  if (!file.toLowerCase().endsWith('.mdpa')) throw new Error('Only MDPA meshes can take a crack here.');
  const part = typeof shape.name === 'string' && shape.name.trim() ? shape.name.trim() : 'Crack';
  checkCrack({ part, ...(toughness === undefined ? {} : { toughness }) });
  // Fail on the case before any meshing: a study that cannot be judged is not worth solving.
  crackInputs(source.caseSettings, part);
  const wanted: (number | undefined)[] = sizes === undefined ? [undefined] : Array.isArray(sizes) ? sizes as number[] : [Number(sizes)];
  if (wanted.length < 1 || wanted.length > 4 || (sizes !== undefined && wanted.some(s => !(s! > 0)))) throw new Error('Give one to four element sizes above zero.');
  // Left to choose, Kratos takes a direct solver, which needs minutes and
  // gigabytes for a mesh this fine where multigrid needs seconds.
  const settings = structuredClone(source.caseSettings) as { values?: { problem?: Record<string, Json> } };
  const problem = settings.values?.problem, multigrid = !!problem && (problem.linearSolver ?? 'automatic') === 'automatic';
  if (multigrid) problem.linearSolver = 'amgcl';
  const made: { study: Study; summary: string }[] = [];
  const folder = path.join(store.root, '.kkss', 'sources');
  await fs.mkdir(folder, { recursive: true });
  try {
    for (const size of wanted) {
      const copy = duplicateStudy(source, `${source.name} with a crack${wanted.length > 1 ? `, elements ${size}` : ''}`, true, settings as Json);
      const target = path.join(folder, `${copy.id}-cracked.mdpa`);
      made.push({ study: copy, summary: '' });
      const report = await host.call('mesh__mesh_transform', {
        path: file, outputPath: target,
        ops: [{ op: 'insertCrack', ...shape, name: part, ...(size === undefined ? {} : { size }) }, ...(quadratic === false ? [] : [{ op: 'linearToQuadratic' }])],
      });
      const steps = Array.isArray(report.outcomes) ? report.outcomes.filter(record) : [];
      // Mesh answers a crack it cannot make with an unchanged mesh and the reason.
      if (steps[0]?.noop === true) throw new Error(String(steps[0].message ?? 'The crack could not be made.'));
      copy.mesh = reference(store.root, target, await fileRevision(target));
      copy.caseMeshRevision = copy.mesh.revision;
      copy.crack = checkCrack({ part, ...(toughness === undefined ? {} : { toughness }) });
      delete copy.handoff; delete copy.intent;
      made.at(-1)!.summary = steps.map(s => String(s.message ?? '')).filter(Boolean).join(' ');
    }
    await host.change(p => { p.studies.push(...made.map(m => m.study)); });
  } catch (error) {
    for (const m of made) await fs.rm(path.join(folder, `${m.study.id}-cracked.mdpa`), { force: true });
    throw error;
  }
  const note = `Same supports, loads and material as "${source.name}", which is unchanged.${multigrid ? ' The linear solver is set to AMGCL, because the automatic one is slow on fine meshes.' : ''} Run each one; its review gives the highest stress intensity along the front${toughness === undefined ? ', without a verdict because no toughness was given' : ' and compares it with the toughness'}. Re-meshing a copy from its geometry would remove the crack.`;
  return {
    crackedCopies: true,
    studies: made.map((m, i) => ({ studyId: m.study.id, name: m.study.name, ...(wanted[i] === undefined ? {} : { size: wanted[i] }) })),
    summary: [...made.map(m => `${m.study.name}: ${m.summary}`), note].join('\n\n'),
  };
}

export function crackTools(host: Host): AppTool[] {
  const vector = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
  return [{
    name: 'app__study_cracked_copy',
    description: 'Is a crack safe? Create NEW structural studies that copy one with the same supports, loads and material but with a flat crack in the MDPA mesh. shape: ellipse (half lengths a along direction, b across; b defaults to a), rectangle, or straight (an edge crack that grows along direction; everything behind center is cracked). center and normal place it, in mesh units. sizes: one to four element sizes at the front, one study each (default a tenth of the smaller half length); several show whether the answer settles. quadratic (default true) also turns the elements quadratic, which cuts the error from about 4% to 1% but costs time. toughness: critical stress intensity in Pa·√m (1 MPa·√m = 1e6); never guess it. Refused: meshes that are not linear tetrahedra, dynamic or thermal cases, several stiffnesses. Nothing is solved here: plan and run each study, and read the crack in its run review.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['studyId', 'shape', 'center', 'normal'],
      properties: {
        studyId: { type: 'string' }, shape: { type: 'string', enum: ['ellipse', 'rectangle', 'straight'] }, center: vector, normal: vector, direction: vector,
        a: { type: 'number' }, b: { type: 'number' }, sizes: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 4 },
        quadratic: { type: 'boolean' }, toughness: { type: 'number' }, name: { type: 'string', description: 'SubModelPart of the crack (default Crack)' },
      },
    },
    invoke: args => crackedCopies(host, args),
  }, {
    name: 'app__study_crack_set',
    description: 'Say which SubModelPart of a study\'s mesh is a crack (from Insert crack) and the toughness of its material in Pa·√m, so every run review reads the stress intensity along the front and compares it. Without toughness the review gives the value and no verdict; never guess it. crack: null removes it. It solves nothing and stales no run.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['studyId', 'crack'],
      properties: { studyId: { type: 'string' }, crack: { type: ['object', 'null'], additionalProperties: false, required: ['part'], properties: { part: { type: 'string' }, toughness: { type: 'number' } } } },
    },
    invoke: async args => {
      const crack = args.crack === null ? undefined : checkCrack(args.crack);
      await host.change(p => {
        const study = p.studies.find(s => s.id === args.studyId);
        if (!study) throw new Error('No such study.');
        if (crack) study.crack = crack; else delete study.crack;
      });
      return { studyId: args.studyId, crack: crack ?? null };
    },
  }];
}
