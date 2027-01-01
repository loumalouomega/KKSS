import { parsePrediction } from './prediction';
import { checkCrack } from './crackedPart';
import { checkZoom } from './hotSpotZoom';
import { checkShaft, type ShaftInput } from './shaftCheck';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileAtomic } from '../atomicWrite';
import type { IntentPart, Json, Project, Reference, Study, Task } from './contracts';
import { diffIntent, parseIntentManifest, pendingIntentParts } from './simulationIntent';
import { buildChecklist, type ChecklistIntent, type ChecklistStep } from './checklist';
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Canonical object keys make revisions independent of JSON formatting. */
export function fingerprint(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : record(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value)) ?? 'undefined').digest('hex');
}
export async function fileRevision(file: string): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    return hash.digest('hex');
  } finally { await handle.close(); }
}
export function reference(root: string, file: string, revision: string): Reference {
  const relative = path.relative(root, path.resolve(file));
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
    ? { kind: 'project', path: relative.split(path.sep).join('/'), revision }
    : { kind: 'external', path: path.resolve(file), revision };
}
export function resolveReference(root: string, ref: Reference): string {
  if (!ref || typeof ref.path !== 'string' || typeof ref.revision !== 'string') throw new Error('Invalid artifact reference.');
  if (ref.kind === 'external' && path.isAbsolute(ref.path)) return ref.path;
  if (ref.kind !== 'project' || path.isAbsolute(ref.path) || ref.path.split(/[\\/]/).includes('..')) throw new Error('Invalid project-relative reference.');
  return path.resolve(root, ref.path);
}
export function parseProject(raw: unknown): Project {
  if (!record(raw) || raw.version !== 1) throw new Error('Unsupported project schema. The project was not modified.');
  const queue = raw.queue;
  if (typeof raw.id !== 'string' || !Number.isSafeInteger(raw.revision) || !Array.isArray(raw.studies) || !record(queue) || typeof queue.paused !== 'boolean' || !Array.isArray(queue.tasks)) throw new Error('Invalid project metadata.');
  if (queue.dispatchScope !== undefined && (!Array.isArray(queue.dispatchScope) || queue.dispatchScope.some(id => typeof id !== 'string'))) throw new Error('Invalid queue dispatch scope.');
  const ids = new Set<string>();
  for (const study of raw.studies) {
    if (!record(study) || typeof study.id !== 'string' || ids.has(study.id) || typeof study.name !== 'string' || !record(study.source) || !Array.isArray(study.runs)) throw new Error('Invalid or duplicate study.');
    const from = study.startsFrom as Partial<NonNullable<Study['startsFrom']>> | undefined;
    if (from !== undefined && (typeof from.studyId !== 'string' || typeof from.runId !== 'string' || typeof from.result?.path !== 'string' || typeof from.result.revision !== 'string')) throw new Error('Invalid study start reference.');
    if (study.assumptions !== undefined && (!Array.isArray(study.assumptions) || study.assumptions.some(a => typeof a !== 'string'))) throw new Error('Invalid study assumptions.');
    if (study.prediction !== undefined) { if (!record(study.prediction)) throw new Error('Invalid study prediction.'); parsePrediction(study.prediction); }
    if (study.shaft !== undefined) checkShaft(study.shaft as ShaftInput);
    if (study.crack !== undefined) checkCrack(study.crack);
    if (study.zoom !== undefined) checkZoom(study.zoom);
    if (study.limits !== undefined && (!Array.isArray(study.limits) || study.limits.some(l => !record(l) || typeof l.label !== 'string' || !['max', 'min', 'band', 'balance', 'conservation'].includes(l.kind as string) || (l.kind === 'conservation' ? (!Array.isArray(l.terms) || l.terms.length < 2) : typeof l.field !== 'string' || typeof l.component !== 'string')))) throw new Error('Invalid study limits.');
    if (study.reportDefinition !== undefined && (!record(study.reportDefinition) || (study.reportDefinition.figures !== undefined && (!Array.isArray(study.reportDefinition.figures) || study.reportDefinition.figures.some(f => !record(f) || (f.source !== 'mesh' && f.source !== 'cad')))))) throw new Error('Invalid study report definition.');
    if (study.intent !== undefined && (!record(study.intent) || !Array.isArray(study.intent.parts) || study.intent.parts.some(part => !record(part) || typeof part.name !== 'string' || !part.name))) throw new Error('Invalid study intent.');
    resolveReference('/', study.source as unknown as Reference);
    if (study.mesh) resolveReference('/', study.mesh as unknown as Reference);
    ids.add(study.id);
    for (const run of study.runs) if (!record(run) || typeof run.id !== 'string' || run.studyId !== study.id || !Array.isArray(run.artifacts) || typeof run.directory !== 'string' || run.directory !== `.kkss/runs/${run.id}` || !/^[a-zA-Z0-9-]+$/.test(run.id)) throw new Error('Invalid run ownership.');
  }
  validateOrder(queue.tasks as unknown as Task[]);
  for (const task of queue.tasks as unknown as Task[]) if (!ids.has(task.studyId)) throw new Error('Task references an unknown study.');
  if (queue.dispatchScope && (new Set(queue.dispatchScope).size !== queue.dispatchScope.length || queue.dispatchScope.some(id => !(queue.tasks as unknown as Task[]).some(task => task.id === id)))) throw new Error('Invalid queue dispatch scope.');
  return structuredClone(raw) as unknown as Project;
}
export function validateOrder(tasks: Task[]): void {
  const seen = new Set<string>();
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string' || seen.has(task.id) || !Array.isArray(task.dependencies) || task.dependencies.some(id => !seen.has(id))) throw new Error('Queue order must keep every dependency before its task.');
    if (task.resources !== undefined && (!record(task.resources) || typeof task.resources.verified !== 'boolean' || !Number.isSafeInteger(task.resources.threads) || task.resources.threads < 1)) throw new Error('Invalid task resource reservation.');
    seen.add(task.id);
  }
}
export class ProjectStore {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(readonly root: string) {}
  get file(): string { return path.join(this.root, '.kkss', 'project.json'); }
  async read(): Promise<Project | undefined> {
    try { return parseProject(JSON.parse(await fs.readFile(this.file, 'utf8'))); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; }
  }
  /** Serialize the entire read/modify/write, not merely the final rename. */
  update<T>(change: (project: Project) => T | Promise<T>): Promise<T> {
    const operation = this.pending.then(async () => {
      const project = await this.read() ?? { version: 1, id: randomUUID(), revision: 0, studies: [], queue: { paused: true, tasks: [] } };
      const result = await change(project);
      project.revision++;
      parseProject(project);
      await writeFileAtomic(this.file, JSON.stringify(project, null, 2) + '\n');
      return result;
    });
    this.pending = operation.catch(() => undefined);
    return operation;
  }
}
/** The fingerprint every preview/enqueue path must agree on: the study's
 *  solve inputs. Optional inputs (quantity bindings, CAD intent) join only
 *  when present, so studies without them keep their established revision. */
export function studyInputFingerprint(study: Study): string {
  return fingerprint({ source: study.source, mesh: study.mesh, meshing: study.meshing, caseSettings: study.caseSettings,
    parameters: study.parameters ?? null,
    ...(study.quantityBindings?.length ? { quantityBindings: study.quantityBindings } : {}),
    ...(study.intent ? { intent: study.intent } : {}) });
}

/** Re-read the stored intent's manifest and diff its parts against the
 *  stored snapshot. A missing/unreadable/unparseable manifest is not drift
 *  (it is metadata loss, not a model change); a readable one whose parts
 *  changed names each changed Part. */
export async function intentDrift(root: string, study: Study): Promise<string[]> {
  if (!study.intent?.manifest) return [];
  try {
    const raw: unknown = JSON.parse(await fs.readFile(resolveReference(root, study.intent.manifest), 'utf8'));
    const parts = parseIntentManifest(raw);
    if (!parts) return [];
    return diffIntent(study.intent.parts, parts as IntentPart[]);
  } catch { return []; }
}

/** Intent carried by a manifest object already read from disk (the queue's
 *  augmented handoff, an imported manifest): parts plus a revision-bound
 *  reference to the file they came from. */
export async function intentFromManifest(root: string, manifestFile: string, raw: unknown): Promise<Study['intent'] | undefined> {
  const parts = parseIntentManifest(raw);
  if (!parts) return undefined;
  return { manifest: reference(root, manifestFile, await fileRevision(manifestFile)), parts };
}

/** The intent beside an exported mesh (`<mesh>.handoff.json`, cad's pure or
 *  augmented shape). Absence is not an error — most meshes carry none. */
export async function readAdjacentIntent(root: string, meshFile: string): Promise<Study['intent'] | undefined> {
  try {
    const manifestFile = `${meshFile}.handoff.json`;
    return await intentFromManifest(root, manifestFile, JSON.parse(await fs.readFile(manifestFile, 'utf8')));
  } catch { return undefined; }
}

/** Checklist extras for a study's intent: pending suggestions (sync from the
 *  stored intent + case settings) and drift reasons (async manifest re-read). */
export async function intentChecklistExtras(root: string, study: Study): Promise<{ checklist: ChecklistIntent; pendingParts: IntentPart[] } | undefined> {
  if (!study.intent) return undefined;
  const pendingParts = pendingIntentParts(study.intent, study.caseSettings);
  const driftReasons = await intentDrift(root, study);
  return {
    checklist: { present: true, pending: pendingParts.length,
      conditions: pendingParts.flatMap(p => p.condition ? [`${p.name} (${p.condition.kind})`] : []).slice(0, 5), ...(driftReasons.length ? { driftReasons } : {}) },
    pendingParts,
  };
}

/** One study's checklist with its CAD-intent extras (pending suggestions and
 *  drift reasons). Shared by the Home push and `app__study_next_step`. */
export async function checklistForStudy(root: string, study: Study, state: Record<string, string>, studies: readonly Study[] = []) {
  const extras = await intentChecklistExtras(root, study);
  return {
    ...buildChecklist(state, extras?.checklist, await startDrift(root, study, studies)),
    ...(extras ? { intent: { pending: extras.pendingParts.length, parts: extras.pendingParts.slice(0, 5).map(part => part.name) } } : {}),
  };
}

/** Why the steady result this study starts from is no longer the current one, if it is not. */
export async function startDrift(root: string, study: Study, studies: readonly Study[]): Promise<string | undefined> {
  const from = study.startsFrom;
  if (!from) return undefined;
  const source = studies.find(s => s.id === from.studyId);
  if (!source) return 'The steady study this one starts from is gone.';
  if ([...source.runs].reverse().find(r => r.state === 'succeeded')?.id !== from.runId) return `The steady study "${source.name}" was solved again after this one was started from it.`;
  const current = await fileRevision(resolveReference(root, from.result)).catch(() => undefined);
  return current === from.result.revision ? undefined : `The result of "${source.name}" this study starts from has changed or is gone.`;
}

export async function readiness(root: string, study: Study, studies?: readonly Study[]): Promise<Record<string, string>> {
  const state = async (ref?: Reference): Promise<string> => {
    if (!ref) return 'missing';
    try { return await fileRevision(resolveReference(root, ref)) === ref.revision ? 'ready' : 'stale'; }
    catch { return 'missing'; }
  };
  const geometry = await state(study.source);
  let mesh = await state(study.mesh);
  if (mesh === 'ready' && (geometry !== 'ready' || study.meshSourceRevision !== study.source.revision || study.meshOptionsRevision !== fingerprint(study.meshing))) mesh = 'stale';
  const latest = study.runs[study.runs.length - 1];
  const intentChanged = (await intentDrift(root, study)).length > 0;
  const startChanged = studies !== undefined && !!await startDrift(root, study, studies);
  const caseState = study.caseSettings === null ? 'missing' : mesh !== 'ready' || study.caseMeshRevision !== study.mesh?.revision || intentChanged || startChanged ? 'stale' : 'ready';
  return { geometry, mesh, case: caseState,
    run: latest?.state ?? 'missing', results: latest?.artifacts.some(a => a.role === 'result') ? 'ready' : 'missing' };
}
export function duplicateStudy(source: Study, name: string, reuseMesh: boolean, settings: Json = source.caseSettings): Study {
  return { id: randomUUID(), name, parentId: source.id, source: structuredClone(source.source),
    ...(source.parameters ? { parameters: structuredClone(source.parameters) } : {}),
    ...(source.startsFrom ? { startsFrom: structuredClone(source.startsFrom) } : {}),
    meshing: structuredClone(source.meshing), caseSettings: structuredClone(settings), runs: [],
    ...(reuseMesh ? { mesh: source.mesh && structuredClone(source.mesh), meshSourceRevision: source.meshSourceRevision, meshOptionsRevision: source.meshOptionsRevision, caseMeshRevision: source.caseMeshRevision,
      ...(source.handoff ? { handoff: structuredClone(source.handoff) } : {}),
      ...(source.crack ? { crack: structuredClone(source.crack) } : {}),
      ...(source.zoom ? { zoom: structuredClone(source.zoom) } : {}),
      ...(source.intent ? { intent: structuredClone(source.intent) } : {}) } : {}) };
}
export function previewVariants(source: Study, rows: { name: string; settings: Json }[]): { name: string; settings: Json; changed: boolean }[] {
  if (!rows.length || rows.length > 50) throw new Error('A sweep must contain 1–50 explicit variant rows.');
  return rows.map(row => ({ ...structuredClone(row), changed: fingerprint(row.settings) !== fingerprint(source.caseSettings) }));
}
/** Saved quantities of the latest run whose result file no longer matches the revision they were evaluated on. */
export async function staleQuantities(root: string, study: Study): Promise<{ runId: string; field: string; component: string; region: string; time: number; reason: 'changed' | 'missing' }[]> {
  const run = study.runs[study.runs.length - 1];
  const out: { runId: string; field: string; component: string; region: string; time: number; reason: 'changed' | 'missing' }[] = [];
  for (const q of run?.evidence?.quantities ?? []) {
    let reason: 'changed' | 'missing' | undefined;
    try { if (await fileRevision(resolveReference(root, q.source)) !== q.source.revision) reason = 'changed'; }
    catch { reason = 'missing'; }
    if (reason) out.push({ runId: run!.id, field: q.field, component: q.component, region: q.region, time: q.time, reason });
  }
  return out;
}
