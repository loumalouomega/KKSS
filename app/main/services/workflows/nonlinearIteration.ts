/**
 * Nonlinear iteration inspector over explicit step/attempt/iteration traces
 * (pure, Electron-free).
 *
 * Aligns residual norms, solution increments, line-search factors, tangent
 * rebuilds and active contact counts by step, attempt and iteration; missing
 * optional fields stay null with availability flags. Every attempt — including
 * rejected or diverged attempts before a cutback — is preserved in the aligned
 * output, grouped by step and replayed in a flat cutback timeline with recovery
 * status. Residual traces are classified as decreasing, increasing,
 * oscillating, stagnating, diverging, flat or unavailable using explicit
 * tolerances; findings name each suspected pattern and note when a cutback
 * recovered while retaining the failed attempt. Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type AttemptOutcome = "converged" | "rejected" | "diverged" | "incomplete" | "unknown";
export type TracePattern = "decreasing" | "oscillating" | "stagnating" | "diverging" | "increasing" | "flat" | "unavailable";

export interface NonlinearIterationPoint {
  iteration: number;
  residual?: number;
  incrementNorm?: number;
  lineSearchFactor?: number;
  tangentRebuilt?: boolean;
  activeContactCount?: number;
}
export interface NonlinearAttemptInput {
  step: number;
  attempt: number;
  outcome?: AttemptOutcome;
  timeStep?: number;
  iterations: NonlinearIterationPoint[];
}
export interface NonlinearIterationOptions {
  attempts: NonlinearAttemptInput[];
  stagnationWindow?: number;
  stagnationTolerance?: number;
  oscillationTolerance?: number;
  divergenceFactor?: number;
}
export interface AlignedIterationRow {
  iteration: number;
  residual: number | null;
  incrementNorm: number | null;
  lineSearchFactor: number | null;
  tangentRebuilt: boolean | null;
  activeContactCount: number | null;
}
export interface AttemptDiagnostics {
  tracePattern: TracePattern;
  reason?: string;
  residualFirst: number | null;
  residualLast: number | null;
  residualMin: number | null;
  residualMax: number | null;
  residualLastOverFirst: number | null;
  significantReversals: number;
  lastWindowRelativeChange: number | null;
  tangentRebuildCount: number | null;
  lineSearchMin: number | null;
  lineSearchMax: number | null;
  activeContactMin: number | null;
  activeContactMax: number | null;
}
export interface AttemptSummary {
  step: number;
  attempt: number;
  outcome: AttemptOutcome;
  timeStep: number | null;
  iterationCount: number;
  iterations: AlignedIterationRow[];
  availableFields: {
    residual: boolean;
    incrementNorm: boolean;
    lineSearchFactor: boolean;
    tangentRebuilt: boolean;
    activeContactCount: boolean;
  };
  unavailableFields: string[];
  diagnostics: AttemptDiagnostics;
  preserved: true;
  findings: string[];
}
export interface StepSummary {
  step: number;
  attempts: number[];
  outcomes: AttemptOutcome[];
  acceptedAttempt: number | null;
  hasCutback: boolean;
  allAttemptsPreserved: true;
}
export interface CutbackRecord {
  step: number;
  fromAttempt: number;
  toAttempt: number;
  fromOutcome: AttemptOutcome;
  toOutcome: AttemptOutcome;
  recovered: boolean | null;
  failedAttemptPreserved: boolean;
  fromTracePattern: TracePattern;
  toTracePattern: TracePattern;
}
export interface ReplayEntry {
  step: number;
  attempt: number;
  outcome: AttemptOutcome;
  tracePattern: TracePattern;
  cutback: boolean;
  previousAttemptOutcome: AttemptOutcome | null;
  preserved: true;
}
export interface NonlinearIterationReport {
  version: 1;
  tolerances: { stagnationWindow: number; stagnationTolerance: number; oscillationTolerance: number; divergenceFactor: number };
  steps: StepSummary[];
  attempts: AttemptSummary[];
  cutbacks: CutbackRecord[];
  replay: ReplayEntry[];
  preservationCheck: { rejectedAttemptCount: number; rejectedAttemptsPreserved: boolean; acceptedAfterCutback: boolean };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const OUTCOMES: AttemptOutcome[] = ["converged", "rejected", "diverged", "incomplete", "unknown"];
const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;

function classifyAttempt(attempt: AttemptSummary, tolerances: { stagnationWindow: number; stagnationTolerance: number; oscillationTolerance: number; divergenceFactor: number }): AttemptDiagnostics {
  const points = attempt.iterations;
  const residuals = points.map(point => point.residual);
  const finiteResiduals = residuals.filter((value): value is number => value !== null);
  const residualsWithIndex = points
    .map((point, index) => ({ index, residual: point.residual }))
    .filter((entry): entry is { index: number; residual: number } => entry.residual !== null);
  const increments = points.map(point => point.incrementNorm).filter((value): value is number => value !== null);
  const lineSearch = points.map(point => point.lineSearchFactor).filter((value): value is number => value !== null);
  const contacts = points.map(point => point.activeContactCount).filter((value): value is number => value !== null);
  const tangentRebuilds = points.filter(point => point.tangentRebuilt === true).length;
  const first = finiteResiduals.length ? finiteResiduals[0] : null;
  const last = finiteResiduals.length ? finiteResiduals[finiteResiduals.length - 1] : null;
  const min = finiteResiduals.length ? Math.min(...finiteResiduals) : null;
  const max = finiteResiduals.length ? Math.max(...finiteResiduals) : null;
  const diagnostics: AttemptDiagnostics = {
    tracePattern: "unavailable",
    residualFirst: first === null ? null : round(first),
    residualLast: last === null ? null : round(last),
    residualMin: min === null ? null : round(min),
    residualMax: max === null ? null : round(max),
    residualLastOverFirst: first !== null && last !== null && first > 0 ? round(last / first) : null,
    significantReversals: 0,
    lastWindowRelativeChange: null,
    tangentRebuildCount: points.some(point => point.tangentRebuilt !== null) ? tangentRebuilds : null,
    lineSearchMin: lineSearch.length ? round(Math.min(...lineSearch)) : null,
    lineSearchMax: lineSearch.length ? round(Math.max(...lineSearch)) : null,
    activeContactMin: contacts.length ? Math.min(...contacts) : null,
    activeContactMax: contacts.length ? Math.max(...contacts) : null,
  };
  void increments;
  void residualsWithIndex;
  if (finiteResiduals.length < 2) {
    diagnostics.reason = finiteResiduals.length === 0
      ? "No residual values are available; the trace pattern cannot be classified."
      : "Fewer than two residual values are available; the trace pattern cannot be classified.";
    return diagnostics;
  }
  const relChanges: number[] = [];
  for (let i = 1; i < finiteResiduals.length; i++) {
    const previous = finiteResiduals[i - 1], current = finiteResiduals[i];
    const denominator = Math.max(Math.abs(previous), Math.abs(current), Number.MIN_VALUE);
    relChanges.push((current - previous) / denominator);
  }
  let reversals = 0;
  let lastSign = 0;
  for (const change of relChanges) {
    if (Math.abs(change) <= tolerances.oscillationTolerance) continue;
    const sign = change > 0 ? 1 : -1;
    if (lastSign !== 0 && sign !== lastSign) reversals++;
    lastSign = sign;
  }
  diagnostics.significantReversals = reversals;
  const windowSize = Math.min(tolerances.stagnationWindow, finiteResiduals.length);
  if (windowSize >= 2) {
    const windowStart = finiteResiduals[finiteResiduals.length - windowSize];
    const windowEnd = finiteResiduals[finiteResiduals.length - 1];
    const denominator = Math.max(Math.abs(windowStart), Math.abs(windowEnd), Number.MIN_VALUE);
    diagnostics.lastWindowRelativeChange = round(Math.abs(windowEnd - windowStart) / denominator);
  }
  if (tolerances.divergenceFactor > 0 && (first! > 0 ? Math.max(max! / first!, last! / first!) >= tolerances.divergenceFactor : false)) {
    diagnostics.tracePattern = "diverging";
    diagnostics.reason = `Residual grew by at least the divergence factor ${tolerances.divergenceFactor} relative to the first residual.`;
  } else if (reversals >= 2) {
    diagnostics.tracePattern = "oscillating";
    diagnostics.reason = `Residual direction reversed ${reversals} times with relative changes above ${tolerances.oscillationTolerance}.`;
  } else if (diagnostics.lastWindowRelativeChange !== null && diagnostics.lastWindowRelativeChange <= tolerances.stagnationTolerance) {
    diagnostics.tracePattern = "stagnating";
    diagnostics.reason = `Relative residual change over the last ${windowSize} residuals is ${diagnostics.lastWindowRelativeChange}, not above stagnation tolerance ${tolerances.stagnationTolerance}.`;
  } else if (last! < first! * (1 - tolerances.stagnationTolerance)) {
    diagnostics.tracePattern = "decreasing";
  } else if (last! > first! * (1 + tolerances.stagnationTolerance)) {
    diagnostics.tracePattern = "increasing";
  } else {
    diagnostics.tracePattern = "flat";
    diagnostics.reason = "Residual change is within the stagnation tolerance without a net decrease or increase.";
  }
  return diagnostics;
}

export function inspectNonlinearIterations(options: NonlinearIterationOptions): NonlinearIterationReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Nonlinear iteration arguments must be an object.");
  const stagnationWindow = options.stagnationWindow === undefined ? 3 : options.stagnationWindow;
  const stagnationTolerance = options.stagnationTolerance === undefined ? 0.02 : options.stagnationTolerance;
  const oscillationTolerance = options.oscillationTolerance === undefined ? 0.05 : options.oscillationTolerance;
  const divergenceFactor = options.divergenceFactor === undefined ? 10 : options.divergenceFactor;
  if (!finite(stagnationWindow) || !Number.isInteger(stagnationWindow) || stagnationWindow < 2) throw new Error("stagnationWindow must be an integer >= 2.");
  if (!nonNegative(stagnationTolerance) || stagnationTolerance >= 1) throw new Error("stagnationTolerance must be in [0, 1).");
  if (!nonNegative(oscillationTolerance) || oscillationTolerance >= 1) throw new Error("oscillationTolerance must be in [0, 1).");
  if (!positive(divergenceFactor) || divergenceFactor <= 1) throw new Error("divergenceFactor must be a finite number greater than 1.");
  if (!Array.isArray(options.attempts) || options.attempts.length < 1) throw new Error("attempts needs at least one attempt.");
  if (options.attempts.length > 2000) throw new Error("attempts is limited to 2000 entries.");
  const tolerances = { stagnationWindow, stagnationTolerance, oscillationTolerance, divergenceFactor };
  const seen = new Set<string>();
  const parsed = options.attempts.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`attempts[${index}] must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    if (!finite(row.step) || !Number.isInteger(row.step) || row.step < 1) throw new Error(`attempts[${index}].step must be a positive integer.`);
    if (!finite(row.attempt) || !Number.isInteger(row.attempt) || row.attempt < 1) throw new Error(`attempts[${index}].attempt must be a positive integer.`);
    const key = `${row.step}:${row.attempt}`;
    if (seen.has(key)) throw new Error(`Duplicate attempt step=${row.step} attempt=${row.attempt}.`);
    seen.add(key);
    const outcome = row.outcome === undefined ? "unknown" : row.outcome;
    if (!OUTCOMES.includes(outcome as AttemptOutcome)) throw new Error(`attempts[${index}].outcome must be one of ${OUTCOMES.join(", ")}.`);
    if (row.timeStep !== undefined && !positive(row.timeStep)) throw new Error(`attempts[${index}].timeStep must be a positive finite number when given.`);
    if (!Array.isArray(row.iterations) || row.iterations.length < 1) throw new Error(`attempts[${index}].iterations needs at least one iteration.`);
    if (row.iterations.length > 5000) throw new Error(`attempts[${index}].iterations is limited to 5000 entries.`);
    let previousIteration = -Infinity;
    const iterations = row.iterations.map((iterationItem: unknown, iterationIndex: number) => {
      if (!iterationItem || typeof iterationItem !== "object" || Array.isArray(iterationItem)) throw new Error(`attempts[${index}].iterations[${iterationIndex}] must be an object.`);
      const iter = iterationItem as Record<string, unknown>;
      if (!finite(iter.iteration) || !Number.isInteger(iter.iteration) || iter.iteration < 0) throw new Error(`attempts[${index}].iterations[${iterationIndex}].iteration must be a non-negative integer.`);
      if (!(iter.iteration > previousIteration)) throw new Error(`attempts[${index}].iterations iteration numbers must be strictly increasing.`);
      previousIteration = iter.iteration as number;
      if (iter.residual !== undefined && !nonNegative(iter.residual)) throw new Error(`attempts[${index}].iterations[${iterationIndex}].residual must be a non-negative finite number when given.`);
      if (iter.incrementNorm !== undefined && !nonNegative(iter.incrementNorm)) throw new Error(`attempts[${index}].iterations[${iterationIndex}].incrementNorm must be a non-negative finite number when given.`);
      if (iter.lineSearchFactor !== undefined && !positive(iter.lineSearchFactor)) throw new Error(`attempts[${index}].iterations[${iterationIndex}].lineSearchFactor must be a positive finite number when given.`);
      if (iter.tangentRebuilt !== undefined && typeof iter.tangentRebuilt !== "boolean") throw new Error(`attempts[${index}].iterations[${iterationIndex}].tangentRebuilt must be a boolean when given.`);
      if (iter.activeContactCount !== undefined && (!finite(iter.activeContactCount) || !Number.isInteger(iter.activeContactCount) || iter.activeContactCount < 0)) throw new Error(`attempts[${index}].iterations[${iterationIndex}].activeContactCount must be a non-negative integer when given.`);
      return {
        iteration: iter.iteration as number,
        ...(iter.residual !== undefined ? { residual: iter.residual as number } : {}),
        ...(iter.incrementNorm !== undefined ? { incrementNorm: iter.incrementNorm as number } : {}),
        ...(iter.lineSearchFactor !== undefined ? { lineSearchFactor: iter.lineSearchFactor as number } : {}),
        ...(iter.tangentRebuilt !== undefined ? { tangentRebuilt: iter.tangentRebuilt as boolean } : {}),
        ...(iter.activeContactCount !== undefined ? { activeContactCount: iter.activeContactCount as number } : {}),
      };
    });
    return {
      step: row.step as number, attempt: row.attempt as number,
      outcome: outcome as AttemptOutcome,
      ...(row.timeStep !== undefined ? { timeStep: row.timeStep as number } : {}),
      iterations,
    };
  }).sort((a, b) => a.step - b.step || a.attempt - b.attempt);

  const findings: string[] = [];
  const attempts: AttemptSummary[] = parsed.map(attempt => {
    const iterations: AlignedIterationRow[] = attempt.iterations.map(point => ({
      iteration: point.iteration,
      residual: point.residual ?? null,
      incrementNorm: point.incrementNorm ?? null,
      lineSearchFactor: point.lineSearchFactor ?? null,
      tangentRebuilt: point.tangentRebuilt ?? null,
      activeContactCount: point.activeContactCount ?? null,
    }));
    const availability = {
      residual: iterations.some(row => row.residual !== null),
      incrementNorm: iterations.some(row => row.incrementNorm !== null),
      lineSearchFactor: iterations.some(row => row.lineSearchFactor !== null),
      tangentRebuilt: iterations.some(row => row.tangentRebuilt !== null),
      activeContactCount: iterations.some(row => row.activeContactCount !== null),
    };
    const unavailableFields = Object.entries(availability).filter(([, available]) => !available).map(([name]) => name);
    const partialFields = Object.entries(availability).filter(([, available]) => available).map(([name]) => name)
      .filter(name => iterations.some(row => (row as unknown as Record<string, unknown>)[name] === null));
    const summary: AttemptSummary = {
      step: attempt.step, attempt: attempt.attempt, outcome: attempt.outcome,
      timeStep: attempt.timeStep ?? null, iterationCount: attempt.iterations.length,
      iterations, availableFields: availability, unavailableFields,
      diagnostics: {
        tracePattern: "unavailable", reason: "", residualFirst: null, residualLast: null,
        residualMin: null, residualMax: null, residualLastOverFirst: null,
        significantReversals: 0, lastWindowRelativeChange: null,
        tangentRebuildCount: null, lineSearchMin: null, lineSearchMax: null,
        activeContactMin: null, activeContactMax: null,
      },
      preserved: true,
      findings: [],
    };
    summary.diagnostics = classifyAttempt(summary, tolerances);
    if (summary.diagnostics.reason === "") delete summary.diagnostics.reason;
    const attemptFindings: string[] = [];
    if (summary.diagnostics.tracePattern === "unavailable") {
      attemptFindings.push(`Step ${attempt.step} attempt ${attempt.attempt}: ${summary.diagnostics.reason}`);
    } else if (summary.diagnostics.tracePattern === "diverging") {
      attemptFindings.push(`Step ${attempt.step} attempt ${attempt.attempt} diverged (${summary.diagnostics.reason}).`);
    } else if (summary.diagnostics.tracePattern === "oscillating") {
      attemptFindings.push(`Step ${attempt.step} attempt ${attempt.attempt} oscillates: ${summary.diagnostics.reason}`);
    } else if (summary.diagnostics.tracePattern === "stagnating") {
      attemptFindings.push(`Step ${attempt.step} attempt ${attempt.attempt} stagnates: ${summary.diagnostics.reason}`);
    }
    if (partialFields.length) attemptFindings.push(`Step ${attempt.step} attempt ${attempt.attempt} has missing ${partialFields.join(", ")} values in some iterations (kept null).`);
    summary.findings = [...new Set(attemptFindings)];
    findings.push(...summary.findings);
    return summary;
  });

  const stepIds = [...new Set(attempts.map(attempt => attempt.step))].sort((a, b) => a - b);
  const steps: StepSummary[] = stepIds.map(step => {
    const stepAttempts = attempts.filter(attempt => attempt.step === step);
    const accepted = stepAttempts.find(attempt => attempt.outcome === "converged");
    return {
      step,
      attempts: stepAttempts.map(attempt => attempt.attempt),
      outcomes: stepAttempts.map(attempt => attempt.outcome),
      acceptedAttempt: accepted?.attempt ?? null,
      hasCutback: stepAttempts.length > 1 && stepAttempts.some(attempt => attempt.outcome === "rejected" || attempt.outcome === "diverged" || attempt.outcome === "incomplete"),
      allAttemptsPreserved: true,
    };
  });

  const cutbacks: CutbackRecord[] = [];
  for (const step of steps) {
    const stepAttempts = attempts.filter(attempt => attempt.step === step.step).sort((a, b) => a.attempt - b.attempt);
    for (let i = 0; i + 1 < stepAttempts.length; i++) {
      const from = stepAttempts[i], to = stepAttempts[i + 1];
      if (!["rejected", "diverged", "incomplete"].includes(from.outcome)) continue;
      const recovered = to.outcome === "converged" ? true : ["rejected", "diverged", "incomplete"].includes(to.outcome) ? false : null;
      cutbacks.push({
        step: step.step, fromAttempt: from.attempt, toAttempt: to.attempt,
        fromOutcome: from.outcome, toOutcome: to.outcome,
        recovered, failedAttemptPreserved: true,
        fromTracePattern: from.diagnostics.tracePattern, toTracePattern: to.diagnostics.tracePattern,
      });
      findings.push(`Step ${step.step}: cutback from attempt ${from.attempt} (${from.outcome}${from.diagnostics.tracePattern !== "unavailable" ? `, ${from.diagnostics.tracePattern}` : ""}) to attempt ${to.attempt} (${to.outcome}); the failed attempt and its iterations remain preserved.`);
    }
  }
  const replay: ReplayEntry[] = attempts.map(attempt => {
    const previous = attempts.find(candidate => candidate.step === attempt.step && candidate.attempt === attempt.attempt - 1);
    const stepAttempts = attempts.filter(candidate => candidate.step === attempt.step);
    return {
      step: attempt.step, attempt: attempt.attempt, outcome: attempt.outcome,
      tracePattern: attempt.diagnostics.tracePattern,
      cutback: stepAttempts.length > 1 && attempt.attempt > Math.min(...stepAttempts.map(candidate => candidate.attempt)) && previous !== undefined,
      previousAttemptOutcome: previous?.outcome ?? null,
      preserved: true,
    };
  });
  const rejectedAttempts = attempts.filter(attempt => attempt.outcome === "rejected" || attempt.outcome === "diverged" || attempt.outcome === "incomplete");
  const acceptedAfterCutback = cutbacks.some(record => record.recovered === true);
  if (acceptedAfterCutback) findings.push("A cutback recovered to a converged attempt; all earlier rejected/diverged attempt traces remain inspectable in attempts and replay.");

  return {
    version: 1,
    tolerances,
    steps, attempts, cutbacks, replay,
    preservationCheck: {
      rejectedAttemptCount: rejectedAttempts.length,
      rejectedAttemptsPreserved: rejectedAttempts.length === attempts.filter(attempt => attempt.preserved && ["rejected", "diverged", "incomplete"].includes(attempt.outcome)).length,
      acceptedAfterCutback,
    },
    findings: [...new Set(findings)],
    formula: "Attempts sort by (step, attempt); iterations align by strictly increasing iteration number with missing optional fields kept null and availability flags. For finite residual sequences r0..r(n-1): relative change Δi = (ri − r(i−1)) / max(|ri|, |r(i−1)|, MIN_VALUE); significant reversals count sign changes among |Δi| > oscillationTolerance. Diverging when max residual / first residual (or last/first) >= divergenceFactor (for a positive first residual). Oscillating when significant reversals >= 2. Stagnating when the relative change between the first and last residual of the last stagnationWindow residuals is <= stagnationTolerance. Otherwise decreasing when last < first(1 − stagnationTolerance), increasing when last > first(1 + stagnationTolerance), else flat. Cutbacks link consecutive attempts within a step when an earlier attempt outcome is rejected/diverged/incomplete; recovered = true when the next attempt converged.",
    assumptions: [
      "Records are caller-supplied per attempt with (step, attempt) unique and iterations strictly increasing; outcome labels are preserved, and an unknown outcome is allowed when the solver status was not recorded.",
      "Residual norms, increment norms, line-search factors, tangent-rebuild flags and active contact counts are aligned row by row; a field missing on some or all iterations stays null and is listed in unavailableFields/partial findings, never zero-filled.",
      "Trace pattern classification uses only finite residual values with the declared tolerances; missing or single-value residual traces are unavailable with a reason, and divergence compares residuals to the first positive residual rather than an absolute scale.",
      "Rejected, diverged and incomplete attempts are never discarded: they remain in attempts with full iterations, are marked cutback sources and replay entries, and preservationCheck counts that every such attempt is preserved.",
      "Cutback records connect consecutive attempts in the same step; recovered is true when the following attempt converged, false when it failed again, and null when its outcome is not converged/failed (unknown/incomplete); acceptedAfterCutback notes any recovered cutback.",
      "Step summaries list acceptedAttempt only when an attempt has outcome converged; an accepted attempt is not inferred from residual magnitude or iteration count.",
    ],
    exclusions: [
      "No nonlinear solver, line search, tangent assembly or contact update is run; all norms, factors, flags and outcomes are supplied by the caller.",
      "Pattern classification is descriptive of the supplied residual trace under explicit tolerances and does not prove solver convergence, step acceptance accuracy or physical correctness.",
      "Outcome acceptance is not evaluated against a residual criterion; an attempt marked converged can have a decreasing, flat, stagnating or unavailable residual trace, and recovery is judged only from supplied outcome labels.",
      "No time-step cutback factor or rollback state is computed here (see the time-step policy tool); the inspector only aligns and links recorded attempts and preserves rejected ones.",
      "Non-residual columns are summarized (counts/min/max) rather than used to classify behavior; increment oscillation, line-search pathology and contact chatter are shown but not diagnosed automatically.",
    ],
  };
}

export function nonlinearIterationTool(): AppTool {
  return {
    name: "app__run_nonlinear_iteration_inspector",
    description:
      "Read-only nonlinear iteration inspector over explicit attempts {step, attempt, outcome?, timeStep?, iterations:[{iteration, residual?, incrementNorm?, lineSearchFactor?, tangentRebuilt?, activeContactCount?}]}. Aligns residual norms, solution increments, line-search factors, tangent rebuilds and active contact counts by step/attempt/iteration (missing fields null with availability flags), preserves every rejected/diverged/incomplete attempt, groups attempts by step, links consecutive cutbacks with recovered status and builds a flat replay timeline plus preservationCheck. Classifies residual traces as decreasing, increasing, oscillating, stagnating, diverging, flat or unavailable using stagnationWindow/stagnationTolerance, oscillationTolerance and divergenceFactor, with explicit reasons/findings. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["attempts"],
      properties: {
        stagnationWindow: { type: "integer", minimum: 2 },
        stagnationTolerance: { type: "number", minimum: 0, exclusiveMaximum: 1 },
        oscillationTolerance: { type: "number", minimum: 0, exclusiveMaximum: 1 },
        divergenceFactor: { type: "number", exclusiveMinimum: 1 },
        attempts: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["step", "attempt", "iterations"],
            properties: {
              step: { type: "integer", minimum: 1 },
              attempt: { type: "integer", minimum: 1 },
              outcome: { type: "string", enum: OUTCOMES },
              timeStep: { type: "number", exclusiveMinimum: 0 },
              iterations: {
                type: "array", minItems: 1, maxItems: 5000,
                items: {
                  type: "object", additionalProperties: false, required: ["iteration"],
                  properties: {
                    iteration: { type: "integer", minimum: 0 },
                    residual: { type: "number", minimum: 0 },
                    incrementNorm: { type: "number", minimum: 0 },
                    lineSearchFactor: { type: "number", exclusiveMinimum: 0 },
                    tangentRebuilt: { type: "boolean" },
                    activeContactCount: { type: "integer", minimum: 0 },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => inspectNonlinearIterations(args as unknown as NonlinearIterationOptions),
  };
}
