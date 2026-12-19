/**
 * Spatial, temporal and iterative error-budget orchestration over explicit
 * sampled runs (pure, Electron-free).
 *
 * Every run declares a characteristic meshSize, timeStep and iterativeTolerance
 * plus sampled values at physical times and optional measured cost. Runs are
 * isolated into spatial sequences (fixed timeStep and iterativeTolerance,
 * varying meshSize), temporal sequences (fixed meshSize and iterativeTolerance,
 * varying timeStep) and iterative sequences (fixed meshSize and timeStep,
 * varying iterativeTolerance). Spatial and temporal sequences reuse the
 * Richardson/GCI solver (`refinement.ts`), yielding a conservative GCI error
 * band for their finest level; iterative sequences measure the difference
 * between a chosen tolerance and the tightest supplied tolerance. A common
 * base configuration `(meshSize, timeStep, iterativeTolerance)` that has all
 * three contributions at a matched physical time gets a linear error budget
 * compared with an explicit target tolerance, a dominant measured axis, an
 * interaction check across time steps/mesh sizes, and a next-refinement
 * recommendation with measured cost growth where available. Missing or
 * withheld contributions leave the budget incomplete and never pass; nothing
 * is solved, read or written.
 */
import type { AppTool } from "../chat/appTools";
import { richardson } from "./refinement";

export interface ErrorBudgetSample { time: number; value: number | null }
export interface ErrorBudgetCost { wallMs?: number; solveMs?: number; dofs?: number }
export interface ErrorBudgetRun {
  id: string;
  meshSize: number;
  timeStep: number;
  iterativeTolerance: number;
  state?: "succeeded" | "failed" | "diverged";
  compatible?: boolean;
  cost?: ErrorBudgetCost;
  samples: ErrorBudgetSample[];
}
export interface BaseConfiguration {
  meshSize: number;
  timeStep: number;
  iterativeTolerance: number;
}
export interface ErrorBudgetOptions {
  runs: ErrorBudgetRun[];
  quantity?: string;
  unit?: string;
  targetTolerance: { value: number; kind: "absolute" | "relativePercent" };
  base?: BaseConfiguration;
  timeTolerance?: number;
  axisTolerance?: number;
  orderTolerance?: number;
  interactionRatio?: number;
}
export type ErrorEstimateStatus = "estimated" | "oscillatory" | "non-asymptotic" | "unavailable";
export interface AxisLevel {
  runId: string;
  h: number;
  value: number;
}
export interface AxisTriple {
  runIds: string[];
  ratios: number[];
  observedOrder: number | null;
  extrapolatedValue: number | null;
  gciPercent: number | null;
  reason?: string;
}
export interface AxisEstimate {
  samplingTime: number;
  status: ErrorEstimateStatus;
  reason?: string;
  levels: AxisLevel[];
  triples: AxisTriple[];
  observedOrder: number | null;
  extrapolatedValue: number | null;
  gciPercent: number | null;
  errorEstimate: number | null;
  conservativeError: number | null;
  relativeErrorPercent: number | null;
  cost: { finestCostMs: number | null; previousCostMs: number | null; costGrowthFactor: number | null; reason?: string };
}
export interface IterativeLevel {
  runId: string;
  iterativeTolerance: number;
  value: number;
  costMs: number | null;
}
export interface IterativeToleranceError {
  runId: string;
  iterativeTolerance: number;
  value: number;
  errorEstimate: number;
  relativeErrorPercent: number | null;
  relativeErrorReason?: string;
  costMs: number | null;
}
export interface IterativeEstimate {
  samplingTime: number;
  status: "estimated" | "unavailable";
  reason?: string;
  levels: IterativeLevel[];
  referenceTolerance: number | null;
  referenceValue: number | null;
  referenceRunId: string | null;
  errors: IterativeToleranceError[];
  cost: { referenceCostMs: number | null; baseCostMs: number | null; costGrowthFactor: number | null; reason?: string };
}
export interface SequenceRunStatus {
  id: string;
  meshSize: number;
  timeStep: number;
  iterativeTolerance: number;
  usable: boolean;
  reasons: string[];
}
export interface SpatialSequence {
  kind: "spatial";
  fixed: { timeStep: number; iterativeTolerance: number };
  qualified: boolean;
  reasons: string[];
  runs: SequenceRunStatus[];
  matchedTimes: number[];
  unmatchedSamples: { runId: string; time: number; reason?: string }[];
  estimates: AxisEstimate[];
  findings: string[];
}
export interface TemporalSequence {
  kind: "temporal";
  fixed: { meshSize: number; iterativeTolerance: number };
  qualified: boolean;
  reasons: string[];
  runs: SequenceRunStatus[];
  matchedTimes: number[];
  unmatchedSamples: { runId: string; time: number; reason?: string }[];
  estimates: AxisEstimate[];
  findings: string[];
}
export interface IterativeSequence {
  kind: "iterative";
  fixed: { meshSize: number; timeStep: number };
  qualified: boolean;
  reasons: string[];
  runs: SequenceRunStatus[];
  matchedTimes: number[];
  unmatchedSamples: { runId: string; time: number; reason?: string }[];
  estimates: IterativeEstimate[];
  findings: string[];
}
export interface BudgetContribution {
  axis: "spatial" | "temporal" | "iterative";
  available: boolean;
  reason?: string;
  errorEstimate: number | null;
  relativeErrorPercent: number | null;
  relativeErrorReason?: string;
  meetsTarget: boolean | null;
  detail?: { observedOrder?: number | null; gciPercent?: number | null; iterativeTolerance?: number; referenceTolerance?: number };
}
export interface RefinementRecommendation {
  axis: "spatial" | "temporal" | "iterative";
  action: string;
  currentError: number;
  targetTolerance: number;
  predictedNextError: number | null;
  predictedNextErrorReason?: string;
  observedOrder?: number | null;
  refinementRatio?: number | null;
  suggestedIterativeTolerance?: number | null;
  currentCostMs: number | null;
  costGrowthFactor: number | null;
  predictedNextCostMs: number | null;
  costReason?: string;
  basis: string;
}
export interface ErrorBudget {
  samplingTime: number;
  base: BaseConfiguration;
  contributions: BudgetContribution[];
  complete: boolean;
  combinedErrorEstimate: number | null;
  combinedErrorUnit: "absolute" | "relativePercent";
  withinTolerance: boolean | null;
  status: "within-tolerance" | "refine" | "incomplete";
  dominantAxis: "spatial" | "temporal" | "iterative" | null;
  dominantSharePercent: number | null;
  targetTolerance: { value: number; kind: "absolute" | "relativePercent" };
  recommendation: RefinementRecommendation | null;
  reason?: string;
  interactionFlagged: boolean;
}
export interface ErrorInteraction {
  kind: "spatial-across-time-steps" | "temporal-across-mesh-sizes";
  samplingTime: number;
  iterativeTolerance: number;
  descriptions: string;
  levels: Array<{ fixedAxisValue: number; errorEstimate: number; relativeErrorPercent: number | null }>;
  ratio: number | null;
  threshold: number;
  strong: boolean;
  note: string;
}
export interface ErrorBudgetReport {
  version: 1;
  quantity?: string;
  unit?: string;
  base: BaseConfiguration | null;
  baseSelectionReason?: string;
  targetTolerance: { value: number; kind: "absolute" | "relativePercent" };
  sequences: { spatial: SpatialSequence[]; temporal: TemporalSequence[]; iterative: IterativeSequence[] };
  budgets: ErrorBudget[];
  interactions: ErrorInteraction[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

interface ParsedRun extends ErrorBudgetRun { usable: boolean; reasons: string[]; costMs: number | null }

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const nonEmpty = (value: unknown, name: string, max = 160): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const round = (value: number): number => Number(value.toPrecision(12));
const close = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));

function parseRuns(raw: unknown): ParsedRun[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("runs needs at least one run.");
  if (raw.length > 200) throw new Error("runs is limited to 200 entries.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`runs[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = nonEmpty(row.id, `runs[${index}].id`);
    if (seen.has(id)) throw new Error(`Duplicate run id "${id}".`);
    seen.add(id);
    for (const [key, label] of [["meshSize", "meshSize"], ["timeStep", "timeStep"], ["iterativeTolerance", "iterativeTolerance"]] as const) {
      if (!positive(row[key])) throw new Error(`runs[${index}].${label} must be a positive finite number.`);
    }
    if (row.state !== undefined && row.state !== "succeeded" && row.state !== "failed" && row.state !== "diverged") throw new Error(`runs[${index}].state must be succeeded, failed or diverged when given.`);
    if (row.compatible !== undefined && typeof row.compatible !== "boolean") throw new Error(`runs[${index}].compatible must be a boolean when given.`);
    let costMs: number | null = null;
    if (row.cost !== undefined) {
      if (!row.cost || typeof row.cost !== "object" || Array.isArray(row.cost)) throw new Error(`runs[${index}].cost must be an object when given.`);
      const cost = row.cost as Record<string, unknown>;
      if (cost.wallMs !== undefined && !nonNegative(cost.wallMs)) throw new Error(`runs[${index}].cost.wallMs must be a non-negative finite number when given.`);
      if (cost.solveMs !== undefined && !nonNegative(cost.solveMs)) throw new Error(`runs[${index}].cost.solveMs must be a non-negative finite number when given.`);
      if (cost.dofs !== undefined && (!finite(cost.dofs) || !Number.isInteger(cost.dofs) || cost.dofs < 1)) throw new Error(`runs[${index}].cost.dofs must be a positive integer when given.`);
      const wall = cost.wallMs as number | undefined;
      const solve = cost.solveMs as number | undefined;
      costMs = wall ?? solve ?? null;
    }
    if (!Array.isArray(row.samples) || row.samples.length < 1) throw new Error(`runs[${index}].samples needs at least one sample.`);
    if (row.samples.length > 10000) throw new Error(`runs[${index}].samples is limited to 10000 samples.`);
    let previous = Number.NEGATIVE_INFINITY;
    const samples = row.samples.map((sample: unknown, sampleIndex: number) => {
      if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error(`runs[${index}].samples[${sampleIndex}] must be an object.`);
      const s = sample as Record<string, unknown>;
      if (!finite(s.time)) throw new Error(`runs[${index}].samples[${sampleIndex}].time must be a finite number.`);
      if (!(s.time > previous)) throw new Error(`runs[${index}].samples times must be strictly increasing.`);
      previous = s.time;
      if (s.value !== null && !finite(s.value)) throw new Error(`runs[${index}].samples[${sampleIndex}].value must be a finite number or null.`);
      return { time: s.time, value: s.value as number | null };
    });
    const reasons: string[] = [];
    if (row.state !== undefined && row.state !== "succeeded") reasons.push(`run state is "${row.state}", not succeeded`);
    if (row.compatible === false) reasons.push("declared incompatible with the other levels");
    if (!samples.some(sample => sample.value !== null && Number.isFinite(sample.value))) reasons.push("no finite sample values");
    return {
      id,
      meshSize: row.meshSize as number,
      timeStep: row.timeStep as number,
      iterativeTolerance: row.iterativeTolerance as number,
      ...(row.state !== undefined ? { state: row.state as ErrorBudgetRun["state"] } : {}),
      ...(row.compatible !== undefined ? { compatible: row.compatible } : {}),
      ...(row.cost !== undefined ? { cost: row.cost as ErrorBudgetCost } : {}),
      samples, usable: reasons.length === 0, reasons, costMs,
    };
  });
}

function matchSamples(runs: Array<{ id: string; samples: ErrorBudgetSample[] }>, tolerance: number): {
  matched: Array<{ time: number; values: Map<string, number> }>;
  unmatched: Array<{ runId: string; time: number; reason?: string }>;
  matchedTimes: number[];
} {
  const entries = runs.flatMap(run => run.samples.map(sample => ({ runId: run.id, sample })))
    .sort((a, b) => a.sample.time - b.sample.time);
  const clusters: Array<{ representative: number; entries: typeof entries }> = [];
  for (const entry of entries) {
    const cluster = clusters.find(candidate => close(candidate.representative, entry.sample.time, tolerance));
    if (cluster) cluster.entries.push(entry);
    else clusters.push({ representative: entry.sample.time, entries: [entry] });
  }
  const matched: Array<{ time: number; values: Map<string, number> }> = [];
  const unmatched: Array<{ runId: string; time: number; reason?: string }> = [];
  const matchedTimes: number[] = [];
  for (const cluster of clusters) {
    const byRun = new Map<string, Array<{ runId: string; sample: ErrorBudgetSample }>>();
    for (const entry of cluster.entries) {
      const list = byRun.get(entry.runId) ?? [];
      list.push(entry);
      byRun.set(entry.runId, list);
    }
    let reason: string | undefined;
    if (byRun.size !== runs.length) {
      const missing = runs.filter(run => !byRun.has(run.id)).map(run => run.id);
      reason = `no sample at this physical time for run(s) ${missing.join(", ")}`;
    } else if ([...byRun.values()].some(list => list.length !== 1)) {
      reason = "more than one sample matches this physical time within tolerance for a run";
    } else if ([...byRun.values()].some(list => list[0].sample.value === null || !Number.isFinite(list[0].sample.value))) {
      reason = "at least one level has a missing or non-finite value at this physical time";
    }
    if (reason) {
      for (const entry of cluster.entries) unmatched.push({ runId: entry.runId, time: entry.sample.time, reason });
      continue;
    }
    const values = new Map<string, number>();
    for (const [runId, list] of byRun) values.set(runId, list[0].sample.value as number);
    matched.push({ time: cluster.representative, values });
    matchedTimes.push(cluster.representative);
  }
  return { matched, unmatched, matchedTimes };
}

function evaluateAxisEstimate(levels: AxisLevel[], orderTolerance: number, costInfo: { finestCostMs: number | null; previousCostMs: number | null }): AxisEstimate {
  const triples: AxisTriple[] = [];
  let failure: { status: ErrorEstimateStatus; reason: string } | undefined;
  for (let i = 0; i + 2 < levels.length; i++) {
    const tripleLevels = levels.slice(i, i + 3);
    const h = tripleLevels.map(level => level.h);
    const f = tripleLevels.map(level => level.value);
    const runIds = tripleLevels.map(level => level.runId);
    const ratios = [h[1] / h[0], h[2] / h[1]];
    const numbers = richardson(h, f);
    if (!numbers) {
      const d21 = f[1] - f[0], d32 = f[2] - f[1];
      const oscillatory = d21 === 0 || d32 === 0 || Math.sign(d21) !== Math.sign(d32);
      const reason = oscillatory
        ? `Levels ${runIds.join(" → ")} are oscillatory or degenerate; observed order and GCI are withheld.`
        : `Levels ${runIds.join(" → ")} have a non-positive/out-of-range observed order (0–100) or are insufficiently refined.`;
      if (!failure) failure = { status: oscillatory ? "oscillatory" : "unavailable", reason };
      triples.push({ runIds, ratios, observedOrder: null, extrapolatedValue: null, gciPercent: null, reason });
    } else {
      triples.push({ runIds, ...numbers });
    }
  }
  const cost = (() => {
    const { finestCostMs, previousCostMs } = costInfo;
    if (finestCostMs === null || previousCostMs === null) {
      return { finestCostMs, previousCostMs, costGrowthFactor: null, reason: "Cost is missing for the finest and/or previous level; measured cost growth is unavailable." };
    }
    if (!(previousCostMs > 0)) return { finestCostMs, previousCostMs, costGrowthFactor: null, reason: "Previous level cost is zero; cost growth ratio is undefined." };
    return { finestCostMs, previousCostMs, costGrowthFactor: round(finestCostMs / previousCostMs) };
  })();
  if (failure) {
    for (const triple of triples) { triple.observedOrder = null; triple.extrapolatedValue = null; triple.gciPercent = null; }
    return {
      samplingTime: 0, status: failure.status, reason: failure.reason, levels, triples,
      observedOrder: null, extrapolatedValue: null, gciPercent: null,
      errorEstimate: null, conservativeError: null, relativeErrorPercent: null, cost,
    };
  }
  const orders = triples.map(triple => triple.observedOrder!);
  for (let i = 1; i < orders.length; i++) {
    if (Math.abs(orders[i] - orders[i - 1]) / Math.max(Math.abs(orders[i]), Math.abs(orders[i - 1]), Number.MIN_VALUE) > orderTolerance) {
      for (const triple of triples) { triple.observedOrder = null; triple.extrapolatedValue = null; triple.gciPercent = null; }
      return {
        samplingTime: 0, status: "non-asymptotic",
        reason: `Consecutive observed orders differ by more than ${round(orderTolerance * 100)}% (${round(orders[i - 1])} vs ${round(orders[i])}); asymptotic consistency failed and estimates are withheld.`,
        levels, triples, observedOrder: null, extrapolatedValue: null, gciPercent: null,
        errorEstimate: null, conservativeError: null, relativeErrorPercent: null, cost,
      };
    }
  }
  const finest = triples[0];
  const finestValue = levels[0].value;
  const errorEstimate = Math.abs(finestValue - finest.extrapolatedValue!);
  const conservativeError = 1.25 * errorEstimate;
  const relativeErrorPercent = finestValue === 0 ? null : (conservativeError / Math.abs(finestValue)) * 100;
  return {
    samplingTime: 0, status: "estimated", levels, triples,
    observedOrder: finest.observedOrder, extrapolatedValue: finest.extrapolatedValue, gciPercent: finest.gciPercent,
    errorEstimate: round(errorEstimate), conservativeError: round(conservativeError),
    relativeErrorPercent: relativeErrorPercent === null ? null : round(relativeErrorPercent),
    cost,
  };
}

export function evaluateErrorBudget(options: ErrorBudgetOptions): ErrorBudgetReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Error budget arguments must be an object.");
  const runs = parseRuns(options.runs);
  const quantity = options.quantity === undefined ? undefined : nonEmpty(options.quantity, "quantity", 160);
  const unit = options.unit === undefined ? undefined : nonEmpty(options.unit, "unit", 40);
  if (!options.targetTolerance || typeof options.targetTolerance !== "object" || Array.isArray(options.targetTolerance)) throw new Error("targetTolerance must be an object {value, kind}.");
  const targetRaw = options.targetTolerance as Record<string, unknown>;
  if (!positive(targetRaw.value)) throw new Error("targetTolerance.value must be a positive finite number.");
  if (targetRaw.kind !== "absolute" && targetRaw.kind !== "relativePercent") throw new Error("targetTolerance.kind must be absolute or relativePercent.");
  const targetTolerance = { value: targetRaw.value as number, kind: targetRaw.kind as "absolute" | "relativePercent" };
  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  const axisTolerance = options.axisTolerance === undefined ? 1e-9 : options.axisTolerance;
  const orderTolerance = options.orderTolerance === undefined ? 0.1 : options.orderTolerance;
  const interactionRatio = options.interactionRatio === undefined ? 2 : options.interactionRatio;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");
  if (!nonNegative(axisTolerance)) throw new Error("axisTolerance must be a non-negative finite number.");
  if (!positive(orderTolerance)) throw new Error("orderTolerance must be a positive finite number.");
  if (!finite(interactionRatio) || !(interactionRatio >= 1)) throw new Error("interactionRatio must be a finite number >= 1.");
  let explicitBase: BaseConfiguration | undefined;
  if (options.base !== undefined) {
    if (!options.base || typeof options.base !== "object" || Array.isArray(options.base)) throw new Error("base must be an object {meshSize, timeStep, iterativeTolerance} when given.");
    const b = options.base as unknown as Record<string, unknown>;
    if (!positive(b.meshSize) || !positive(b.timeStep) || !positive(b.iterativeTolerance)) throw new Error("base.meshSize, base.timeStep and base.iterativeTolerance must be positive finite numbers.");
    explicitBase = { meshSize: b.meshSize as number, timeStep: b.timeStep as number, iterativeTolerance: b.iterativeTolerance as number };
  }

  const findings: string[] = [];
  const sequenceFindings = (label: string, reasons: string[], estimates: Array<{ samplingTime: number; status: string; reason?: string }>): string[] => {
    const out: string[] = [];
    if (reasons.length) out.push(`${label} is unqualified: ${reasons.join(" ")}`);
    for (const estimate of estimates) {
      if (estimate.status !== "estimated") out.push(`${label} at time ${round(estimate.samplingTime)} withheld: ${estimate.reason ?? estimate.status}`);
    }
    return out;
  };

  // Spatial sequences: fixed timeStep + iterativeTolerance, varying meshSize.
  const spatialGroups: Array<{ fixed: { timeStep: number; iterativeTolerance: number }; runs: ParsedRun[] }> = [];
  for (const run of runs) {
    const existing = spatialGroups.find(group => close(group.fixed.timeStep, run.timeStep, axisTolerance) && close(group.fixed.iterativeTolerance, run.iterativeTolerance, axisTolerance));
    if (existing) existing.runs.push(run);
    else spatialGroups.push({ fixed: { timeStep: run.timeStep, iterativeTolerance: run.iterativeTolerance }, runs: [run] });
  }
  const spatialSequences: SpatialSequence[] = spatialGroups.map(group => {
    const reasons: string[] = [];
    const usable = group.runs.filter(run => run.usable)
      .sort((a, b) => a.meshSize - b.meshSize);
    const levelKeys: number[] = [];
    for (const run of usable) {
      if (levelKeys.some(existing => close(existing, run.meshSize, 1e-12))) reasons.push(`Repeated meshSize ${run.meshSize} within spatial group at timeStep ${group.fixed.timeStep}, tolerance ${group.fixed.iterativeTolerance}.`);
      levelKeys.push(run.meshSize);
    }
    if (usable.length < 3) reasons.push(`Spatial sequence at timeStep ${group.fixed.timeStep}, tolerance ${group.fixed.iterativeTolerance} needs at least three usable runs with distinct meshSize values (found ${usable.length}).`);
    const matched = matchSamples(usable, timeTolerance);
    if (usable.length >= 3 && matched.unmatched.length) reasons.push(`Spatial sequence excluded ${matched.unmatched.length} unmatched sample(s) whose physical times did not align across every usable level.`);
    if (usable.length >= 3 && !matched.matched.length) reasons.push("No common physical sampling time with finite values exists across every usable level.");
    const qualified = reasons.length === 0;
    const estimates: AxisEstimate[] = [];
    if (qualified) {
      for (const match of matched.matched) {
        const levels = usable.map(run => ({ runId: run.id, h: run.meshSize, value: match.values.get(run.id)! }));
        const estimate = evaluateAxisEstimate(levels, orderTolerance, {
          finestCostMs: usable[0]?.costMs ?? null,
          previousCostMs: usable[1]?.costMs ?? null,
        });
        estimate.samplingTime = match.time;
        estimates.push(estimate);
      }
    }
    return {
      kind: "spatial", fixed: group.fixed, qualified, reasons: [...new Set(reasons)],
      runs: group.runs.map(run => ({ id: run.id, meshSize: run.meshSize, timeStep: run.timeStep, iterativeTolerance: run.iterativeTolerance, usable: run.usable, reasons: run.reasons })),
      matchedTimes: matched.matchedTimes.map(round),
      unmatchedSamples: matched.unmatched.map(entry => ({ ...entry, time: round(entry.time) })),
      estimates,
      findings: sequenceFindings(`Spatial sequence at timeStep ${group.fixed.timeStep}, tolerance ${group.fixed.iterativeTolerance}`, [...new Set(reasons)], estimates),
    };
  });

  // Temporal sequences: fixed meshSize + iterativeTolerance, varying timeStep.
  const temporalGroups: Array<{ fixed: { meshSize: number; iterativeTolerance: number }; runs: ParsedRun[] }> = [];
  for (const run of runs) {
    const existing = temporalGroups.find(group => close(group.fixed.meshSize, run.meshSize, axisTolerance) && close(group.fixed.iterativeTolerance, run.iterativeTolerance, axisTolerance));
    if (existing) existing.runs.push(run);
    else temporalGroups.push({ fixed: { meshSize: run.meshSize, iterativeTolerance: run.iterativeTolerance }, runs: [run] });
  }
  const temporalSequences: TemporalSequence[] = temporalGroups.map(group => {
    const reasons: string[] = [];
    const usable = group.runs.filter(run => run.usable)
      .sort((a, b) => a.timeStep - b.timeStep);
    const levelKeys: number[] = [];
    for (const run of usable) {
      if (levelKeys.some(existing => close(existing, run.timeStep, 1e-12))) reasons.push(`Repeated timeStep ${run.timeStep} within temporal group at meshSize ${group.fixed.meshSize}, tolerance ${group.fixed.iterativeTolerance}.`);
      levelKeys.push(run.timeStep);
    }
    if (usable.length < 3) reasons.push(`Temporal sequence at meshSize ${group.fixed.meshSize}, tolerance ${group.fixed.iterativeTolerance} needs at least three usable runs with distinct timeStep values (found ${usable.length}).`);
    const matched = matchSamples(usable, timeTolerance);
    if (usable.length >= 3 && matched.unmatched.length) reasons.push(`Temporal sequence excluded ${matched.unmatched.length} unmatched sample(s) whose physical times did not align across every usable level.`);
    if (usable.length >= 3 && !matched.matched.length) reasons.push("No common physical sampling time with finite values exists across every usable level.");
    const qualified = reasons.length === 0;
    const estimates: AxisEstimate[] = [];
    if (qualified) {
      for (const match of matched.matched) {
        const levels = usable.map(run => ({ runId: run.id, h: run.timeStep, value: match.values.get(run.id)! }));
        const estimate = evaluateAxisEstimate(levels, orderTolerance, {
          finestCostMs: usable[0]?.costMs ?? null,
          previousCostMs: usable[1]?.costMs ?? null,
        });
        estimate.samplingTime = match.time;
        estimates.push(estimate);
      }
    }
    return {
      kind: "temporal", fixed: group.fixed, qualified, reasons: [...new Set(reasons)],
      runs: group.runs.map(run => ({ id: run.id, meshSize: run.meshSize, timeStep: run.timeStep, iterativeTolerance: run.iterativeTolerance, usable: run.usable, reasons: run.reasons })),
      matchedTimes: matched.matchedTimes.map(round),
      unmatchedSamples: matched.unmatched.map(entry => ({ ...entry, time: round(entry.time) })),
      estimates,
      findings: sequenceFindings(`Temporal sequence at meshSize ${group.fixed.meshSize}, tolerance ${group.fixed.iterativeTolerance}`, [...new Set(reasons)], estimates),
    };
  });

  // Iterative sequences: fixed meshSize + timeStep, varying iterativeTolerance.
  const iterativeGroups: Array<{ fixed: { meshSize: number; timeStep: number }; runs: ParsedRun[] }> = [];
  for (const run of runs) {
    const existing = iterativeGroups.find(group => close(group.fixed.meshSize, run.meshSize, axisTolerance) && close(group.fixed.timeStep, run.timeStep, axisTolerance));
    if (existing) existing.runs.push(run);
    else iterativeGroups.push({ fixed: { meshSize: run.meshSize, timeStep: run.timeStep }, runs: [run] });
  }
  const iterativeSequences: IterativeSequence[] = iterativeGroups.map(group => {
    const reasons: string[] = [];
    const usable = group.runs.filter(run => run.usable)
      .sort((a, b) => a.iterativeTolerance - b.iterativeTolerance);
    const levelKeys: number[] = [];
    for (const run of usable) {
      if (levelKeys.some(existing => close(existing, run.iterativeTolerance, 1e-12))) reasons.push(`Repeated iterativeTolerance ${run.iterativeTolerance} within iterative group at meshSize ${group.fixed.meshSize}, timeStep ${group.fixed.timeStep}.`);
      levelKeys.push(run.iterativeTolerance);
    }
    if (usable.length < 2) reasons.push(`Iterative sequence at meshSize ${group.fixed.meshSize}, timeStep ${group.fixed.timeStep} needs at least two usable runs with distinct iterativeTolerance values (found ${usable.length}).`);
    const matched = matchSamples(usable, timeTolerance);
    if (usable.length >= 2 && matched.unmatched.length) reasons.push(`Iterative sequence excluded ${matched.unmatched.length} unmatched sample(s) whose physical times did not align across every usable level.`);
    if (usable.length >= 2 && !matched.matched.length) reasons.push("No common physical sampling time with finite values exists across every usable level.");
    const qualified = reasons.length === 0;
    const estimates: IterativeEstimate[] = [];
    if (qualified) {
      for (const match of matched.matched) {
        const levels: IterativeLevel[] = usable.map(run => ({
          runId: run.id, iterativeTolerance: run.iterativeTolerance,
          value: match.values.get(run.id)!, costMs: run.costMs,
        }));
        const reference = levels[0];
        const errors: IterativeToleranceError[] = levels.slice(1).map(level => {
          const errorEstimate = Math.abs(level.value - reference.value);
          const nearZero = Math.abs(reference.value) <= 1e-12 * Math.max(1, Math.abs(reference.value), Math.abs(level.value));
          const relativeErrorPercent = nearZero ? null : (errorEstimate / Math.abs(reference.value)) * 100;
          return {
            runId: level.runId, iterativeTolerance: level.iterativeTolerance, value: level.value,
            errorEstimate: round(errorEstimate),
            relativeErrorPercent: relativeErrorPercent === null ? null : round(relativeErrorPercent),
            ...(nearZero ? { relativeErrorReason: "Tightest reference value is near zero; relative iterative error is undefined." } : {}),
            costMs: level.costMs,
          };
        });
        const baseLevel = levels[levels.length - 1];
        let baseCostMs: number | null = null;
        if (baseLevel) {
          const baseRun = usable.find(run => Math.abs(run.iterativeTolerance - baseLevel.iterativeTolerance) <= 1e-12 * Math.max(1, baseLevel.iterativeTolerance));
          baseCostMs = baseRun?.costMs ?? baseLevel.costMs;
        }
        let costGrowthFactor: number | null = null;
        let costReason: string | undefined;
        if (reference.costMs === null || baseCostMs === null) costReason = "Measured cost is missing for the tightest and/or base tolerance level.";
        else if (!(baseCostMs > 0)) costReason = "Base tolerance cost is zero; cost growth factor is undefined.";
        else costGrowthFactor = round(reference.costMs / baseCostMs);
        estimates.push({
          samplingTime: round(match.time), status: "estimated", levels: levels.map(level => ({ ...level, iterativeTolerance: round(level.iterativeTolerance), value: round(level.value), costMs: level.costMs === null ? null : round(level.costMs) })),
          referenceTolerance: round(reference.iterativeTolerance), referenceValue: round(reference.value), referenceRunId: reference.runId,
          errors,
          cost: { referenceCostMs: reference.costMs, baseCostMs, costGrowthFactor, ...(costReason ? { reason: costReason } : {}) },
        });
      }
    }
    return {
      kind: "iterative", fixed: group.fixed, qualified, reasons: [...new Set(reasons)],
      runs: group.runs.map(run => ({ id: run.id, meshSize: run.meshSize, timeStep: run.timeStep, iterativeTolerance: run.iterativeTolerance, usable: run.usable, reasons: run.reasons })),
      matchedTimes: matched.matchedTimes.map(round),
      unmatchedSamples: matched.unmatched.map(entry => ({ ...entry, time: round(entry.time) })),
      estimates,
      findings: sequenceFindings(`Iterative sequence at meshSize ${group.fixed.meshSize}, timeStep ${group.fixed.timeStep}`, [...new Set(reasons)], estimates.map(e => ({ samplingTime: e.samplingTime, status: e.status, ...(e.reason ? { reason: e.reason } : {}) }))),
    };
  });

  // Choose the common base configuration (finest spatial/temporal level plus
  // an iterative tolerance with a tighter supplied reference).
  const same = (a: number, b: number) => close(a, b, axisTolerance);
  const finestLevelOf = (seq: SpatialSequence | TemporalSequence): number | undefined => seq.estimates.find(estimate => estimate.levels.length > 0)?.levels[0]?.h;
  const findSpatialForBase = (b: BaseConfiguration): SpatialSequence | undefined =>
    spatialSequences.find(seq => seq.qualified
      && same(seq.fixed.timeStep, b.timeStep)
      && same(seq.fixed.iterativeTolerance, b.iterativeTolerance)
      && finestLevelOf(seq) !== undefined && same(finestLevelOf(seq)!, b.meshSize));
  const findTemporalForBase = (b: BaseConfiguration): TemporalSequence | undefined =>
    temporalSequences.find(seq => seq.qualified
      && same(seq.fixed.meshSize, b.meshSize)
      && same(seq.fixed.iterativeTolerance, b.iterativeTolerance)
      && finestLevelOf(seq) !== undefined && same(finestLevelOf(seq)!, b.timeStep));
  const findIterativeForBase = (b: BaseConfiguration, requireTighter = true): IterativeSequence | undefined =>
    iterativeSequences.find(seq => seq.qualified
      && same(seq.fixed.meshSize, b.meshSize)
      && same(seq.fixed.timeStep, b.timeStep)
      && seq.estimates.some(estimate =>
        (!requireTighter || (estimate.referenceTolerance !== null && estimate.referenceTolerance < b.iterativeTolerance * (1 - 1e-12)))
        && estimate.levels.some(level => same(level.iterativeTolerance, b.iterativeTolerance))
      ));

  const baseCandidates: Array<{ base: BaseConfiguration; spatial: SpatialSequence; temporal: TemporalSequence; iterative: IterativeSequence }> = [];
  if (explicitBase) {
    const spatial = findSpatialForBase(explicitBase);
    const temporal = findTemporalForBase(explicitBase);
    const iterative = findIterativeForBase(explicitBase, false);
    if (spatial && temporal && iterative) baseCandidates.push({ base: explicitBase, spatial, temporal, iterative });
  } else {
    for (const spatial of spatialSequences) {
      if (!spatial.qualified) continue;
      const finest = finestLevelOf(spatial);
      if (finest === undefined) continue;
      const candidateBase: BaseConfiguration = { meshSize: finest, timeStep: spatial.fixed.timeStep, iterativeTolerance: spatial.fixed.iterativeTolerance };
      const temporal = findTemporalForBase(candidateBase);
      const iterative = findIterativeForBase(candidateBase);
      if (temporal && iterative) baseCandidates.push({ base: candidateBase, spatial, temporal, iterative });
    }
  }
  const uniqueBases = new Map<string, { base: BaseConfiguration; spatial: SpatialSequence; temporal: TemporalSequence; iterative: IterativeSequence }>();
  for (const candidate of baseCandidates) {
    const key = `${candidate.base.meshSize}|${candidate.base.timeStep}|${candidate.base.iterativeTolerance}`;
    if (!uniqueBases.has(key)) uniqueBases.set(key, candidate);
  }
  const selected = [...uniqueBases.values()].sort((a, b) =>
    a.base.meshSize - b.base.meshSize || a.base.timeStep - b.base.timeStep || a.base.iterativeTolerance - b.base.iterativeTolerance
  )[0];
  const base = explicitBase ?? selected?.base ?? null;
  let baseSelectionReason: string | undefined;
  if (!base) baseSelectionReason = "No common base configuration has qualified spatial, temporal and iterative sequences at one matched physical time.";
  else if (explicitBase && !selected) baseSelectionReason = "The explicit base configuration does not have qualified spatial, temporal and iterative sequences with the required finest/tighter levels.";

  const interactions: ErrorInteraction[] = [];
  const collectInteractions = (
    sequences: Array<SpatialSequence | TemporalSequence>,
    kind: ErrorInteraction["kind"],
    fixedKey: "timeStep" | "meshSize",
    descriptions: string
  ): void => {
    const estimates = sequences.flatMap(seq => seq.estimates.map(estimate => ({
      fixed: (seq.fixed as Record<string, number>)[fixedKey],
      tolerance: seq.fixed.iterativeTolerance,
      estimate,
    }))).filter(entry => entry.estimate.status === "estimated");
    const times = [...new Set(estimates.map(entry => entry.estimate.samplingTime))];
    for (const time of times) {
      const atTime = estimates.filter(entry => close(entry.estimate.samplingTime, time, timeTolerance));
      const tolerances = [...new Set(atTime.map(entry => entry.tolerance))];
      for (const tolerance of tolerances) {
        const group = atTime.filter(entry => close(entry.tolerance, tolerance, axisTolerance))
          .sort((a, b) => a.fixed - b.fixed);
        if (group.length < 2) continue;
        const errors = group.map(entry => entry.estimate.conservativeError!);
        const maxError = Math.max(...errors), minError = Math.min(...errors);
        const strong = maxError > minError * interactionRatio + (minError === 0 ? interactionRatio * 1e-15 : 0);
        const ratio = minError > 0 ? round(maxError / minError) : null;
        const levels = group.map(entry => ({
          fixedAxisValue: entry.fixed,
          errorEstimate: entry.estimate.conservativeError!,
          relativeErrorPercent: entry.estimate.relativeErrorPercent,
        }));
        const note = strong
          ? `Strong interaction: ${descriptions} error varies by ${ratio === null ? "more than the threshold" : `a factor of ${ratio}`} across ${fixedKey === "timeStep" ? "timeStep" : "meshSize"} values at time ${round(time)} (threshold ${interactionRatio}); refine the other axis before trusting a one-axis estimate.`
          : `No strong interaction: ${descriptions} error varies within the ${interactionRatio}× threshold across ${fixedKey === "timeStep" ? "timeStep" : "meshSize"} values at time ${round(time)}.`;
        interactions.push({
          kind, samplingTime: round(time), iterativeTolerance: round(tolerance),
          descriptions, levels, ratio, threshold: interactionRatio, strong, note,
        });
        if (strong) findings.push(note);
      }
    }
  };
  collectInteractions(spatialSequences, "spatial-across-time-steps", "timeStep", "spatial");
  collectInteractions(temporalSequences, "temporal-across-mesh-sizes", "meshSize", "temporal");

  const budgets: ErrorBudget[] = [];
  if (base) {
    const spatialSeq = baseCandidates.find(c => same(c.base.meshSize, base.meshSize) && same(c.base.timeStep, base.timeStep) && same(c.base.iterativeTolerance, base.iterativeTolerance))?.spatial
      ?? findSpatialForBase(base);
    const temporalSeq = baseCandidates.find(c => same(c.base.meshSize, base.meshSize) && same(c.base.timeStep, base.timeStep) && same(c.base.iterativeTolerance, base.iterativeTolerance))?.temporal
      ?? findTemporalForBase(base);
    const iterativeSeq = baseCandidates.find(c => same(c.base.meshSize, base.meshSize) && same(c.base.timeStep, base.timeStep) && same(c.base.iterativeTolerance, base.iterativeTolerance))?.iterative
      ?? findIterativeForBase(base, false);
    const matchedTimeSet = (seq: SpatialSequence | TemporalSequence | IterativeSequence | undefined, time: number): boolean =>
      !!seq?.matchedTimes.some(candidate => close(candidate, time, timeTolerance));
    const candidateTimes = [...new Set([
      ...(spatialSeq?.matchedTimes ?? []),
      ...(temporalSeq?.matchedTimes ?? []),
      ...(iterativeSeq?.matchedTimes ?? []),
    ])].sort((a, b) => a - b);
    for (const time of candidateTimes) {
      // Only budget times present in every sequence that belongs to the base.
      if (!matchedTimeSet(spatialSeq, time) || !matchedTimeSet(temporalSeq, time) || !matchedTimeSet(iterativeSeq, time)) continue;
      const spatialEstimate = spatialSeq!.estimates.find(estimate => close(estimate.samplingTime, time, timeTolerance));
      const temporalEstimate = temporalSeq!.estimates.find(estimate => close(estimate.samplingTime, time, timeTolerance));
      const iterativeEstimate = iterativeSeq!.estimates.find(estimate => close(estimate.samplingTime, time, timeTolerance));
      const spatialContribution = ((): BudgetContribution => {
        if (!spatialEstimate || spatialEstimate.status !== "estimated") {
          return { axis: "spatial", available: false, reason: spatialEstimate?.reason ?? "Spatial estimate is unavailable at this sampling time.", errorEstimate: null, relativeErrorPercent: null, meetsTarget: null };
        }
        const measure = targetTolerance.kind === "absolute" ? spatialEstimate.conservativeError! : spatialEstimate.relativeErrorPercent;
        return {
          axis: "spatial", available: measure !== null, ...(measure === null ? { reason: "Finest spatial value is zero; relative GCI is undefined." } : {}),
          errorEstimate: spatialEstimate.conservativeError, relativeErrorPercent: spatialEstimate.relativeErrorPercent,
          meetsTarget: measure === null ? null : measure <= targetTolerance.value,
          detail: { observedOrder: spatialEstimate.observedOrder, gciPercent: spatialEstimate.gciPercent },
        };
      })();
      const temporalContribution = ((): BudgetContribution => {
        if (!temporalEstimate || temporalEstimate.status !== "estimated") {
          return { axis: "temporal", available: false, reason: temporalEstimate?.reason ?? "Temporal estimate is unavailable at this sampling time.", errorEstimate: null, relativeErrorPercent: null, meetsTarget: null };
        }
        const measure = targetTolerance.kind === "absolute" ? temporalEstimate.conservativeError! : temporalEstimate.relativeErrorPercent;
        return {
          axis: "temporal", available: measure !== null, ...(measure === null ? { reason: "Finest temporal value is zero; relative GCI is undefined." } : {}),
          errorEstimate: temporalEstimate.conservativeError, relativeErrorPercent: temporalEstimate.relativeErrorPercent,
          meetsTarget: measure === null ? null : measure <= targetTolerance.value,
          detail: { observedOrder: temporalEstimate.observedOrder, gciPercent: temporalEstimate.gciPercent },
        };
      })();
      const iterativeContribution = ((): BudgetContribution => {
        if (!iterativeEstimate || iterativeEstimate.status !== "estimated") {
          return { axis: "iterative", available: false, reason: iterativeEstimate?.reason ?? "Iterative estimate is unavailable at this sampling time.", errorEstimate: null, relativeErrorPercent: null, meetsTarget: null };
        }
        const errorAtBase = iterativeEstimate.errors.find(error => close(error.iterativeTolerance, base.iterativeTolerance, axisTolerance));
        if (!errorAtBase) {
          const referenceTol = iterativeEstimate.referenceTolerance;
          return {
            axis: "iterative", available: false,
            reason: referenceTol !== null && referenceTol >= base.iterativeTolerance
              ? "Base iterative tolerance is already the tightest supplied tolerance; add a tighter tolerance reference to measure iterative error."
              : "No iterative error is available for the base tolerance.",
            errorEstimate: null, relativeErrorPercent: null, meetsTarget: null,
          };
        }
        const measure = targetTolerance.kind === "absolute" ? errorAtBase.errorEstimate : errorAtBase.relativeErrorPercent;
        return {
          axis: "iterative", available: measure !== null,
          ...(measure === null ? { reason: errorAtBase.relativeErrorReason ?? "Relative iterative error is undefined." } : {}),
          errorEstimate: errorAtBase.errorEstimate, relativeErrorPercent: errorAtBase.relativeErrorPercent,
          ...(errorAtBase.relativeErrorReason ? { relativeErrorReason: errorAtBase.relativeErrorReason } : {}),
          meetsTarget: measure === null ? null : measure <= targetTolerance.value,
          detail: { iterativeTolerance: base.iterativeTolerance, referenceTolerance: iterativeEstimate.referenceTolerance ?? undefined },
        };
      })();
      const contributions = [spatialContribution, temporalContribution, iterativeContribution];
      const complete = contributions.every(contribution => contribution.available && (targetTolerance.kind === "absolute" ? contribution.errorEstimate !== null : contribution.relativeErrorPercent !== null));
      const measures = contributions.map(contribution => targetTolerance.kind === "absolute" ? contribution.errorEstimate : contribution.relativeErrorPercent);
      const combined = complete ? measures.reduce<number>((sum, value) => sum + (value as number), 0) : null;
      const withinTolerance = complete && combined !== null ? combined <= targetTolerance.value : null;
      let dominantAxis: ErrorBudget["dominantAxis"] = null;
      let dominantSharePercent: number | null = null;
      if (complete && combined !== null && combined > 0) {
        let bestIndex = 0;
        measures.forEach((measure, index) => { if ((measure as number) > (measures[bestIndex] as number)) bestIndex = index; });
        dominantAxis = contributions[bestIndex].axis;
        dominantSharePercent = round(((measures[bestIndex] as number) / combined) * 100);
      } else if (complete && combined === 0) {
        dominantAxis = null;
        dominantSharePercent = null;
      }
      const strongInteraction = interactions.some(interaction => interaction.strong && close(interaction.samplingTime, time, timeTolerance));
      let recommendation: RefinementRecommendation | null = null;
      let status: ErrorBudget["status"];
      let reason: string | undefined;
      if (!complete) {
        status = "incomplete";
        const unavailable = contributions.filter(contribution => !contribution.available).map(contribution => `${contribution.axis}: ${contribution.reason ?? "unavailable"}`);
        reason = `Error budget is incomplete; ${unavailable.join("; ")}`;
        findings.push(`Error budget at time ${round(time)} is incomplete: ${unavailable.join("; ")}`);
      } else if (withinTolerance) {
        status = "within-tolerance";
        reason = `Combined linear ${targetTolerance.kind === "absolute" ? "absolute" : "relative-percent"} error budget ${round(combined!)} <= target ${targetTolerance.value}; stop refining at this configuration.`;
      } else {
        status = "refine";
        reason = `Combined linear ${targetTolerance.kind === "absolute" ? "absolute" : "relative-percent"} error budget ${round(combined!)} exceeds target ${targetTolerance.value}; dominant measured contribution is ${dominantAxis}${dominantSharePercent !== null ? ` (${dominantSharePercent}% of budget)` : ""}.`;
        findings.push(`Error budget at time ${round(time)} exceeds target: ${reason}`);
        if (strongInteraction) findings.push(`A strong spatial-temporal interaction is flagged at time ${round(time)}; consider refining both space and time or verifying the interaction before trusting a single-axis projection.`);
        if (dominantAxis === "spatial" || dominantAxis === "temporal") {
          const estimate = dominantAxis === "spatial" ? spatialEstimate! : temporalEstimate!;
          const sequence = dominantAxis === "spatial" ? spatialSeq! : temporalSeq!;
          const levels = estimate.levels;
          const hFine = levels[0].h;
          const hPrevious = levels[1].h;
          const refinementRatio = hPrevious / hFine;
          const observedOrder = estimate.observedOrder;
          const predictedNextError = observedOrder !== null && observedOrder > 0
            ? round(estimate.conservativeError! / Math.pow(refinementRatio, observedOrder))
            : null;
          const currentRun = runs.find(run => run.id === levels[0].runId);
          const previousRun = runs.find(run => run.id === levels[1].runId);
          const currentCost = currentRun?.costMs ?? null;
          const previousCost = previousRun?.costMs ?? null;
          let costGrowth: number | null = null;
          let costReason: string | undefined;
          if (currentCost === null || previousCost === null) costReason = "Measured cost is missing for the finest and previous levels.";
          else if (!(previousCost > 0)) costReason = "Previous level cost is zero; cost growth is undefined.";
          else costGrowth = round(currentCost / previousCost);
          recommendation = {
            axis: dominantAxis,
            action: dominantAxis === "spatial" ? "refine-mesh" : "reduce-time-step",
            currentError: measureOf(contributions.find(contribution => contribution.axis === dominantAxis)!, targetTolerance.kind),
            targetTolerance: targetTolerance.value,
            predictedNextError,
            ...(predictedNextError === null ? { predictedNextErrorReason: "Observed order is not positive/finite; next-error projection is withheld." } : {}),
            observedOrder,
            refinementRatio: round(refinementRatio),
            currentCostMs: currentCost,
            costGrowthFactor: costGrowth,
            predictedNextCostMs: currentCost !== null && costGrowth !== null ? round(currentCost * costGrowth) : null,
            ...(costReason ? { costReason } : {}),
            basis: `Next error projects the finest ${dominantAxis} error through the observed order ${observedOrder ?? "n/a"} with the last refinement ratio ${round(refinementRatio)}; next cost multiplies the finest measured cost by the measured cost growth between the finest two ${dominantAxis} levels.${strongInteraction ? " A strong interaction was flagged; refine both axes if it persists." : ""}`,
          };
        } else if (dominantAxis === "iterative") {
          const measure = measureOf(contributions.find(contribution => contribution.axis === "iterative")!, targetTolerance.kind);
          const otherContributions = [spatialContribution, temporalContribution].map(contribution => targetTolerance.kind === "absolute" ? contribution.errorEstimate! : contribution.relativeErrorPercent!);
          const otherSum = otherContributions.reduce((sum, value) => sum + value, 0);
          const allowable = targetTolerance.value - otherSum;
          let suggestedTolerance: number | null = null;
          let predictedNextError: number | null = null;
          let errorReason: string | undefined;
          if (allowable <= 0) {
            errorReason = "Other contributions already meet or exceed the target; tightening the iterative tolerance alone cannot reach the target.";
            findings.push(`Iterative tolerance is the largest single contribution but the other error components already use the target (${round(otherSum)} >= ${targetTolerance.value}); refine spatial/temporal axes too or instead.`);
          } else if (measure > 0) {
            const factor = allowable / measure;
            suggestedTolerance = base.iterativeTolerance * factor;
            predictedNextError = round(allowable);
          } else errorReason = "Current iterative error measure is zero; no tolerance-tightening projection is available.";
          const iterativeEstimateForCost = iterativeEstimate!;
          const baseErrorAtTolerance = iterativeEstimateForCost.errors.find(error => close(error.iterativeTolerance, base.iterativeTolerance, axisTolerance));
          const tightestCost = iterativeEstimateForCost.cost.referenceCostMs;
          const baseCost = baseErrorAtTolerance?.costMs ?? iterativeEstimateForCost.cost.baseCostMs;
          let costGrowth: number | null = null;
          let costReason: string | undefined;
          if (tightestCost === null || baseCost === null) costReason = "Measured cost is missing for the tightest and/or base tolerance level.";
          else if (!(baseCost > 0)) costReason = "Base tolerance cost is zero; cost growth is undefined.";
          else costGrowth = round(tightestCost / baseCost);
          recommendation = {
            axis: "iterative",
            action: "tighten-linear-tolerance",
            currentError: measure,
            targetTolerance: targetTolerance.value,
            predictedNextError,
            ...(errorReason ? { predictedNextErrorReason: errorReason } : {}),
            ...(suggestedTolerance !== null ? { suggestedIterativeTolerance: round(suggestedTolerance) } : {}),
            currentCostMs: baseCost,
            costGrowthFactor: costGrowth,
            predictedNextCostMs: baseCost !== null && costGrowth !== null ? round(baseCost * costGrowth) : null,
            ...(costReason ? { costReason } : {}),
            basis: "Iterative error is the difference between the base tolerance value and the tightest supplied tolerance reference; the suggested tolerance assumes first-order dependence of the error on tolerance (newTolerance = baseTolerance × allowableBudget / currentError), and predicted next cost multiplies the base-tolerance measured cost by the measured cost ratio between the tightest and base tolerance levels.",
          };
        }
      }
      budgets.push({
        samplingTime: round(time), base, contributions, complete,
        combinedErrorEstimate: combined === null ? null : round(combined),
        combinedErrorUnit: targetTolerance.kind,
        withinTolerance, status, dominantAxis, dominantSharePercent,
        targetTolerance, recommendation, ...(reason ? { reason } : {}),
        interactionFlagged: strongInteraction,
      });
    }
  }
  for (const sequence of [...spatialSequences, ...temporalSequences, ...iterativeSequences]) findings.push(...sequence.findings);
  if (!budgets.length) {
    findings.push(baseSelectionReason ?? "No matched physical time has all three spatial, temporal and iterative contributions for the base configuration.");
  }
  if (base) findings.push(`Base configuration selected: meshSize=${base.meshSize}, timeStep=${base.timeStep}, iterativeTolerance=${base.iterativeTolerance}${explicitBase ? " (explicit)" : " (auto-selected most refined common candidate)"}.`);

  return {
    version: 1,
    ...(quantity ? { quantity } : {}),
    ...(unit ? { unit } : {}),
    base,
    ...(baseSelectionReason ? { baseSelectionReason } : {}),
    targetTolerance,
    sequences: { spatial: spatialSequences, temporal: temporalSequences, iterative: iterativeSequences },
    budgets,
    interactions,
    findings: [...new Set(findings)],
    formula: "Spatial and temporal sequences reuse Richardson/GCI: for h_fine < h_medium < h_coarse, observed order p solves |(f_coarse - f_medium)/(f_medium - f_fine)| = r21^p (r32^p - 1)/(r21^p - 1); correction = (f_medium - f_fine)/(r21^p - 1); extrapolated = f_fine - correction; conservativeError = 1.25 × |f_fine - extrapolated| and gciPercent = 125 × |correction/f_fine|. Iterative sequence error at tolerance t is |value(t) - value(t_tightest)| (relative error divided by |value(t_tightest)|, near-zero guarded). At each common physical time the budget linearly sums the spatial conservative error, temporal conservative error and iterative error at the base configuration (absolute or relative-percent per the target); withinTolerance when the sum <= target. The dominant axis is the largest single contribution. Next-error projection for spatial/temporal divides the current error by refinementRatio^p; for iterative it solves newTolerance = baseTolerance × allowable/currentError under a first-order assumption; next cost multiplies current measured cost by the measured cost growth between the relevant levels.",
    assumptions: [
      "Each run declares its own meshSize, timeStep and iterativeTolerance; spatial sequences hold timeStep and iterativeTolerance fixed, temporal sequences hold meshSize and iterativeTolerance fixed, and iterative sequences hold meshSize and timeStep fixed within axisTolerance.",
      "Runs with non-succeeded state, compatible=false, no finite samples or repeated/insufficient distinct levels are excluded/named; physical sampling times are matched across all usable levels of a sequence within timeTolerance and unmatched samples are excluded rather than interpolated.",
      "Spatial and temporal error bands conservatively include the 1.25 factor-of-safety GCI; iterative error is the absolute difference to the tightest supplied tolerance with relative error against that tightest value (near-zero guarded). The total is a linear sum of these contributions, not a statistical combination, and the target tolerance is compared in the declared absolute or relative-percent unit.",
      "The common base configuration must be the finest mesh and time level of the qualified spatial/temporal sequences and an iterative tolerance with a strictly tighter supplied reference; when omitted, the most refined common candidate is auto-selected and reported.",
      "Strong interactions are flagged when spatial error across different timeSteps (at fixed iterativeTolerance) or temporal error across different meshSizes (at fixed iterativeTolerance) varies by more than interactionRatio (default 2×) at a common time; absence of a flagged interaction is not proof of independence.",
      "Recommendations are projections from measured error trends and measured wall/solve cost ratios (wallMs preferred over solveMs): spatial/temporal next error uses the observed order and last refinement ratio, iterative next tolerance assumes first-order error in tolerance, and missing cost or order yields a stated reason instead of an invented number.",
      "Manufactured transient fields with known space/time orders and a deliberately loose linear tolerance are useful verification fixtures: spatial/temporal Richardson should recover their orders while the iterative axis exposes the tolerance-induced quantity error.",
    ],
    exclusions: [
      "No solver, mesh generator, linear solver or result parser is run; runs, samples, tolerances and costs are caller-supplied records and no value is recomputed.",
      "No sampling-time interpolation, unit conversion, error cancellation between axes (RSS/random combination) or statistical confidence interval is computed; the linear budget is conservative bookkeeping only.",
      "The dominant axis and recommendation do not prove solver convergence or mesh quality; they depend on the supplied metadata, Richardson asymptotic assumptions, the observed order and measured costs.",
      "A strong interaction flag names an observed dependence across sequences; it does not identify its physical cause or certify that refining both axes will resolve it.",
      "Nonlinear, topology, contact-state or solver-revision changes between runs are not detected here; incompatible runs should be filtered or separated by the caller before budgeting.",
    ],
  };
}

function measureOf(contribution: BudgetContribution, kind: "absolute" | "relativePercent"): number {
  return kind === "absolute" ? contribution.errorEstimate! : contribution.relativeErrorPercent!;
}

export function errorBudgetTool(): AppTool {
  return {
    name: "app__run_error_budget",
    description:
      "Read-only spatial, temporal and iterative error-budget orchestration over explicit runs declaring meshSize, timeStep, iterativeTolerance, samples and optional measured cost. Isolates spatial sequences (fixed timeStep/tolerance, varying meshSize), temporal sequences (fixed meshSize/tolerance, varying timeStep) and iterative sequences (fixed meshSize/timeStep, varying tolerance); reuses Richardson/GCI for spatial/temporal conservative error and GCI with observed order and withholding of oscillatory/non-asymptotic results; measures iterative error against the tightest supplied tolerance. For the common base configuration (explicit or auto-selected most refined) and common physical times, returns spatial/temporal/iterative contributions, a linear error budget vs an explicit absolute or relativePercent target (incomplete budgets never pass), dominant share, strong spatial-temporal interaction flags across timeSteps/meshSizes, and a next-refinement recommendation with predicted error and measured cost growth (or stated reasons). Never solves, reads or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["runs", "targetTolerance"],
      properties: {
        quantity: { type: "string", description: "Optional quantity label." },
        unit: { type: "string", description: "Optional quantity unit label, echoed only." },
        targetTolerance: {
          type: "object", additionalProperties: false, required: ["value", "kind"],
          properties: { value: { type: "number", exclusiveMinimum: 0 }, kind: { type: "string", enum: ["absolute", "relativePercent"] } },
        },
        base: {
          type: "object", additionalProperties: false, required: ["meshSize", "timeStep", "iterativeTolerance"],
          properties: {
            meshSize: { type: "number", exclusiveMinimum: 0 },
            timeStep: { type: "number", exclusiveMinimum: 0 },
            iterativeTolerance: { type: "number", exclusiveMinimum: 0 },
          },
        },
        timeTolerance: { type: "number", minimum: 0 },
        axisTolerance: { type: "number", minimum: 0 },
        orderTolerance: { type: "number", exclusiveMinimum: 0 },
        interactionRatio: { type: "number", minimum: 1 },
        runs: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "meshSize", "timeStep", "iterativeTolerance", "samples"],
            properties: {
              id: { type: "string", minLength: 1 },
              meshSize: { type: "number", exclusiveMinimum: 0 },
              timeStep: { type: "number", exclusiveMinimum: 0 },
              iterativeTolerance: { type: "number", exclusiveMinimum: 0 },
              state: { type: "string", enum: ["succeeded", "failed", "diverged"] },
              compatible: { type: "boolean" },
              cost: {
                type: "object", additionalProperties: false,
                properties: {
                  wallMs: { type: "number", minimum: 0 },
                  solveMs: { type: "number", minimum: 0 },
                  dofs: { type: "integer", minimum: 1 },
                },
              },
              samples: {
                type: "array", minItems: 1, maxItems: 10000,
                items: {
                  type: "object", additionalProperties: false, required: ["time", "value"],
                  properties: { time: { type: "number" }, value: { type: ["number", "null"] } },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateErrorBudget(args as unknown as ErrorBudgetOptions),
  };
}
