/**
 * Disk and memory budgets for queued solves (roadmap item "Disk and
 * peak-memory preflight, and measured peak memory in run receipts").
 *
 * Two halves. Before a run, the plan preview estimates the output volume —
 * frames from the case's output cadence and time span, times the bytes of one
 * frame measured from the study's latest run or, failing that, from the
 * attached mesh file — and compares it with the free space in the project
 * folder: a warning above half, a refusal above nine tenths, both stated with
 * the numbers. During a local solve, the caller samples the solver's process
 * tree and records the running peak resident set; `mergePeakResources` is what
 * lands it on the receipt, so the review carries it. Remote (ssh), Docker and
 * scheduler runs record *unavailable* with the reason rather than a number.
 *
 * Pure and Electron-free: no `node:*` (free space is measured by the caller),
 * no CAD imports. Tests import this directly.
 */
import { formatRssBytes } from './runOutputCore';

export interface FramePlan {
  frames: number;
  /** How the cadence was read, for the preview's stated assumptions. */
  controlNote: string;
}

export type FramePlanResult = FramePlan | { unavailable: string };

/** Hard display cap: the fraction check does the talking, not a frame counter. */
const MAX_FRAMES = 1_000_000;

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Frames one temporal process writes over a time span. `solverType` naming a
 * stationary or eigenvalue analysis writes a single frame; otherwise the span
 * needs a positive time step. `step` control writes every `interval`-th step;
 * `time` control writes every `interval` time units.
 */
function framesForSpan(problem: Record<string, unknown>, controlType: 'step' | 'time', interval: number, label: string): FramePlanResult {
  const solverType = typeof problem.solverType === 'string' ? problem.solverType : '';
  if (/static|stationar|eigen|buckling/i.test(solverType)) {
    return { frames: 1, controlNote: `${label} is a stationary analysis (one frame).` };
  }
  const start = problem.startTime === undefined ? 0 : problem.startTime;
  const end = problem.endTime, step = problem.timeStep;
  if (!finite(start) || !finite(end)) return { unavailable: `${label} declares no numeric end time.` };
  if (end < start) return { unavailable: `${label}'s end time is before its start time.` };
  if (!finite(step) || step <= 0) return { unavailable: `${label} declares no positive time step.` };
  const span = end - start;
  if (span <= 0) return { frames: 1, controlNote: `${label} spans zero time (one frame).` };
  if (!finite(interval) || interval <= 0) return { unavailable: `${label} declares no positive output interval.` };
  const steps = Math.ceil(span / step);
  const frames = controlType === 'step' ? Math.ceil(steps / interval) : Math.ceil(span / interval);
  const capped = Math.min(frames, MAX_FRAMES);
  return {
    frames: Math.max(1, capped),
    controlNote: `${label}: ${span} s / ${step} s → ${steps} step(s), output every ${interval} ${controlType === 'step' ? 'step(s)' : 's'} → ${capped} frame(s)${capped < frames ? ` (capped at ${MAX_FRAMES} for the estimate)` : ''}.`,
  };
}

/** The case's own vtk output cadence (the generated `vtk_output_process`). */
function framesFromOutput(state: Record<string, unknown>): FramePlanResult {
  const output = state.output;
  if (!record(output)) return { unavailable: 'The case declares no output settings.' };
  const controlType = output.controlType === 'time' ? 'time' : 'step';
  const interval = output.interval;
  const problem = record(state.values) && record(state.values.problem) ? state.values.problem : {};
  return framesForSpan(problem, controlType, finite(interval) ? interval : NaN, 'The vtk output');
}

/** The largest frame plan among the case's explicitly configured output processes. */
function framesFromOutputProcesses(state: Record<string, unknown>, problem: Record<string, unknown>): FramePlanResult {
  const raw = state.outputProcesses;
  if (!record(raw)) return { unavailable: 'The case declares explicit output processes that could not be read.' };
  // Accept both the generated `output_processes` groups and a bare list.
  const groups = record(raw.output_processes) ? Object.values(raw.output_processes) : [raw];
  const entries: { module: string; controlType: 'step' | 'time'; interval: number }[] = [];
  for (const group of groups) {
    const list = Array.isArray(group) ? group : record(group) ? Object.values(group) : [];
    for (const entry of list) {
      if (!record(entry)) continue;
      const parameters = record(entry.Parameters) ? entry.Parameters : {};
      const control = parameters.output_control_type;
      const interval = parameters.output_interval;
      if (!finite(interval) || interval <= 0) continue;
      entries.push({
        module: typeof entry.python_module === 'string' ? entry.python_module : 'unknown process',
        controlType: control === 'time' ? 'time' : 'step',
        interval,
      });
    }
  }
  if (!entries.length) return { unavailable: 'The explicit output processes declare no numeric output interval.' };
  let best: FramePlanResult | undefined;
  let bestFrames = -1;
  const notes: string[] = [];
  for (const entry of entries) {
    const plan = framesForSpan(problem, entry.controlType, entry.interval, entry.module);
    if ('unavailable' in plan) { notes.push(`${entry.module}: ${plan.unavailable}`); continue; }
    if (plan.frames > bestFrames) {
      bestFrames = plan.frames;
      best = { frames: plan.frames, controlNote: `${plan.controlNote}${notes.length ? ` Earlier: ${notes.join(' ')}` : ''}` };
    }
  }
  return best ?? { unavailable: `The explicit output processes could not be counted: ${notes.join(' ')}` };
}

/**
 * The frame plan behind the estimate: per-stage sums for a multi-stage case
 * (each stage's own cadence and time span), the case's explicit output
 * processes when set, otherwise the case's vtk cadence.
 */
export function countFrames(caseState: unknown): FramePlanResult {
  if (!record(caseState)) return { unavailable: 'The case settings are not an object.' };
  const problemtypeId = typeof caseState.problemtypeId === 'string' ? caseState.problemtypeId : 'structural';
  const stages = Array.isArray(caseState.stages) ? caseState.stages : undefined;
  if (stages?.length) {
    let total = 0;
    const notes: string[] = [];
    for (let index = 0; index < stages.length; index++) {
      const stage = stages[index];
      if (!record(stage)) return { unavailable: `Stage ${index + 1} of the multi-stage case is malformed.` };
      const overlayProblem = stageProblem(problemtypeId, stage, caseState);
      const output = record(stage.output) ? stage.output : undefined;
      const controlType = output && output.controlType === 'time' ? 'time' : 'step';
      const interval = output && finite(output.interval) ? output.interval : (record(caseState.output) ? caseState.output.interval : NaN);
      const plan = framesForSpan(overlayProblem, controlType, finite(interval) ? interval : NaN, `Stage ${index + 1}`);
      if ('unavailable' in plan) return plan;
      total += plan.frames;
      notes.push(plan.controlNote);
    }
    return { frames: Math.min(total, MAX_FRAMES), controlNote: `Multi-stage case: ${notes.join(' ')}` };
  }
  if (caseState.outputProcesses !== undefined) {
    const problem = record(caseState.values) && record(caseState.values.problem) ? caseState.values.problem : {};
    return framesFromOutputProcesses(caseState, problem);
  }
  return framesFromOutput(caseState);
}

/** A stage's problem overlay without importing the mesh module's multistage glue. */
function stageProblem(problemtypeId: string, stage: Record<string, unknown>, caseState: Record<string, unknown>): Record<string, unknown> {
  const values = record(caseState.values) ? caseState.values : {};
  const overlay: Record<string, unknown> = { ...(record(values.problem) ? values.problem : {}) };
  // The stage's own solver/analysis/time fields, the same names `stageChoices`
  // maps for every supported problemtype; unknown keys are simply absent.
  for (const key of ['solverType', 'analysisType', 'timeStep', 'timeStepMode', 'schemeType']) {
    if (stage[key] !== undefined) overlay[key] = stage[key];
  }
  if (stage.startTime !== undefined) overlay.startTime = stage.startTime;
  if (stage.endTime !== undefined) overlay.endTime = stage.endTime;
  void problemtypeId;
  return overlay;
}

export interface FrameBytes {
  bytesPerFrame: number;
  basis: 'previous-run' | 'mesh';
  note: string;
}

/** Measured per-frame size from a previous run of the same study. */
export function frameBytesFromRun(totalResultBytes: number, plannedFrames: number): FrameBytes | undefined {
  if (!Number.isFinite(totalResultBytes) || totalResultBytes <= 0) return undefined;
  const frames = Math.max(1, Math.floor(plannedFrames));
  return {
    bytesPerFrame: totalResultBytes / frames,
    basis: 'previous-run',
    note: `the latest run wrote ${formatRssBytes(totalResultBytes)} of results, divided by the planned ${frames} frame(s)`,
  };
}

/** Measured per-frame size from the attached mesh file (a stated floor, not a calibration). */
export function frameBytesFromMesh(meshBytes: number): FrameBytes | undefined {
  if (!Number.isFinite(meshBytes) || meshBytes <= 0) return undefined;
  return {
    bytesPerFrame: meshBytes,
    basis: 'mesh',
    note: `one frame is taken as the attached mesh file's size (${formatRssBytes(meshBytes)}); a frame with result fields is typically larger`,
  };
}

export type DiskEstimate =
  | {
      available: true;
      frames: number;
      bytesPerFrame: number;
      totalBytes: number;
      freeBytes: number;
      /** totalBytes / freeBytes, the number the thresholds read. */
      fraction: number;
      basis: 'previous-run' | 'mesh';
      notes: string[];
    }
  | { available: false; reason: string };

/**
 * Combines the frame plan, the per-frame measurement and the measured free
 * space into one estimate. Every unavailability is stated with its reason —
 * the estimate never guesses.
 */
export function estimateDisk(
  frames: FramePlanResult,
  bytes: FrameBytes | undefined,
  freeBytes: number | undefined,
): DiskEstimate {
  if ('unavailable' in frames) return { available: false, reason: frames.unavailable };
  if (!bytes) return { available: false, reason: 'no previous run and no attached mesh to measure a frame size from' };
  if (freeBytes === undefined || !Number.isFinite(freeBytes) || freeBytes < 0) {
    return { available: false, reason: 'free disk space could not be measured on this platform' };
  }
  const totalBytes = Math.ceil(bytes.bytesPerFrame * frames.frames);
  return {
    available: true,
    frames: frames.frames,
    bytesPerFrame: bytes.bytesPerFrame,
    totalBytes,
    freeBytes,
    fraction: freeBytes > 0 ? totalBytes / freeBytes : Number.POSITIVE_INFINITY,
    basis: bytes.basis,
    notes: [frames.controlNote, bytes.note],
  };
}

/** The warning the preview shows above half of the free space. */
export function budgetWarning(estimate: Extract<DiskEstimate, { available: true }>): string | undefined {
  if (estimate.fraction <= 0.5) return undefined;
  return `The estimated output (${formatRssBytes(estimate.totalBytes)} across ${estimate.frames} frame(s)) is above half of the ${formatRssBytes(estimate.freeBytes)} free in the project folder; watch disk during the run.`;
}

/** Above nine tenths the preview refuses, stating both numbers. */
export function budgetRefusal(estimate: Extract<DiskEstimate, { available: true }>): string | undefined {
  if (estimate.fraction <= 0.9) return undefined;
  return `The estimated output (${formatRssBytes(estimate.totalBytes)} across ${estimate.frames} frame(s)) exceeds nine tenths of the ${formatRssBytes(estimate.freeBytes)} free in the project folder. Free space or reduce the frame plan before running.`;
}

/** One preview-summary line; unavailable estimates are stated, never dropped. */
export function budgetSummary(estimate: DiskEstimate): string {
  if (!estimate.available) return `Output estimate unavailable: ${estimate.reason}.`;
  return `Output estimate: about ${formatRssBytes(estimate.totalBytes)} across ${estimate.frames} frame(s) (${formatRssBytes(estimate.bytesPerFrame)}/frame, ${estimate.basis === 'previous-run' ? 'measured from the latest run' : 'measured from the mesh'}); ${formatRssBytes(estimate.freeBytes)} free.`;
}

/**
 * Records the measured peak resident set on a receipt's resources without
 * fabricating a thread count: an existing resources block gains the peak; a
 * block is created only when the plan froze a verified thread count. Returns
 * undefined when there is no honest base — the caller then records nothing.
 */
export function mergePeakResources(
  resources: { requestedThreads: number; effectiveThreads?: number } | undefined,
  peakRssBytes: number,
  threadsArg: unknown,
): { requestedThreads: number; effectiveThreads?: number; peakRssBytes: number } | undefined {
  if (!Number.isFinite(peakRssBytes) || peakRssBytes < 0) return undefined;
  if (resources && Number.isSafeInteger(resources.requestedThreads) && resources.requestedThreads > 0) {
    return { ...resources, peakRssBytes: Math.round(peakRssBytes) };
  }
  if (typeof threadsArg === 'number' && Number.isSafeInteger(threadsArg) && threadsArg > 0) {
    return { requestedThreads: threadsArg, peakRssBytes: Math.round(peakRssBytes) };
  }
  return undefined;
}

export { formatRssBytes };
