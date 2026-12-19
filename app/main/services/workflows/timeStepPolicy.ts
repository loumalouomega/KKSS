/**
 * Time-step selection and cutback policy over explicit solver feedback (pure,
 * Electron-free).
 *
 * Plans each next step from explicit bounds and criteria: user/bound caps,
 * an optional temporal-accuracy cap, a Courant stability limit
 * (`maxCourant × elementSize / waveSpeed`), a nonlinear-iteration cap after an
 * accepted step exceeded target iterations, and required landings on load
 * discontinuities, output times and the end time. Every proposal lists all
 * candidates with their kind (`stability`, `accuracy`, `bound`) and names the
 * constraint that selected the step, distinguishing stability limits from
 * temporal accuracy. Sequential solver feedback (accepted/rejected, iterations,
 * optional state) drives acceptance, cutback with rollback to the last accepted
 * time/state, retry-limit stopping and optional step growth; rejected attempts
 * stay in the history. Without feedback it returns a deterministic accepted
 * plan; with feedback shorter than the plan it stops awaiting the next result.
 * Nothing runs a solver or writes.
 */
import type { AppTool } from "../chat/appTools";
import type { Json } from "./contracts";

export type ConstraintKind = "stability" | "accuracy" | "bound";
export interface TimeStepPolicyOptions {
  startTime?: number;
  endTime: number;
  initialTimeStep: number;
  minTimeStep?: number;
  maxTimeStep?: number;
  accuracyTimeStep?: number;
  outputTimes?: number[];
  discontinuities?: Array<{ time: number; label?: string }>;
  cfl?: { waveSpeed: number; elementSize: number; maxCourant: number };
  nonlinear?: { targetIterations: number };
  cutbackFactor?: number;
  growthFactor?: number;
  retryLimit?: number;
  initialState?: Json;
  feedback?: Array<{ accepted: boolean; iterations?: number; state?: Json }>;
  maxAttempts?: number;
}
export interface StepConstraint {
  name: "step-size" | "accuracy-max" | "max-step" | "cfl-stability" | "nonlinear-iterations" | "load-discontinuity" | "output-event" | "end-time";
  kind: ConstraintKind;
  value: number;
  selected: boolean;
  targetTime?: number;
  label?: string;
  description: string;
}
export interface AcceptedStep {
  index: number;
  fromTime: number;
  toTime: number;
  dt: number;
  selectedBy: { name: StepConstraint["name"]; kind: ConstraintKind; value: number };
  tiedConstraints: string[];
  iterations: number | null;
  state: Json | null;
  nextDt: number | null;
  nonlinearCutbackApplied: boolean;
}
export interface TimestepAttempt {
  index: number;
  fromTime: number;
  proposedDt: number;
  toTime: number;
  constraints: StepConstraint[];
  selectedBy: { name: StepConstraint["name"]; kind: ConstraintKind; value: number };
  tiedConstraints: string[];
  outcome: "accepted" | "rejected" | "pending";
  iterations: number | null;
  state: Json | null;
  rolledBack: boolean;
  rollbackTo: { time: number; state: Json | null } | null;
  nextDt: number | null;
  nonlinearCutbackApplied: boolean;
  reason?: string;
}
export interface TimeStepPolicyReport {
  version: 1;
  status: "completed" | "stopped-retry-limit" | "stopped-min-time-step" | "awaiting-feedback" | "max-attempts";
  statusReason?: string;
  settings: {
    startTime: number;
    endTime: number;
    initialTimeStep: number;
    minTimeStep: number;
    maxTimeStep: number | null;
    accuracyTimeStep: number | null;
    cflTimeStep: number | null;
    cutbackFactor: number;
    growthFactor: number;
    retryLimit: number;
    nonlinearTargetIterations: number | null;
    outputTimes: number[];
    discontinuities: Array<{ time: number; label: string | null }>;
  };
  acceptedSteps: AcceptedStep[];
  attempts: TimestepAttempt[];
  lastAccepted: { time: number; state: Json | null; acceptedStepCount: number };
  outputTimes: Array<{ time: number; reached: boolean }>;
  discontinuities: Array<{ time: number; label: string | null; hit: boolean }>;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const round = (value: number): number => Number(value.toPrecision(12));

const PRIORITY: Record<StepConstraint["name"], number> = {
  "load-discontinuity": 0,
  "output-event": 1,
  "end-time": 2,
  "nonlinear-iterations": 3,
  "cfl-stability": 4,
  "accuracy-max": 5,
  "max-step": 6,
  "step-size": 7,
};

function parseJsonState(raw: unknown, name: string): Json | undefined {
  if (raw === undefined) return undefined;
  const visit = (value: unknown, path: string, depth: number): Json => {
    if (depth > 60) throw new Error(`${path} is nested too deeply.`);
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error(`${path} contains a non-finite number.`);
      return value;
    }
    if (Array.isArray(value)) return value.map((item, index) => visit(item, `${path}[${index}]`, depth + 1));
    if (value && typeof value === "object") {
      const out: Record<string, Json> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = visit(item, `${path}.${key}`, depth + 1);
      return out;
    }
    throw new Error(`${path} must contain only JSON values.`);
  };
  return visit(raw, name, 0);
}

function within(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance;
}

export function planTimeSteps(options: TimeStepPolicyOptions): TimeStepPolicyReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Time-step policy arguments must be an object.");
  const startTime = options.startTime ?? 0;
  if (!finite(startTime)) throw new Error("startTime must be a finite number when given.");
  if (!positive(options.endTime)) throw new Error("endTime must be a positive finite number.");
  if (!(options.endTime > startTime)) throw new Error("endTime must be greater than startTime.");
  if (!positive(options.initialTimeStep)) throw new Error("initialTimeStep must be a positive finite number.");
  if (options.initialTimeStep > options.endTime - startTime + 1e-15) {
    // A too-large initial step is capped by the end-time constraint; only reject non-positive values.
  }
  const defaultMin = options.initialTimeStep * 1e-9;
  const minTimeStep = options.minTimeStep === undefined ? defaultMin : options.minTimeStep;
  if (!positive(minTimeStep)) throw new Error("minTimeStep must be a positive finite number when given.");
  if (options.maxTimeStep !== undefined && !positive(options.maxTimeStep)) throw new Error("maxTimeStep must be a positive finite number when given.");
  if (options.maxTimeStep !== undefined && options.maxTimeStep < minTimeStep) throw new Error("maxTimeStep must not be less than minTimeStep.");
  if (options.accuracyTimeStep !== undefined && !positive(options.accuracyTimeStep)) throw new Error("accuracyTimeStep must be a positive finite number when given.");
  const cutbackFactor = options.cutbackFactor ?? 0.5;
  const growthFactor = options.growthFactor ?? 1;
  const retryLimit = options.retryLimit ?? 5;
  if (!finite(cutbackFactor) || !(cutbackFactor > 0 && cutbackFactor < 1)) throw new Error("cutbackFactor must be in (0, 1).");
  if (!finite(growthFactor) || growthFactor < 1) throw new Error("growthFactor must be >= 1.");
  if (!finite(retryLimit) || !Number.isInteger(retryLimit) || retryLimit < 1) throw new Error("retryLimit must be a positive integer.");
  const maxAttempts = options.maxAttempts ?? 10000;
  if (!finite(maxAttempts) || !Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error("maxAttempts must be a positive integer.");
  const tolerance = 1e-12 * Math.max(1, Math.abs(startTime), Math.abs(options.endTime));

  let cflTimeStep: number | null = null;
  if (options.cfl !== undefined) {
    if (!options.cfl || typeof options.cfl !== "object" || Array.isArray(options.cfl)) throw new Error("cfl must be an object {waveSpeed, elementSize, maxCourant} when given.");
    const c = options.cfl as unknown as Record<string, unknown>;
    if (!positive(c.waveSpeed)) throw new Error("cfl.waveSpeed must be a positive finite number.");
    if (!positive(c.elementSize)) throw new Error("cfl.elementSize must be a positive finite number.");
    if (!positive(c.maxCourant)) throw new Error("cfl.maxCourant must be a positive finite number.");
    cflTimeStep = (c.maxCourant as number) * (c.elementSize as number) / (c.waveSpeed as number);
  }
  let nonlinearTarget: number | null = null;
  if (options.nonlinear !== undefined) {
    if (!options.nonlinear || typeof options.nonlinear !== "object" || Array.isArray(options.nonlinear)) throw new Error("nonlinear must be an object {targetIterations} when given.");
    const target = (options.nonlinear as unknown as Record<string, unknown>).targetIterations;
    if (!finite(target) || !Number.isInteger(target) || target < 1) throw new Error("nonlinear.targetIterations must be a positive integer.");
    nonlinearTarget = target as number;
  }

  const parseTimes = (raw: unknown, name: string, allowEnd: boolean): number[] => {
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) throw new Error(`${name} must be an array when given.`);
    if (raw.length > 10000) throw new Error(`${name} is limited to 10000 entries.`);
    const seen = new Set<number>();
    const times = raw.map((value, index) => {
      if (!finite(value)) throw new Error(`${name}[${index}] must be a finite number.`);
      if (!(value > startTime) || (allowEnd ? value > options.endTime : value >= options.endTime)) throw new Error(`${name}[${index}] must be inside (startTime, endTime${allowEnd ? "]" : ")"}).`);
      if (seen.has(value)) throw new Error(`${name} repeats time ${value}.`);
      seen.add(value);
      return value as number;
    }).sort((a, b) => a - b);
    return times;
  };
  const outputTimes = parseTimes(options.outputTimes, "outputTimes", true);
  let discontinuities: Array<{ time: number; label: string | null }> = [];
  if (options.discontinuities !== undefined) {
    if (!Array.isArray(options.discontinuities)) throw new Error("discontinuities must be an array when given.");
    if (options.discontinuities.length > 10000) throw new Error("discontinuities is limited to 10000 entries.");
    const seen = new Set<number>();
    discontinuities = options.discontinuities.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`discontinuities[${index}] must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      if (!finite(row.time)) throw new Error(`discontinuities[${index}].time must be a finite number.`);
      if (!(row.time > startTime) || row.time > options.endTime) throw new Error(`discontinuities[${index}].time must be inside (startTime, endTime].`);
      if (seen.has(row.time as number)) throw new Error(`discontinuities repeats time ${row.time}.`);
      seen.add(row.time as number);
      const label = row.label === undefined ? null : typeof row.label === "string" && row.label.trim() ? row.label.trim().slice(0, 160) : (() => { throw new Error(`discontinuities[${index}].label must be a non-empty string when given.`); })();
      return { time: row.time as number, label };
    }).sort((a, b) => a.time - b.time);
  }

  const initialState = parseJsonState(options.initialState, "initialState") ?? null;
  let feedback: Array<{ accepted: boolean; iterations?: number; state?: Json }> | undefined;
  if (options.feedback !== undefined) {
    if (!Array.isArray(options.feedback)) throw new Error("feedback must be an array when given.");
    if (options.feedback.length > 200000) throw new Error("feedback is limited to 200000 entries.");
    feedback = options.feedback.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`feedback[${index}] must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      if (typeof row.accepted !== "boolean") throw new Error(`feedback[${index}].accepted must be a boolean.`);
      if (row.iterations !== undefined && (!finite(row.iterations) || !Number.isInteger(row.iterations) || row.iterations < 0)) throw new Error(`feedback[${index}].iterations must be a non-negative integer when given.`);
      const state = parseJsonState(row.state, `feedback[${index}].state`);
      return {
        accepted: row.accepted,
        ...(row.iterations !== undefined ? { iterations: row.iterations as number } : {}),
        ...(state !== undefined ? { state } : {}),
      };
    });
  }

  let currentTime = startTime;
  let currentDt = options.initialTimeStep;
  let acceptedState: Json | null = initialState;
  let lastAcceptedDt: number | null = null;
  let lastAcceptedIterations: number | null = null;
  let previousAcceptedNonlinearCutback = false;
  let consecutiveRejected = 0;
  let feedbackIndex = 0;
  let status: TimeStepPolicyReport["status"] = "completed";
  let statusReason: string | undefined;
  const acceptedSteps: AcceptedStep[] = [];
  const attempts: TimestepAttempt[] = [];
  const findings: string[] = [];

  const buildProposal = (): { constraints: StepConstraint[]; selected: StepConstraint; tied: string[]; toTime: number } => {
    const raw: Array<Omit<StepConstraint, "selected">> = [
      { name: "step-size", kind: "accuracy", value: currentDt, description: "Current proposed step size (initial, grown or cut back)." },
    ];
    if (options.accuracyTimeStep !== undefined) {
      raw.push({ name: "accuracy-max", kind: "accuracy", value: options.accuracyTimeStep, description: "User temporal-accuracy maximum step." });
    }
    if (options.maxTimeStep !== undefined) {
      raw.push({ name: "max-step", kind: "bound", value: options.maxTimeStep, description: "User maximum time-step bound." });
    }
    if (cflTimeStep !== null) {
      raw.push({
        name: "cfl-stability", kind: "stability", value: cflTimeStep,
        description: `Courant stability limit maxCourant × elementSize / waveSpeed = ${options.cfl!.maxCourant} × ${options.cfl!.elementSize} / ${options.cfl!.waveSpeed}.`,
      });
    }
    if (nonlinearTarget !== null && previousAcceptedNonlinearCutback && lastAcceptedDt !== null) {
      raw.push({
        name: "nonlinear-iterations", kind: "stability", value: lastAcceptedDt * cutbackFactor,
        description: `Previous accepted step used > ${nonlinearTarget} nonlinear iterations; cap to previous dt × cutbackFactor.`,
      });
    }
    const remainingEnd = options.endTime - currentTime;
    if (remainingEnd > tolerance) raw.push({ name: "end-time", kind: "bound", value: remainingEnd, targetTime: options.endTime, description: "Remaining time to the declared end time." });
    for (const discontinuity of discontinuities) {
      const distance = discontinuity.time - currentTime;
      if (distance > tolerance) {
        raw.push({
          name: "load-discontinuity", kind: "accuracy", value: distance, targetTime: discontinuity.time,
          ...(discontinuity.label ? { label: discontinuity.label } : {}),
          description: `Land exactly on load discontinuity at t=${discontinuity.time}${discontinuity.label ? ` (${discontinuity.label})` : ""} so it is not stepped over.`,
        });
        break;
      }
    }
    for (const time of outputTimes) {
      const distance = time - currentTime;
      if (distance > tolerance) {
        raw.push({ name: "output-event", kind: "accuracy", value: distance, targetTime: time, description: `Land exactly on output time t=${time}.` });
        break;
      }
    }
    const sorted = [...raw].sort((a, b) => a.value - b.value || PRIORITY[a.name] - PRIORITY[b.name]);
    const bestValue = sorted[0].value;
    const tiedNames = sorted.filter(candidate => within(candidate.value, bestValue, tolerance)).map(candidate => candidate.name);
    const bestName = tiedNames[0] as StepConstraint["name"];
    const selectedRaw = sorted.find(candidate => candidate.name === bestName)!;
    const constraints: StepConstraint[] = raw.map(candidate => ({
      ...candidate, selected: candidate.name === bestName,
    }));
    const selected = constraints.find(candidate => candidate.selected)!;
    const toTime = selected.targetTime !== undefined
      ? selected.targetTime
      : Math.min(options.endTime, currentTime + selected.value);
    return { constraints, selected, tied: tiedNames, toTime };
  };

  while (currentTime < options.endTime - tolerance) {
    if (attempts.length >= maxAttempts) {
      status = "max-attempts";
      statusReason = `Stopped at the maxAttempts limit (${maxAttempts}); last accepted state is at t=${currentTime}.`;
      findings.push(statusReason);
      break;
    }
    const proposal = buildProposal();
    if (proposal.selected.value < minTimeStep - tolerance) {
      status = "stopped-min-time-step";
      statusReason = `Selected constraint ${proposal.selected.name} requires dt=${proposal.selected.value} below minTimeStep ${minTimeStep} at t=${currentTime}; stopped at the last accepted state.`;
      findings.push(statusReason);
      attempts.push({
        index: attempts.length + 1, fromTime: round(currentTime), proposedDt: round(proposal.selected.value), toTime: round(proposal.toTime),
        constraints: proposal.constraints,
        selectedBy: { name: proposal.selected.name, kind: proposal.selected.kind, value: round(proposal.selected.value) },
        tiedConstraints: proposal.tied, outcome: "pending", iterations: null, state: null,
        rolledBack: false, rollbackTo: null, nextDt: null, nonlinearCutbackApplied: false, reason: statusReason,
      });
      break;
    }
    const feedbackEntry = feedback === undefined ? undefined : feedback[feedbackIndex];
    if (feedback !== undefined && feedbackEntry === undefined) {
      status = "awaiting-feedback";
      statusReason = `Awaiting solver feedback for attempt ${attempts.length + 1} from t=${currentTime} to t=${proposal.toTime} (dt=${proposal.selected.value}).`;
      findings.push(statusReason);
      attempts.push({
        index: attempts.length + 1, fromTime: round(currentTime), proposedDt: round(proposal.selected.value), toTime: round(proposal.toTime),
        constraints: proposal.constraints,
        selectedBy: { name: proposal.selected.name, kind: proposal.selected.kind, value: round(proposal.selected.value) },
        tiedConstraints: proposal.tied, outcome: "pending", iterations: null, state: null,
        rolledBack: false, rollbackTo: null, nextDt: null, nonlinearCutbackApplied: false, reason: statusReason,
      });
      break;
    }
    const accepted = feedbackEntry ? feedbackEntry.accepted : true;
    const iterations = feedbackEntry?.iterations ?? null;
    if (accepted) {
      feedbackIndex++;
      const committedState = feedbackEntry?.state !== undefined ? feedbackEntry.state : acceptedState;
      const nextNonlinearCutback = nonlinearTarget !== null && iterations !== null && iterations > nonlinearTarget;
      const nextBaseRaw = proposal.selected.value * (nextNonlinearCutback ? cutbackFactor : growthFactor);
      const nextBase = Math.min(nextBaseRaw, options.maxTimeStep ?? Infinity);
      const attempt: TimestepAttempt = {
        index: attempts.length + 1, fromTime: round(currentTime), proposedDt: round(proposal.selected.value), toTime: round(proposal.toTime),
        constraints: proposal.constraints,
        selectedBy: { name: proposal.selected.name, kind: proposal.selected.kind, value: round(proposal.selected.value) },
        tiedConstraints: proposal.tied, outcome: "accepted", iterations, state: committedState,
        rolledBack: false, rollbackTo: null, nextDt: nextBase,
        nonlinearCutbackApplied: nextNonlinearCutback,
      };
      if (nextNonlinearCutback) findings.push(`Step at t=${round(currentTime)} used ${iterations} nonlinear iterations (> target ${nonlinearTarget}); next step capped to ${round(nextBase)}.`);
      attempts.push(attempt);
      acceptedSteps.push({
        index: acceptedSteps.length + 1, fromTime: round(currentTime), toTime: round(proposal.toTime), dt: round(proposal.selected.value),
        selectedBy: { name: proposal.selected.name, kind: proposal.selected.kind, value: round(proposal.selected.value) },
        tiedConstraints: proposal.tied, iterations, state: committedState, nextDt: round(nextBase),
        nonlinearCutbackApplied: nextNonlinearCutback,
      });
      const acceptedDt = proposal.selected.value;
      currentTime = proposal.toTime;
      acceptedState = committedState;
      lastAcceptedDt = acceptedDt;
      lastAcceptedIterations = iterations;
      previousAcceptedNonlinearCutback = nextNonlinearCutback;
      consecutiveRejected = 0;
      currentDt = nextBase;
      void lastAcceptedIterations;
    } else {
      feedbackIndex++;
      const proposedDt = proposal.selected.value;
      const cutbackDt = proposedDt * cutbackFactor;
      const attempt: TimestepAttempt = {
        index: attempts.length + 1, fromTime: round(currentTime), proposedDt: round(proposedDt), toTime: round(proposal.toTime),
        constraints: proposal.constraints,
        selectedBy: { name: proposal.selected.name, kind: proposal.selected.kind, value: round(proposedDt) },
        tiedConstraints: proposal.tied, outcome: "rejected", iterations, state: null,
        rolledBack: true, rollbackTo: { time: round(currentTime), state: acceptedState },
        nextDt: round(cutbackDt), nonlinearCutbackApplied: false,
      };
      attempts.push(attempt);
      consecutiveRejected++;
      findings.push(`Attempt ${attempt.index} from t=${round(currentTime)} (dt=${round(proposedDt)}) was rejected; rolled back to last accepted t=${round(currentTime)} and cut back dt to ${round(cutbackDt)}.`);
      if (consecutiveRejected >= retryLimit) {
        status = "stopped-retry-limit";
        statusReason = `Retry limit ${retryLimit} reached after ${consecutiveRejected} consecutive rejection(s); stopped at last accepted time ${round(currentTime)} and preserved state.`;
        findings.push(statusReason);
        break;
      }
      currentDt = cutbackDt;
    }
  }
  if (status === "completed" && currentTime >= options.endTime - tolerance) {
    findings.push(`Completed from t=${round(startTime)} to t=${round(options.endTime)} in ${acceptedSteps.length} accepted step(s).`);
  }
  const reachedTime = (time: number): boolean =>
    acceptedSteps.some(step => within(step.toTime, time, tolerance) || within(step.fromTime, time, tolerance));
  const outputResults = outputTimes.map(time => ({ time, reached: reachedTime(time) }));
  const discontinuityResults = discontinuities.map(item => ({ ...item, hit: reachedTime(item.time) }));
  for (const output of outputResults) {
    if (!output.reached && status !== "completed") findings.push(`Output time t=${output.time} was not reached before stopping (${status}).`);
  }
  for (const event of discontinuityResults) {
    if (!event.hit && status !== "completed") findings.push(`Load discontinuity at t=${event.time}${event.label ? ` (${event.label})` : ""} was not reached before stopping (${status}).`);
  }

  return {
    version: 1,
    status,
    ...(statusReason ? { statusReason } : {}),
    settings: {
      startTime, endTime: options.endTime, initialTimeStep: options.initialTimeStep,
      minTimeStep, maxTimeStep: options.maxTimeStep ?? null,
      accuracyTimeStep: options.accuracyTimeStep ?? null,
      cflTimeStep: cflTimeStep === null ? null : round(cflTimeStep),
      cutbackFactor, growthFactor, retryLimit,
      nonlinearTargetIterations: nonlinearTarget,
      outputTimes, discontinuities,
    },
    acceptedSteps,
    attempts,
    lastAccepted: { time: round(currentTime), state: acceptedState, acceptedStepCount: acceptedSteps.length },
    outputTimes: outputResults,
    discontinuities: discontinuityResults,
    findings: [...new Set(findings)],
    formula: "For each proposal, dt is the minimum of active candidates: step-size (current proposed dt), optional accuracy-max, max-step bound, Courant stability dt = maxCourant × elementSize / waveSpeed, nonlinear-iterations cap = previousAcceptedDt × cutbackFactor when previous accepted iterations > targetIterations, remaining time to the next load discontinuity, next output time, and remaining time to endTime. The selected constraint is the smallest candidate (ties broken discontinuities → output → end → nonlinear → Courant → accuracy → max-step → step-size). Time advances exactly to target times when a discontinuity/output/end constraint wins. A rejected feedback attempt rolls back to the last accepted time/state and multiplies the proposed dt by cutbackFactor; retryLimit stops after that many consecutive rejections at the last accepted state. On an accepted step next dt = accepted dt × growthFactor (or × cutbackFactor when nonlinear iterations exceed target), capped by max-time-step bound.",
    assumptions: [
      "The policy proposes steps and consumes caller-supplied sequential feedback {accepted, iterations?, state?}; without feedback every proposal is treated as accepted to return a deterministic plan, and feedback shorter than the plan stops with awaiting-feedback rather than guessing the solver result.",
      "A load discontinuity must be landed on exactly so a short pulse between output times is not stepped over; output times and end time are also landing constraints, and every active candidate is reported with its kind (`stability`, `accuracy` or `bound`) and selected flag.",
      "Courant stability uses the scalar waveSpeed × dt / elementSize <= maxCourant limit; nonlinear iteration robustness triggers a next-step cap when the accepted step's iterations exceed targetIterations, sharing cutbackFactor with rejection cutbacks.",
      "Rejected feedback does not advance time and its state is never adopted: the attempt records rolledBack=true and rollbackTo pointing at the last accepted time and preserved state; retryLimit counts consecutive rejections and stops immediately when reached.",
      "cutbackFactor is in (0,1), growthFactor >= 1, minTimeStep is a positive lower bound (default initialTimeStep × 1e-9); a proposal below minTimeStep stops with stopped-min-time-step instead of taking a too-small step, and growth is capped by maxTimeStep when given.",
      "Optional state values are JSON snapshots copied through the policy; accepted feedback updates lastAccepted.state, rejected feedback leaves it unchanged, and no solver state is interpreted.",
    ],
    exclusions: [
      "No time integrator, solver, adaptive nonlinear loop or file I/O is run; the policy is a deterministic planner over supplied criteria and feedback.",
      "No other stability or accuracy criteria (spectral radius, high-order error estimator, contact chatter, turbulence CFL variants) are computed, and waveSpeed/elementSize/targetIterations are caller-supplied scalars.",
      "Landing exactly on every discontinuity/output is enforced as temporal accuracy bookkeeping and may increase cost; the policy does not weigh that cost or choose a different event interpolation strategy.",
      "A step that hits an event uses that event's exact target time; acceptance of the resulting state remains the solver's feedback responsibility, and an unresolved retry limit preserves the last accepted state without inventing a recovery.",
      "Output/discontinuity hit flags report times reached by accepted steps within floating tolerance; times after an early stop are reported unreached with the stop status.",
    ],
  };
}

export function timeStepPolicyTool(): AppTool {
  return {
    name: "app__run_time_step_policy",
    description:
      "Read-only time-step selection and cutback policy planner: given start/end time, initialTimeStep, optional min/max/accuracy bounds, CFL {waveSpeed, elementSize, maxCourant}, nonlinear {targetIterations}, outputTimes and load discontinuities, each proposal reports all active constraints with kind (stability/accuracy/bound), selects the minimum and lands exactly on discontinuities/output/end times (so short pulses between outputs are not skipped). Consumes optional sequential solver feedback {accepted, iterations?, state?} to accept steps, grow dt, cap dt after exceeding target iterations, or cut back and roll back rejected attempts to the last accepted time/state; stops at retryLimit (stopped-retry-limit) preserving lastAccepted, at minTimeStep or awaiting missing feedback, and keeps full accepted/rejected attempt history, reached output/discontinuity lists and findings. Never runs a solver or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["endTime", "initialTimeStep"],
      properties: {
        startTime: { type: "number" },
        endTime: { type: "number", exclusiveMinimum: 0 },
        initialTimeStep: { type: "number", exclusiveMinimum: 0 },
        minTimeStep: { type: "number", exclusiveMinimum: 0 },
        maxTimeStep: { type: "number", exclusiveMinimum: 0 },
        accuracyTimeStep: { type: "number", exclusiveMinimum: 0 },
        outputTimes: { type: "array", maxItems: 10000, items: { type: "number" } },
        discontinuities: {
          type: "array", maxItems: 10000,
          items: {
            type: "object", additionalProperties: false, required: ["time"],
            properties: { time: { type: "number" }, label: { type: "string", minLength: 1 } },
          },
        },
        cfl: {
          type: "object", additionalProperties: false, required: ["waveSpeed", "elementSize", "maxCourant"],
          properties: {
            waveSpeed: { type: "number", exclusiveMinimum: 0 },
            elementSize: { type: "number", exclusiveMinimum: 0 },
            maxCourant: { type: "number", exclusiveMinimum: 0 },
          },
        },
        nonlinear: {
          type: "object", additionalProperties: false, required: ["targetIterations"],
          properties: { targetIterations: { type: "integer", minimum: 1 } },
        },
        cutbackFactor: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1 },
        growthFactor: { type: "number", minimum: 1 },
        retryLimit: { type: "integer", minimum: 1 },
        initialState: { description: "Optional JSON state snapshot initially accepted." },
        feedback: {
          type: "array", maxItems: 200000,
          items: {
            type: "object", additionalProperties: false, required: ["accepted"],
            properties: {
              accepted: { type: "boolean" },
              iterations: { type: "integer", minimum: 0 },
              state: { description: "Optional JSON state snapshot produced by an accepted attempt." },
            },
          },
        },
        maxAttempts: { type: "integer", minimum: 1 },
      },
    },
    invoke: async (args) => planTimeSteps(args as unknown as TimeStepPolicyOptions),
  };
}
