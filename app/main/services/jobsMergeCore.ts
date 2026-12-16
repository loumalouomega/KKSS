/**
 * One Runs surface (roadmap item 23, pure half): the queue's runs, the mesh
 * RunManager's runs and the Kratos MCP server's jobs are three owners with
 * three stores; this module only shapes their rows into one list. Ownership
 * stays where it is — the Jobs panel observes and offers each owner's own
 * actions, never signals a process itself.
 *
 * A run both the queue and the mesh runner know (a guided solve dispatched
 * through the mesh runner) carries the same execution-receipt request id on
 * both sides: dedupeKey is that id, the queue row wins (it knows its study),
 * and the mesh twin is dropped.
 */

export type RunSource = "queue" | "mesh";
export type RunAction = "cancel" | "stop" | "review";

export interface MergedRun {
  source: RunSource;
  /** Row identity within its source (run id for queue, record id for mesh). */
  id: string;
  label: string;
  state: string;
  active: boolean;
  detail?: string;
  startedAt?: number;
  /** Execution-receipt request id shared with the other owner, for dedupe. */
  dedupeKey?: string;
  studyId?: string;
  runId?: string;
  /** Queue solve task id while cancellable. */
  taskId?: string;
  meshRunId?: string;
  actions: RunAction[];
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

const QUEUE_ACTIVE_TASK = new Set(["waiting", "dispatching", "running"]);
const QUEUE_ACTIVE_RUN = new Set(["waiting", "dispatching", "running"]);

/** Queue rows from a workflow snapshot's project (studies' runs + active solve tasks). */
export function queueRunsOf(project: unknown): MergedRun[] {
  if (!record(project) || !Array.isArray(project.studies)) return [];
  const tasks = record(project.queue) && Array.isArray(project.queue.tasks) ? project.queue.tasks.filter(record) : [];
  const solveByRun = new Map<string, Record<string, unknown>>();
  for (const t of tasks) {
    if (t.kind === "solve" && typeof t.runId === "string") solveByRun.set(t.runId, t);
  }
  const rows: MergedRun[] = [];
  const seenRuns = new Set<string>();
  for (const study of project.studies.filter(record)) {
    const studyId = str(study.id);
    const studyName = str(study.name) ?? studyId ?? "study";
    const runs = Array.isArray(study.runs) ? study.runs.filter(record) : [];
    for (const run of runs) {
      const runId = str(run.id);
      if (!runId) continue;
      seenRuns.add(runId);
      const task = solveByRun.get(runId);
      const receipt = record(run.receipt) ? run.receipt : undefined;
      const taskState = str(task?.state);
      const cancellable = !!task && typeof task.id === "string" && QUEUE_ACTIVE_TASK.has(taskState ?? "");
      rows.push({
        source: "queue",
        id: runId,
        label: `${studyName} · ${runId.slice(0, 8)}`,
        state: str(run.state) ?? taskState ?? "unknown",
        active: QUEUE_ACTIVE_RUN.has(str(run.state) ?? "") || QUEUE_ACTIVE_TASK.has(taskState ?? ""),
        ...(typeof run.startedAt === "number" ? { startedAt: run.startedAt } : {}),
        dedupeKey: str(receipt?.requestId) ?? str((record(task?.receipt) ? task!.receipt as Record<string, unknown> : undefined)?.requestId),
        studyId,
        runId,
        ...(cancellable ? { taskId: task!.id as string, actions: ["cancel", "review"] } : { actions: ["review"] }),
      });
    }
  }
  // Active solve tasks whose run record is not persisted yet still belong on
  // the surface (a dispatched solve the receipt has not landed for).
  for (const task of tasks) {
    if (task.kind !== "solve" || typeof task.runId !== "string" || seenRuns.has(task.runId)) continue;
    if (!QUEUE_ACTIVE_TASK.has(str(task.state) ?? "")) continue;
    const study = project.studies.filter(record).find((s) => s.id === task.studyId);
    rows.push({
      source: "queue",
      id: task.runId,
      label: `${str(study?.name) ?? "study"} · ${task.runId.slice(0, 8)}`,
      state: str(task.state) ?? "unknown",
      active: true,
      dedupeKey: str((record(task.receipt) ? task.receipt as Record<string, unknown> : undefined)?.requestId),
      studyId: str(task.studyId),
      runId: task.runId,
      taskId: str(task.id),
      actions: ["cancel", "review"],
    });
  }
  return rows;
}

export interface MeshRunLike {
  id: string;
  status: string;
  stem?: string;
  startedAt?: number;
  requestId?: string;
  message?: string;
}

const MESH_ACTIVE = new Set(["starting", "running", "detached"]);

/** Mesh RunManager rows (structural subset of its RunRecord). */
export function meshRunsOf(records: readonly MeshRunLike[]): MergedRun[] {
  return records.map((r) => {
    const active = MESH_ACTIVE.has(r.status);
    return {
      source: "mesh" as const,
      id: r.id,
      label: r.stem ? `${r.stem} · ${r.id.slice(0, 8)}` : r.id,
      state: r.status,
      active,
      ...(r.message ? { detail: r.message } : {}),
      ...(typeof r.startedAt === "number" ? { startedAt: r.startedAt } : {}),
      dedupeKey: r.requestId,
      meshRunId: r.id,
      actions: active ? ["stop"] : [],
    };
  });
}

/** Merge with receipt-id dedupe (queue wins), active first, newest first. */
export function mergeRuns(queue: readonly MergedRun[], mesh: readonly MergedRun[]): MergedRun[] {
  const claimed = new Set(queue.map((r) => r.dedupeKey).filter((k): k is string => !!k));
  const merged = [...queue, ...mesh.filter((r) => !(r.dedupeKey && claimed.has(r.dedupeKey)))];
  return merged.sort((a, b) =>
    Number(b.active) - Number(a.active)
    || (b.startedAt ?? 0) - (a.startedAt ?? 0)
    || a.label.localeCompare(b.label));
}

/** Active MCP jobs + active merged runs (the shell badge counts all three). */
export function countActiveRuns(runs: readonly MergedRun[], mcpActive: number): number {
  return mcpActive + runs.filter((r) => r.active).length;
}
