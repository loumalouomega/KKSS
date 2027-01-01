// Study checklist (sequencing half): turns the readiness
// states `readiness()` already derives into ordered steps and the single next
// action. Pure; nothing here computes or runs anything.
export type StepState = 'ready' | 'stale' | 'missing' | string;

export type FixTarget =
  | { kind: 'homeForm'; form: 'createStudy' | 'attachMesh' | 'relinkSource' | 'queuePreview' | 'runReview' }
  | { kind: 'studyStage'; stage: 'geometry' | 'mesh' | 'case' | 'results' }
  | { kind: 'settings'; category: string };

const HOME_FORMS = new Set(['createStudy', 'attachMesh', 'relinkSource', 'queuePreview', 'runReview']);
const STUDY_STAGES = new Set(['geometry', 'mesh', 'case', 'results']);

/** Validates an untrusted `fix` payload across an IPC boundary. */
export function parseFixTarget(raw: unknown): FixTarget | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'homeForm' && typeof obj.form === 'string' && HOME_FORMS.has(obj.form)) {
    return { kind: 'homeForm', form: obj.form as Extract<FixTarget, { kind: 'homeForm' }>['form'] };
  }
  if (obj.kind === 'studyStage' && typeof obj.stage === 'string' && STUDY_STAGES.has(obj.stage)) {
    return { kind: 'studyStage', stage: obj.stage as Extract<FixTarget, { kind: 'studyStage' }>['stage'] };
  }
  if (obj.kind === 'settings' && typeof obj.category === 'string' && obj.category.trim()) {
    return { kind: 'settings', category: obj.category.trim() };
  }
  return undefined;
}

export interface ChecklistStep { id: 'geometry' | 'mesh' | 'intent' | 'case' | 'run' | 'review'; state: 'done' | 'todo' | 'redo' | 'blocked'; action: string; tool?: string; why?: string; fix?: FixTarget }

/** CAD-intent facts the readiness states alone cannot carry: how many of
 *  the manifest's Part suggestions are still unapplied, and — when the
 *  stored intent drifted from the on-disk manifest — what changed, naming
 *  the Part. `present` keeps the step visible (as done) once applied. */
export interface ChecklistIntent {
  present: boolean;
  pending: number;
  /** Pending conditions of the source file, as "Pin (contact)"; some have no counterpart here. */
  conditions?: string[];
  driftReasons?: string[];
}

const STAGES = ['geometry', 'mesh', 'intent', 'case', 'run', 'review'] as const;

export function buildChecklist(r: Record<string, StepState>, intent?: ChecklistIntent, startChanged?: string): { steps: ChecklistStep[]; next?: ChecklistStep } {
  const steps: ChecklistStep[] = [];
  let blocker: string | undefined;
  const push = (id: ChecklistStep['id'], state: ChecklistStep['state'], action: string, tool?: string, why?: string, fix?: FixTarget) => {
    steps.push({ id, state, action, ...(tool ? { tool } : {}), ...(why ? { why } : {}), ...(fix ? { fix } : {}) });
  };
  const gate = (id: string, ok: boolean) => { if (!ok && !blocker) blocker = id; };
  const g = r.geometry, m = r.mesh, c = r.case;
  push('geometry', g === 'ready' ? 'done' : g === 'stale' ? 'redo' : 'todo', g === 'ready' ? 'Geometry is current.' : g === 'stale' ? 'The geometry file changed; relink or refresh it.' : 'Attach a geometry file to the study.', g === 'ready' ? undefined : g === 'stale' ? 'app__study_relink_source' : 'app__study_create', undefined, g === 'ready' ? undefined : { kind: 'homeForm', form: g === 'stale' ? 'relinkSource' : 'createStudy' });
  gate('geometry', g === 'ready');
  const meshState = blocker ? 'blocked' : m === 'ready' ? 'done' : m === 'stale' ? 'redo' : 'todo';
  push('mesh', meshState, m === 'ready' ? 'Mesh is current.' : 'Export a mesh from CAD and attach it.', m === 'ready' ? undefined : 'app__study_attach_mesh', blocker ? `needs ${blocker}` : undefined, !blocker && m !== 'ready' ? { kind: 'homeForm', form: 'attachMesh' } : undefined);
  gate('mesh', m === 'ready');
  if (intent?.present) {
    const drift = intent.driftReasons && intent.driftReasons.length > 0;
    const intentState = blocker ? 'blocked' : drift ? 'redo' : intent.pending > 0 ? 'todo' : 'done';
    push('intent', intentState,
      drift ? 'CAD intent changed; re-apply its suggestions in Post-Processing.'
        : intent.pending > 0 ? `Apply the CAD model's suggestions for ${intent.pending} Part${intent.pending === 1 ? '' : 's'} in Post-Processing, then confirm the case setup.`
        : 'CAD suggestions are applied.',
      undefined,
      blocker ? `needs ${blocker}` : drift ? intent.driftReasons!.join('; ')
        : intent.pending > 0 && intent.conditions?.length ? `The CAD file states these and the case does not: ${intent.conditions.join(', ')}. Set each one, or go on without it.` : undefined,
      !blocker && intentState !== 'done' ? { kind: 'studyStage', stage: 'case' } : undefined);
    // Not a gate: applying suggestions is sequenced before case setup (it is
    // the earlier todo), but a user who deliberately overrides a suggestion
    // in the mesh sidebar must not be deadlocked out of the case step. A
    // drifted intent still stales the case through readiness, as before.
  }
  const driftWhy = intent?.driftReasons && intent.driftReasons.length > 0 ? intent.driftReasons.join('; ') : undefined;
  const caseState = blocker ? 'blocked' : c === 'ready' ? 'done' : c === 'stale' ? 'redo' : 'todo';
  push('case', caseState, c === 'ready' ? 'Case setup matches the mesh.' : startChanged ? 'Start a new transient from the current steady result.' : driftWhy ? 'Case setup is stale: CAD intent changed.' : 'Set up the Problemtype case on the attached mesh in Post-Processing.', undefined, blocker ? `needs ${blocker}` : startChanged ?? driftWhy, !blocker && c !== 'ready' ? { kind: 'studyStage', stage: 'case' } : undefined);
  gate('case', c === 'ready');
  const runDone = r.run === 'succeeded';
  const runState = blocker ? 'blocked' : runDone ? 'done' : ['failed', 'cancelled', 'uncertain'].includes(r.run) ? 'redo' : 'todo';
  push('run', runState, runDone ? 'A run succeeded.' : r.run === 'uncertain' ? 'The last run is uncertain; inspect it before starting another.' : 'Preview, enqueue and start a run.', runDone ? undefined : 'app__queue_plan_preview', blocker ? `needs ${blocker}` : undefined, !blocker && !runDone ? { kind: 'homeForm', form: 'queuePreview' } : undefined);
  gate('run', runDone);
  push('review', blocker ? 'blocked' : r.results === 'ready' ? 'todo' : 'blocked', 'Review the run: convergence evidence, mesh quality and result quantities.', 'app__run_review', blocker ? `needs ${blocker}` : r.results === 'ready' ? undefined : 'no result artifact', !blocker && r.results === 'ready' ? { kind: 'homeForm', form: 'runReview' } : undefined);
  // A condition KKSS cannot express stays listed, but once the case has run it no longer hides the review.
  const next = steps.find(s => (s.state === 'todo' && !(s.id === 'intent' && runDone)) || s.state === 'redo');
  return { steps, ...(next ? { next } : {}) };
}
export { STAGES };

/** What the chat's context suffix carries: the study and its single next action. */
export interface NextStepContext { studyId: string; name: string; step: ChecklistStep['id']; tool?: string; fix?: FixTarget; intent?: { pending: number; parts: string[] } }
export function nextStepContext(c: { studyId: string; name: string; next?: ChecklistStep; intent?: { pending: number; parts: string[] } }): NextStepContext | undefined {
  return c.next ? { studyId: c.studyId, name: c.name, step: c.next.id, ...(c.next.tool ? { tool: c.next.tool } : {}), ...(c.next.fix ? { fix: c.next.fix } : {}), ...(c.intent ? { intent: c.intent } : {}) } : undefined;
}
