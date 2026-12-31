import { availableParallelism } from 'node:os';
/** Queue observes runners; it never spawns or adopts solver processes. */
import type { Project, Receipt, Study, Task } from './contracts';
import { fingerprint, ProjectStore, validateOrder } from './project';
export interface Runner {
  validate(task: Task, store: ProjectStore): Promise<string[]>;
  dispatch(task: Task, store: ProjectStore): Promise<Receipt>;
  lookup(task: Task, store: ProjectStore): Promise<Receipt | undefined>;
  cancel(task: Task, store: ProjectStore): Promise<Receipt>;
  /**
   * Optional hold check, consulted before dispatching a task whose dependencies
   * all succeeded. Returns the reason the task must be held instead of
   * dispatched (recorded on the task), or undefined to let dispatch proceed.
   * The queue calls it on every pass, so a hold is re-evaluated until the user
   * resumes or cancels; returning a reason never retries anything.
   */
  notConvergedHold?(task: Task, dependencies: Task[], store: ProjectStore): Promise<string | undefined>;
  /**
   * Optional guard check, consulted every tick for an active solve task.
   * Returns the terminal receipt to record when a frozen run guard fired
   * (the runner already stopped the run through the normal cancel path), or
   * undefined when nothing fired. A returned receipt never retries the run.
   */
  guardCheck?(task: Task, store: ProjectStore): Promise<Receipt | undefined>;
}
const active = (task: Task) => ['dispatching', 'running', 'uncertain'].includes(task.state);
const failed = (task: Task) => ['failed', 'cancelled', 'blocked'].includes(task.state);
/** One coordinator owns all project queues, providing one solve and one preparation slot. */
export class ExecutionQueue {
  private stores = new Set<ProjectStore>();
  private ticking?: Promise<void>;
  constructor(private readonly runner: Runner, private readonly cpuBudget = availableParallelism) {}
  async register(store: ProjectStore): Promise<void> {
    if (this.stores.has(store)) return;
    const existing = await store.read();
    this.stores.add(store);
    if (!existing) return;
    await store.update(p => { p.queue.paused = true; });
    for (const task of existing.queue.tasks.filter(active)) {
      const receipt = await this.runner.lookup(task, store).catch(() => undefined);
      await store.update(p => {
        const row = p.queue.tasks.find(t => t.id === task.id)!;
        row.receipt = receipt ?? row.receipt;
        row.state = receipt?.state ?? 'uncertain';
        if (!receipt) row.error = 'Dispatch could not be reconciled. Resolve the existing job before launching more work.';
      });
    }
  }
  async enqueue(store: ProjectStore, tasks: Task[], studies: Study[] = []): Promise<string> {
    if (!tasks.length) throw new Error('A queue plan must contain at least one task.');
    await this.register(store);
    await store.update(p => {
      const ids = new Set(p.queue.tasks.map(t => t.id));
      if (studies.some(s => p.studies.some(existing => existing.id === s.id)) || studies.some((s, i) => studies.slice(0, i).some(other => other.id === s.id))) throw new Error('Queue plan has a duplicate study identity.');
      p.studies.push(...structuredClone(studies));
      const studyIds = new Set(p.studies.map(study => study.id));
      if (tasks.some(t => ids.has(t.id) || !studyIds.has(t.studyId))) throw new Error('Queue plan has a duplicate task or unknown study.');
      const queued = tasks.map(t => ({ ...structuredClone(t), state: 'waiting' as const, receipt: undefined, error: undefined }));
      const combined = [...p.queue.tasks, ...queued];
      validateOrder(combined);
      p.queue.tasks = combined;
      p.queue.paused = true;
    });
    const project = await store.read();
    if (!project) throw new Error('Queue plan could not be persisted.');
    return planRevision(project.queue.tasks);
  }
  async reorder(store: ProjectStore, ids: string[]): Promise<void> {
    await store.update(p => {
      if (ids.length !== p.queue.tasks.length || new Set(ids).size !== ids.length) throw new Error('Reorder must include every task exactly once.');
      const next = ids.map(id => { const t = p.queue.tasks.find(t => t.id === id); if (!t) throw new Error('Unknown task.'); return t; });
      p.queue.tasks.forEach((t, i) => { if (t.state !== 'waiting' && next[i].id !== t.id) throw new Error('Only waiting tasks can move.'); });
      validateOrder(next); p.queue.tasks = next;
    });
  }
  async pause(store: ProjectStore): Promise<void> { await store.update(p => { p.queue.paused = true; }); }
  async resume(store: ProjectStore, expectedPlan: string, selectedTaskIds?: string[]): Promise<void> {
    await this.register(store);
    await store.update(p => {
      if (planRevision(p.queue.tasks) !== expectedPlan) throw new Error('The concrete plan changed. Preview and approve it again.');
      if (selectedTaskIds) {
        if (!selectedTaskIds.length || new Set(selectedTaskIds).size !== selectedTaskIds.length) throw new Error('Choose one waiting run row to resume.');
        const selected = selectedTaskIds.map(id => p.queue.tasks.find(task => task.id === id));
        if (selected.some(task => !task || !['waiting', 'held'].includes(task.state))) throw new Error('The selected row is no longer waiting; failed rows need a fresh retry plan.');
        if (new Set(selected.map(task => `${task!.studyId}:${task!.runId}`)).size !== 1) throw new Error('A row resume must target tasks from one study run.');
        const ids = new Set(selectedTaskIds);
        for (const task of p.queue.tasks) {
          if (task.state === 'waiting' && !ids.has(task.id)) { task.state = 'held'; task.error = 'Held while a selected variant row runs.'; }
          else if (ids.has(task.id) && task.state === 'held') { task.state = 'waiting'; delete task.error; }
        }
        p.queue.dispatchScope = [...selectedTaskIds];
      } else {
        // A held task was never dispatched. Resume is an explicit request to
        // re-run its preflight after the user has corrected configuration.
        for (const task of p.queue.tasks) if (task.state === 'held') { task.state = 'waiting'; delete task.error; }
        delete p.queue.dispatchScope;
      }
      p.queue.paused = false;
    });
    await this.tick();
  }
  async cancel(store: ProjectStore, id: string): Promise<void> {
    const task = (await store.read())?.queue.tasks.find(t => t.id === id);
    if (!task) throw new Error('Unknown task.');
    if (['succeeded', 'failed', 'cancelled'].includes(task.state)) return;
    const receipt = active(task) ? await this.runner.cancel(task, store) : undefined;
    await store.update(p => { const row = p.queue.tasks.find(t => t.id === id)!; row.receipt = receipt ?? row.receipt; row.state = receipt?.state ?? 'cancelled'; });
  }
  tick(): Promise<void> {
    if (this.ticking) return this.ticking;
    this.ticking = this.step().finally(() => { this.ticking = undefined; });
    return this.ticking;
  }
  private async step(reconcile = true): Promise<void> {
    // Reconcile every active task before considering any new dispatch.
    const occupied: Task[] = [];
    for (const store of this.stores) {
      for (const task of (await store.read())?.queue.tasks.filter(active) ?? []) {
        if (!reconcile) { occupied.push(task); continue; }
        const receipt = await this.runner.lookup(task, store).catch(() => undefined);
        await store.update(p => {
          const row = p.queue.tasks.find(t => t.id === task.id)!;
          row.state = receipt?.state ?? 'uncertain'; row.receipt = receipt ?? row.receipt;
          if (active(row)) occupied.push(structuredClone(row));
        });
      }
    }

    // Guard pass: an active solve whose frozen guard fired is stopped first,
    // so its dependents (and the next dispatch) see the terminal receipt.
    for (const store of this.stores) {
      for (const task of (await store.read())?.queue.tasks.filter(t => t.kind === 'solve' && (t.state === 'dispatching' || t.state === 'running')) ?? []) {
        const receipt = await this.runner.guardCheck?.(task, store).catch(() => undefined);
        if (!receipt) continue;
        await store.update(p => {
          const row = p.queue.tasks.find(t => t.id === task.id)!;
          if (row.state !== 'dispatching' && row.state !== 'running') return;
          row.state = receipt.state; row.receipt = receipt; if (receipt.message) row.error = receipt.message;
        });
      }
    }

    for (const store of this.stores) {
      let snapshot = await store.read();
      if (snapshot?.queue.dispatchScope) {
        const scope = new Set(snapshot.queue.dispatchScope);
        const scoped = snapshot.queue.tasks.filter(task => scope.has(task.id));
        const ready = scoped.some(task => task.state === 'waiting' && task.dependencies.every(id => snapshot!.queue.tasks.find(dependency => dependency.id === id)?.state === 'succeeded'));
        const running = scoped.some(task => active(task));
        if (!ready && !running) {
          await store.update(project => { project.queue.paused = true; delete project.queue.dispatchScope; });
          snapshot = await store.read();
        }
      }
      if (!snapshot || snapshot.queue.paused) continue;
      const dispatchScope = snapshot.queue.dispatchScope ? new Set(snapshot.queue.dispatchScope) : undefined;
      for (const task of snapshot.queue.tasks.filter(t => t.state === 'waiting' && (!dispatchScope || dispatchScope.has(t.id)))) {
        const dependencies = task.dependencies.map(id => snapshot.queue.tasks.find(t => t.id === id)!);
        // A guard stop is the user's explicit stop policy, so a dependent of a
        // guard-stopped run holds with the guard reason instead of blocking.
        // Resume re-checks, like every other hold.
        const guardHeld = dependencies.find(d => d.receipt?.guard && d.state === 'cancelled');
        if (guardHeld?.receipt?.guard) {
          const guard = guardHeld.receipt.guard;
          const reason = `Held: run ${guardHeld.runId.slice(0, 8)} was stopped by guard (${guard.kind}): ${guard.detail} Resume re-checks; cancel these tasks or approve a new plan.`;
          await store.update(p => { const row = p.queue.tasks.find(t => t.id === task.id)!; row.state = 'held'; row.error = reason; });
          task.state = 'held'; continue;
        }
        if (dependencies.some(failed)) {
          await store.update(p => { p.queue.tasks.find(t => t.id === task.id)!.state = 'blocked'; });
          task.state = 'blocked'; continue;
        }
        // A hold is re-checked on every pass: there is nothing the user can
        // correct that would change a solver-published verdict, so resume
        // re-evaluates it instead of bypassing it.
        const hold = await this.runner.notConvergedHold?.(task, dependencies, store).catch(e => String(e));
        if (hold) {
          await store.update(p => { const row = p.queue.tasks.find(t => t.id === task.id)!; row.state = 'held'; row.error = hold; });
          task.state = 'held'; continue;
        }
        if (dependencies.some(t => t.state !== 'succeeded')) continue;
        if (!canDispatch(task, occupied, this.cpuBudget())) continue;
        const errors = await this.runner.validate(task, store).catch(e => [String(e)]);
        if (errors.length) {
          await store.update(p => { const row = p.queue.tasks.find(t => t.id === task.id)!; row.state = 'held'; row.error = errors.join('\n'); });
          continue;
        }
        let dispatch: Task | undefined;
        await store.update(p => {
          const row = p.queue.tasks.find(t => t.id === task.id)!;
          if (p.queue.paused || row.state !== 'waiting' || planRevision([row]) !== planRevision([task])) return;
          row.state = 'dispatching';
          row.receipt = { version: 1, requestId: row.id, ownerId: row.studyId, state: 'dispatching', artifacts: [] };
          dispatch = structuredClone(row);
        });
        if (!dispatch) continue;
        // A thrown transport error is ambiguous: never silently retry it.
        const receipt = await this.runner.dispatch(dispatch, store).catch(() => undefined);
        await store.update(p => { const row = p.queue.tasks.find(t => t.id === task.id)!; row.state = receipt?.state ?? 'uncertain'; row.receipt = receipt ?? row.receipt; if (receipt?.message) row.error = receipt.message; });
        return this.step(false);
      }
    }
  }
}
/** Finished tasks whose mesh the study has not received yet. A recorded run means it did, also in older projects. */
export function unattachedMeshes(project: Project, kind: 'mesh' | 'adapt'): Task[] {
  return project.queue.tasks.filter(t => t.kind === kind && t.state === 'succeeded' && t.receipt && !t.attached &&
    !project.studies.find(s => s.id === t.studyId)?.runs.some(r => r.id === t.runId));
}

export function planRevision(tasks: Task[]): string {
  return fingerprint(tasks.map(({ id, studyId, runId, kind, dependencies, args, inputRevision, requiredArtifacts, resources }) => ({ id, studyId, runId, kind, dependencies, args, inputRevision, requiredArtifacts, resources })));
}

/** Unknown/uncertain legacy allocations are exclusive, never guessed. */
export function canDispatch(task: Task, occupied: Task[], budget: number): boolean {
  const allocation = (row: Task) => row.resources?.verified === true && Number.isSafeInteger(row.resources.threads) && row.resources.threads > 0 ? row.resources.threads : undefined;
  const requested = allocation(task);
  if (requested !== undefined && requested > budget) return false;
  if (!occupied.length) return true;
  if (occupied.some(row => (row.kind === 'solve') === (task.kind === 'solve'))) return false;
  if (requested === undefined || occupied.some(row => allocation(row) === undefined)) return false;
  return occupied.reduce((sum, row) => sum + allocation(row)!, requested) <= budget;
}
