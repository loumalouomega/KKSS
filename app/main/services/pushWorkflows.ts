/**
 * Workflow-state pushing (roadmap item 36 seam from index.ts): mirror the
 * queue snapshot into the Output panel's Progress tab + OS notices, and
 * push snapshot/checklist/study-panel state to Home. Pure orchestration
 * with every effect injected; `runOutputCore.syncQueueProgress` and
 * `osNotifyCore.planNotice` stay the pure cores underneath.
 */
import type { HomeToWebview } from "../ipc";
import { planNotice, type Notice } from "./osNotifyCore";
import { nextStepContext, type NextStepContext } from "./workflows/checklist";

/** One queue task as the snapshot carries it (the notice core reads id+state). */
export interface QueueTaskLike {
  id: string;
  state: string;
  studyId?: string;
  kind?: string;
  error?: string;
}

/** The queue tasks a workflow snapshot carries (structural read of the snapshot). */
export function queueTasksOf(snapshot: unknown): QueueTaskLike[] {
  const project = (snapshot as { project?: { queue?: { tasks?: QueueTaskLike[] } } } | null)?.project;
  return project?.queue?.tasks ?? [];
}

/** Effects of mirroring queue progress, injected. */
export interface MirrorQueueProgressDeps {
  syncProgress: (snapshot: unknown) => void;
  previousStates: () => ReadonlyMap<string, string>;
  rememberStates: (tasks: readonly QueueTaskLike[]) => void;
  osNotify: (notice: Notice) => void;
}

/**
 * Mirror one workflow snapshot into the Progress tab and plan notices
 * (extracted from index.ts's mirrorQueueProgress): sync active tasks,
 * diff task states against the previous snapshot for settled-plan
 * notices, remember the new states either way.
 */
export function runMirrorQueueProgress(deps: MirrorQueueProgressDeps, snapshot: unknown): void {
  deps.syncProgress(snapshot);
  const tasks = queueTasksOf(snapshot);
  const notice = planNotice(deps.previousStates(), tasks);
  deps.rememberStates(tasks);
  if (notice) deps.osNotify(notice);
}

/** Effects of pushing workflow state, injected. */
export interface PushWorkflowsDeps {
  snapshotWorkflows: () => Promise<unknown>;
  sendHome: (message: HomeToWebview) => void;
  mirrorProgress: (snapshot: unknown) => void;
  refreshRuns: () => void;
  activeNextStep: () => Promise<unknown>;
  setActiveNextStep: (ctx: NextStepContext | undefined) => void;
  updateStudyPanel: (snapshot: unknown, checklist: unknown) => void;
}

/**
 * Push the workflow snapshot to Home + study panel (extracted from
 * index.ts's pushWorkflows): a snapshot failure answers on the error
 * channel and still refreshes the checklist path; a checklist failure
 * clears the cached next-step context without sending. The study panel
 * mirrors the same snapshot so a reopened panel is never stale.
 */
export async function runPushWorkflows(deps: PushWorkflowsDeps): Promise<void> {
  let snapshot: unknown;
  try {
    snapshot = await deps.snapshotWorkflows();
    deps.sendHome({ type: "workflowState", value: snapshot });
    deps.mirrorProgress(snapshot);
    deps.refreshRuns();
  } catch (error) {
    deps.sendHome({ type: "workflowError", message: String(error) });
  }
  let checklist: unknown = null;
  try {
    checklist = (await deps.activeNextStep()) ?? null;
    deps.setActiveNextStep(checklist ? nextStepContext(checklist as Parameters<typeof nextStepContext>[0]) : undefined);
    deps.sendHome({ type: "nextStep", value: checklist });
  } catch {
    deps.setActiveNextStep(undefined);
  }
  deps.updateStudyPanel(snapshot, checklist);
}
