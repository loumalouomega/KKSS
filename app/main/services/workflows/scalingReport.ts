/**
 * Strong/weak scaling and cost report over repeated benchmark measurements
 * (pure, Electron-free).
 *
 * Warm-up rows are excluded; repeated timings for one configuration are
 * summarized by median with their range kept visible. Solve, setup and output
 * phases stay separate, and total time/core-hours exist only when every repeat
 * recorded all three phases. Missing remote or optional metrics stay null with
 * a stated reason. No allocation is recommended as a fact: the next-size
 * projection is an explicit estimate extrapolated from the last measured
 * efficiency interval.
 */
import type { AppTool } from "../chat/appTools";

export type ScalingMode = "strong" | "weak";

export interface ScalingMeasurement {
  id: string;
  caseName?: string;
  mode: ScalingMode;
  workers: number;
  setupMs?: number;
  solveMs: number;
  outputMs?: number;
  queueDelayMs?: number;
  peakMemoryBytes?: number;
  /** Per-worker/rank cell counts; imbalance is max / mean. */
  partitionCells?: number[];
  /** Total work units for this run; enables weak-scaling throughput speedup. */
  workUnits?: number;
  /** Rehearsal/warm-up row: excluded from statistics and counted separately. */
  warmup?: boolean;
}

export interface ScalingReportOptions {
  measurements: ScalingMeasurement[];
  /** Efficiency below this threshold is reported as a bottleneck; default 0.75. */
  efficiencyThreshold?: number;
  /** Partition max/mean above this is reported; default 1.1. */
  imbalanceThreshold?: number;
  /** Queue delay above this fraction of total wall time is reported; default 0.25. */
  queueDelayFraction?: number;
}

export interface MetricMissing {
  field: string;
  reason: string;
}

export interface ScalingConfigSummary {
  caseName: string;
  mode: ScalingMode;
  workers: number;
  repeats: number;
  warmupsExcluded: number;
  solveMs: number;
  setupMs: number | null;
  outputMs: number | null;
  totalMs: number | null;
  timingSpread: { solveMinMs: number; solveMaxMs: number; solveMeanMs: number; solveRelativeRange: number };
  phaseSharesPercent: { setup: number | null; solve: number | null; output: number | null };
  coreHours: { solve: number; total: number | null };
  queueDelayMs: number | null;
  peakMemoryBytes: number | null;
  partitionImbalance: number | null;
  partitionWorkersMatch: boolean | null;
  workUnits: number | null;
  missing: MetricMissing[];
  partial: string[];
}

export interface ScalingRow {
  caseName: string;
  mode: ScalingMode;
  workers: number;
  solveSpeedup: number | null;
  solveEfficiency: number | null;
  throughputSpeedup: number | null;
  totalSpeedup: number | null;
  totalEfficiency: number | null;
  incrementalSolveEfficiency: number | null;
  projectedSolveMs: number | null;
  projectedSolveCoreHours: number | null;
  reasons: Record<string, string>;
}

export interface ScalingGroup {
  caseName: string;
  mode: ScalingMode;
  baselineWorkers: number;
  workers: number[];
  projectionWorkers: number;
  projectionBasis: string;
  bottlenecks: string[];
}

export interface ScalingReport {
  version: 1;
  configs: ScalingConfigSummary[];
  rows: ScalingRow[];
  groups: ScalingGroup[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const finiteOptional = (value: unknown, name: string): number | undefined => {
  if (value === undefined) return undefined;
  if (!finite(value)) throw new Error(`${name} must be a finite number when given.`);
  return value;
};
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function parseMeasurements(raw: unknown): ScalingMeasurement[] {
  if (!Array.isArray(raw)) throw new Error("measurements must be an array.");
  if (raw.length < 1) throw new Error("measurements needs at least one row.");
  if (raw.length > 5000) throw new Error("measurements is limited to 5000 rows.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`measurements[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id.trim() || row.id.length > 120) throw new Error(`measurements[${index}].id must be a non-empty string of at most 120 characters.`);
    const id = row.id.trim();
    if (seen.has(id)) throw new Error(`Duplicate measurement id "${id}".`);
    seen.add(id);
    const caseName = row.caseName === undefined ? "default" : typeof row.caseName === "string" && row.caseName.trim() ? row.caseName.trim() : undefined;
    if (!caseName || caseName.length > 120) throw new Error(`measurements[${index}].caseName must be a non-empty string of at most 120 characters when given.`);
    if (row.mode !== "strong" && row.mode !== "weak") throw new Error(`measurements[${index}].mode must be strong or weak.`);
    if (typeof row.workers !== "number" || !Number.isInteger(row.workers) || row.workers < 1 || row.workers > 100000) throw new Error(`measurements[${index}].workers must be a positive integer.`);
    if (!positive(row.solveMs)) throw new Error(`measurements[${index}].solveMs must be a positive finite number.`);
    const setupMs = finiteOptional(row.setupMs, `measurements[${index}].setupMs`);
    const outputMs = finiteOptional(row.outputMs, `measurements[${index}].outputMs`);
    if (setupMs !== undefined && setupMs < 0) throw new Error(`measurements[${index}].setupMs must be non-negative.`);
    if (outputMs !== undefined && outputMs < 0) throw new Error(`measurements[${index}].outputMs must be non-negative.`);
    const queueDelayMs = finiteOptional(row.queueDelayMs, `measurements[${index}].queueDelayMs`);
    if (queueDelayMs !== undefined && queueDelayMs < 0) throw new Error(`measurements[${index}].queueDelayMs must be non-negative.`);
    const peakMemoryBytes = finiteOptional(row.peakMemoryBytes, `measurements[${index}].peakMemoryBytes`);
    if (peakMemoryBytes !== undefined && peakMemoryBytes < 0) throw new Error(`measurements[${index}].peakMemoryBytes must be non-negative.`);
    let partitionCells: number[] | undefined;
    if (row.partitionCells !== undefined) {
      if (!Array.isArray(row.partitionCells) || row.partitionCells.length < 1 || row.partitionCells.length > 100000) throw new Error(`measurements[${index}].partitionCells must be a non-empty array of positive numbers.`);
      for (const value of row.partitionCells) if (!positive(value)) throw new Error(`measurements[${index}].partitionCells must contain positive finite numbers.`);
      partitionCells = row.partitionCells as number[];
    }
    const workUnits = finiteOptional(row.workUnits, `measurements[${index}].workUnits`);
    if (workUnits !== undefined && workUnits <= 0) throw new Error(`measurements[${index}].workUnits must be a positive finite number.`);
    if (row.warmup !== undefined && typeof row.warmup !== "boolean") throw new Error(`measurements[${index}].warmup must be a boolean when given.`);
    return {
      id, caseName, mode: row.mode, workers: row.workers, solveMs: row.solveMs,
      ...(setupMs !== undefined ? { setupMs } : {}), ...(outputMs !== undefined ? { outputMs } : {}),
      ...(queueDelayMs !== undefined ? { queueDelayMs } : {}), ...(peakMemoryBytes !== undefined ? { peakMemoryBytes } : {}),
      ...(partitionCells ? { partitionCells } : {}), ...(workUnits !== undefined ? { workUnits } : {}),
      ...(row.warmup === true ? { warmup: true } : {}),
    };
  });
}

function summarizeConfig(caseName: string, mode: ScalingMode, workers: number, allRepeats: ScalingMeasurement[], warmups: number): ScalingConfigSummary {
  const repeats = allRepeats;
  const missing: MetricMissing[] = [];
  const partial: string[] = [];
  const solveValues = repeats.map(row => row.solveMs);
  const solveMedian = median(solveValues);
  const solveMean = solveValues.reduce((sum, value) => sum + value, 0) / solveValues.length;
  const solveMin = Math.min(...solveValues), solveMax = Math.max(...solveValues);

  const completeOptional = (field: "setupMs" | "outputMs" | "queueDelayMs" | "peakMemoryBytes" | "workUnits"): number | undefined => {
    const values = repeats.map(row => row[field]);
    const defined = values.filter((value): value is number => value !== undefined);
    if (!defined.length) {
      missing.push({ field, reason: `${field} was not recorded for any repeat.` });
      return undefined;
    }
    if (defined.length !== repeats.length) {
      partial.push(field);
      missing.push({ field, reason: `${field} was recorded for ${defined.length} of ${repeats.length} repeats, so it is withheld rather than summarized.` });
      return undefined;
    }
    return median(defined);
  };

  const setupMs = completeOptional("setupMs") ?? null;
  const outputMs = completeOptional("outputMs") ?? null;
  const queueDelayMs = completeOptional("queueDelayMs") ?? null;
  const peakMemoryBytes = completeOptional("peakMemoryBytes") ?? null;
  const workUnits = completeOptional("workUnits") ?? null;

  let totalMs: number | null = null;
  if (repeats.every(row => row.setupMs !== undefined && row.outputMs !== undefined)) {
    totalMs = median(repeats.map(row => row.setupMs! + row.solveMs + row.outputMs!));
  } else {
    const recorded = repeats.filter(row => row.setupMs !== undefined && row.outputMs !== undefined).length;
    if (recorded === 0 && missing.some(entry => entry.field === "setupMs") && missing.some(entry => entry.field === "outputMs")) {
      missing.push({ field: "totalMs", reason: "setupMs and outputMs were not recorded; total requires setup + solve + output." });
    } else if (recorded > 0 && recorded < repeats.length) {
      partial.push("totalMs");
      missing.push({ field: "totalMs", reason: `setupMs/outputMs were recorded for ${recorded} of ${repeats.length} repeats; total is withheld.` });
    } else {
      missing.push({ field: "totalMs", reason: "At least one repeat is missing setupMs/outputMs; total requires all three phases on every repeat." });
    }
  }

  let partitionImbalance: number | null = null;
  let partitionWorkersMatch: boolean | null = null;
  const partitionRows = repeats.map(row => row.partitionCells);
  if (partitionRows.every((cells): cells is number[] => Array.isArray(cells))) {
    const imbalances = partitionRows.map(cells => {
      const mean = cells.reduce((sum, value) => sum + value, 0) / cells.length;
      return Math.max(...cells) / mean;
    });
    partitionImbalance = median(imbalances);
    partitionWorkersMatch = partitionRows.every((cells, index) => cells.length === repeats[index].workers);
  } else if (partitionRows.some(cells => Array.isArray(cells))) {
    partial.push("partitionCells");
    missing.push({ field: "partitionCells", reason: "partitionCells was not recorded for every repeat." });
  } else {
    missing.push({ field: "partitionCells", reason: "partitionCells was not recorded." });
  }

  const phaseSum = setupMs !== null && outputMs !== null ? setupMs + solveMedian + outputMs : null;
  const phaseSharesPercent = {
    setup: phaseSum && setupMs !== null ? (setupMs / phaseSum) * 100 : null,
    solve: phaseSum ? (solveMedian / phaseSum) * 100 : null,
    output: phaseSum && outputMs !== null ? (outputMs / phaseSum) * 100 : null,
  };

  return {
    caseName, mode, workers,
    repeats: repeats.length,
    warmupsExcluded: warmups,
    solveMs: solveMedian,
    setupMs, outputMs, totalMs,
    timingSpread: { solveMinMs: solveMin, solveMaxMs: solveMax, solveMeanMs: solveMean, solveRelativeRange: solveMedian > 0 ? (solveMax - solveMin) / solveMedian : 0 },
    phaseSharesPercent,
    coreHours: { solve: workers * solveMedian / 3_600_000, total: totalMs === null ? null : workers * totalMs / 3_600_000 },
    queueDelayMs,
    peakMemoryBytes,
    partitionImbalance,
    partitionWorkersMatch,
    workUnits,
    missing,
    partial,
  };
}

export function assessScalingReport(options: ScalingReportOptions): ScalingReport {
  if (!options || typeof options !== "object") throw new Error("options must be an object.");
  const measurements = parseMeasurements(options.measurements);
  const efficiencyThreshold = options.efficiencyThreshold ?? 0.75;
  const imbalanceThreshold = options.imbalanceThreshold ?? 1.1;
  const queueDelayFraction = options.queueDelayFraction ?? 0.25;
  if (!finite(efficiencyThreshold) || efficiencyThreshold <= 0 || efficiencyThreshold > 1) throw new Error("efficiencyThreshold must be in (0, 1].");
  if (!finite(imbalanceThreshold) || imbalanceThreshold < 1) throw new Error("imbalanceThreshold must be at least 1.");
  if (!finite(queueDelayFraction) || queueDelayFraction < 0 || queueDelayFraction > 1) throw new Error("queueDelayFraction must be between 0 and 1.");

  const groupMap = new Map<string, { caseName: string; mode: ScalingMode; rows: ScalingMeasurement[] }>();
  for (const row of measurements) {
    const caseName = row.caseName ?? "default";
    const key = `${caseName}\0${row.mode}`;
    let group = groupMap.get(key);
    if (!group) { group = { caseName, mode: row.mode, rows: [] }; groupMap.set(key, group); }
    group.rows.push(row);
  }

  const configs: ScalingConfigSummary[] = [];
  const rows: ScalingRow[] = [];
  const groups: ScalingGroup[] = [];
  const findings: string[] = [];

  for (const group of [...groupMap.values()].sort((a, b) => a.caseName.localeCompare(b.caseName) || a.mode.localeCompare(b.mode))) {
    const nonWarmup = group.rows.filter(row => !row.warmup);
    if (!nonWarmup.length) throw new Error(`Benchmark group ${group.caseName} (${group.mode}) has only warm-up rows.`);
    const byWorkers = new Map<number, ScalingMeasurement[]>();
    for (const row of nonWarmup) {
      const list = byWorkers.get(row.workers) ?? [];
      list.push(row);
      byWorkers.set(row.workers, list);
    }
    const workers = [...byWorkers.keys()].sort((a, b) => a - b);
    const summaries = workers.map(workerCount => {
      const repeats = byWorkers.get(workerCount)!;
      const warmups = group.rows.filter(row => row.warmup === true && row.workers === workerCount).length;
      const summary = summarizeConfig(group.caseName, group.mode, workerCount, repeats, warmups);
      configs.push(summary);
      return summary;
    });
    const base = summaries[0];
    const groupRows: ScalingRow[] = [];
    const bottlenecks: string[] = [];
    for (let i = 0; i < summaries.length; i++) {
      const config = summaries[i];
      const reasons: Record<string, string> = {};
      const workerRatio = config.workers / base.workers;
      const solveTimeRatio = base.solveMs / config.solveMs;
      let solveSpeedup: number | null = null;
      let solveEfficiency: number | null = null;
      let throughputSpeedup: number | null = null;
      let totalSpeedup: number | null = null;
      let totalEfficiency: number | null = null;
      let incrementalSolveEfficiency: number | null = null;
      const solving = config.solveMs;
      if (group.mode === "strong") {
        solveSpeedup = solveTimeRatio;
        solveEfficiency = solveSpeedup / workerRatio;
        if (base.totalMs !== null && config.totalMs !== null) totalSpeedup = base.totalMs / config.totalMs;
        else reasons.totalSpeedup = "totalMs is unavailable on the baseline or this configuration (setupMs/outputMs missing).";
        if (base.totalMs !== null && config.totalMs !== null) totalEfficiency = totalSpeedup! / workerRatio;
        else reasons.totalEfficiency = reasons.totalSpeedup!;
      } else {
        solveEfficiency = solveTimeRatio;
        reasons.solveSpeedup = "Weak scaling compares constant time per worker; use solveEfficiency or throughputSpeedup with workUnits.";
        if (base.workUnits !== null && config.workUnits !== null) {
          throughputSpeedup = (config.workUnits / solving) / (base.workUnits / base.solveMs);
        } else {
          reasons.throughputSpeedup = "workUnits is unavailable on the baseline or this configuration; weak-scaling throughput speedup cannot be computed.";
        }
        if (base.totalMs !== null && config.totalMs !== null) totalEfficiency = base.totalMs / config.totalMs;
        else {
          const reason = "totalMs is unavailable on the baseline or this configuration (setupMs/outputMs missing).";
          reasons.totalEfficiency = reason;
        }
        if (base.workUnits !== null && config.workUnits !== null && base.totalMs !== null && config.totalMs !== null) totalSpeedup = (config.workUnits / config.totalMs) / (base.workUnits / base.totalMs);
        else reasons.totalSpeedup = "totalSpeedup requires both workUnits and complete setup/solve/output totals.";
      }
      if (i > 0) {
        const prev = summaries[i - 1];
        const previousRatio = prev.solveMs / config.solveMs;
        const workerStep = config.workers / prev.workers;
        incrementalSolveEfficiency = group.mode === "strong" ? previousRatio / workerStep : previousRatio;
        if (!(incrementalSolveEfficiency > 0) || !Number.isFinite(incrementalSolveEfficiency)) {
          incrementalSolveEfficiency = null;
          reasons.incrementalSolveEfficiency = "Time did not decrease in the expected direction between these two configurations.";
        }
      }
      const lastIncrement = i > 0 && incrementalSolveEfficiency !== null ? incrementalSolveEfficiency : null;
      const nextWorkers = i === summaries.length - 1 ? config.workers * 2 : null;
      let projectedSolveMs: number | null = null;
      let projectedSolveCoreHours: number | null = null;
      if (i === summaries.length - 1 && nextWorkers !== null) {
        if (lastIncrement !== null) {
          projectedSolveMs = group.mode === "strong"
            ? config.solveMs * (config.workers / nextWorkers) / lastIncrement
            : config.solveMs / lastIncrement;
          if (finite(projectedSolveMs) && projectedSolveMs > 0) projectedSolveCoreHours = nextWorkers * projectedSolveMs / 3_600_000;
          else { projectedSolveMs = null; reasons.projectedSolveMs = "Projection is not finite or positive."; }
        } else if (summaries.length < 2) {
          reasons.projectedSolveMs = "At least two measured worker counts are required to estimate the next allocation.";
        } else {
          reasons.projectedSolveMs = "No valid incremental efficiency is available between the two largest configurations.";
        }
      }
      const row: ScalingRow = {
        caseName: group.caseName, mode: group.mode, workers: config.workers,
        solveSpeedup: solveSpeedup !== null && Number.isFinite(solveSpeedup) ? solveSpeedup : null,
        solveEfficiency: solveEfficiency !== null && Number.isFinite(solveEfficiency) ? solveEfficiency : null,
        throughputSpeedup: throughputSpeedup !== null && Number.isFinite(throughputSpeedup) ? throughputSpeedup : null,
        totalSpeedup: totalSpeedup !== null && Number.isFinite(totalSpeedup) ? totalSpeedup : null,
        totalEfficiency: totalEfficiency !== null && Number.isFinite(totalEfficiency) ? totalEfficiency : null,
        incrementalSolveEfficiency,
        projectedSolveMs: i === summaries.length - 1 ? projectedSolveMs : null,
        projectedSolveCoreHours,
        reasons,
      };
      rows.push(row);
      groupRows.push(row);
      if (config.partitionWorkersMatch === false) bottlenecks.push(`At ${config.workers} workers, partitionCells has ${config.repeats} repeat(s) whose entry count differs from the worker count.`);
      if (i > 0) {
        const prevEff = groupRows[i - 1].solveEfficiency;
        if (prevEff !== null && row.solveEfficiency !== null && row.solveEfficiency < prevEff) {
          bottlenecks.push(`Solve efficiency falls from ${prevEff.toPrecision(4)} at ${summaries[i - 1].workers} workers to ${row.solveEfficiency.toPrecision(4)} at ${config.workers} workers.`);
        }
        if (lastIncrement !== null && lastIncrement < efficiencyThreshold) {
          bottlenecks.push(`Incremental solve efficiency from ${summaries[i - 1].workers} to ${config.workers} workers is ${lastIncrement.toPrecision(4)} (below ${efficiencyThreshold}).`);
        }
      }
      if (row.solveEfficiency !== null && row.solveEfficiency < efficiencyThreshold) {
        bottlenecks.push(`At ${config.workers} workers, solve efficiency is ${row.solveEfficiency.toPrecision(4)} (below the ${efficiencyThreshold} threshold).`);
      }
      if (config.partitionImbalance !== null && config.partitionImbalance > imbalanceThreshold) {
        bottlenecks.push(`At ${config.workers} workers, partition imbalance max/mean is ${config.partitionImbalance.toPrecision(4)} (above the ${imbalanceThreshold} threshold; the fullest worker slows the step).`);
      }
      if (config.queueDelayMs !== null && config.totalMs !== null && config.totalMs > 0 && config.queueDelayMs / config.totalMs > queueDelayFraction) {
        bottlenecks.push(`At ${config.workers} workers, queue delay is ${config.queueDelayMs.toPrecision(5)} ms (${(config.queueDelayMs / config.totalMs * 100).toPrecision(4)}% of total wall time).`);
      }
      if (config.setupMs !== null && config.phaseSharesPercent.setup !== null && config.phaseSharesPercent.setup > 20) {
        bottlenecks.push(`At ${config.workers} workers, setup is ${config.phaseSharesPercent.setup.toPrecision(4)}% of the reported phases (${config.setupMs.toPrecision(6)} ms).`);
      }
      if (config.outputMs !== null && config.phaseSharesPercent.output !== null && config.phaseSharesPercent.output > 20) {
        bottlenecks.push(`At ${config.workers} workers, output is ${config.phaseSharesPercent.output.toPrecision(4)}% of reported phases (${config.outputMs.toPrecision(6)} ms).`);
      }
      if (config.missing.length) findings.push(`${group.caseName} (${group.mode}, ${config.workers} workers): missing ${config.missing.map(entry => entry.field).join(", ")} kept null with reason(s): ${config.missing.map(entry => `${entry.field}: ${entry.reason}`).join(" ")}`);
      if (config.partial.length) findings.push(`${group.caseName} (${group.mode}, ${config.workers} workers): partial metrics withheld: ${config.partial.join(", ")}.`);
      if (config.warmupsExcluded) findings.push(`${group.caseName} (${group.mode}, ${config.workers} workers): ${config.warmupsExcluded} warm-up row(s) excluded from statistics.`);
    }
    const lastConfig = summaries[summaries.length - 1];
    const nextWorkers = lastConfig.workers * 2;
    const projectionBasis = "Estimate only: next-size solve time extrapolates the incremental efficiency between the two largest measured worker counts (strong scaling: ideal decrease by the worker ratio; weak scaling: constant solve time), and projected core-hours = nextWorkers x projected solve hours. It is not a measurement or a guarantee.";
    groups.push({
      caseName: group.caseName, mode: group.mode, baselineWorkers: base.workers, workers,
      projectionWorkers: nextWorkers, projectionBasis,
      bottlenecks: [...new Set(bottlenecks)],
    });
  }

  return {
    version: 1,
    configs,
    rows,
    groups,
    findings,
    formula: "For repeated rows of one (caseName, mode, workers): solveMs/setupMs/outputMs/totalMs are medians over non-warm-up repeats (totalMs = median of per-repeat setupMs + solveMs + outputMs when all three exist). Baseline is the lowest worker count per (caseName, mode). Strong scaling: solveSpeedup = baselineSolveMs / solveMs, solveEfficiency = solveSpeedup / (workers / baselineWorkers); totalSpeedup/totalEfficiency use totalMs analogously. Weak scaling: solveEfficiency = baselineSolveMs / solveMs (constant work per worker), throughputSpeedup = (workUnits / solveMs) / (baselineWorkUnits / baselineSolveMs) when workUnits exists; totalEfficiency = baselineTotalMs / totalMs. IncrementalSolveEfficiency compares consecutive configurations: (previousSolveMs / solveMs) / (workers / previousWorkers) for strong and previousSolveMs / solveMs for weak. Core-hours = workers * median wall hours / 1 (hours = ms / 3600000); solve core-hours always, total core-hours only with complete phases. Partition imbalance = max(cells) / mean(cells); lower is better (1 = even).",
    assumptions: [
      "Repeated timings describe one machine and workload; medians are reported with min/max/mean spread, and warm-up rows are excluded rather than merged.",
      "Strong scaling assumes the same workload at every worker count; weak scaling assumes work per worker is constant across worker counts and uses workUnits for throughput speedup when supplied.",
      "Setup, solve and output phases are kept separate; totalMs and total core-hours are withheld when any repeat lacks setupMs or outputMs.",
      "Queue delay is reported separately from setup/solve/output wall time and is not included in core-hours.",
      "Partition imbalance is max cells per worker / mean cells per worker over the provided partitionCells arrays; a worker count mismatch is flagged, never hidden.",
      "Missing remote or optional metrics stay null with reasons; projections are estimates from measured incremental efficiency, not guarantees or scheduling recommendations.",
    ],
    exclusions: [
      "No solver timing, hardware counter, energy measurement or network/remote latency is inferred when it was not supplied.",
      "No fixed-speedup model is assumed for the next allocation; the projection uses only the last measured efficiency interval.",
      "No queue or setup cost is added to solve core-hours, and no wall-clock time is inferred from core-hours.",
    ],
  };
}

export function scalingReportTool(): AppTool {
  return {
    name: "app__run_scaling_report",
    description:
      "Read-only strong/weak scaling and cost report over repeated benchmark measurements {id, caseName?, mode:\"strong\"|\"weak\", workers, solveMs, setupMs?, outputMs?, queueDelayMs?, peakMemoryBytes?, partitionCells?, workUnits?, warmup?}. Warm-up rows are excluded; repeats aggregate to medians with min/max/mean spread. Separate setup/solve/output phases, compute total only when all three exist, core-hours (solve and total), partition imbalance max/mean with worker-count mismatch flags, strong solve/total speedup and efficiency, weak efficiency and workUnits throughput speedup, incremental efficiency between worker counts, and a next-size projection explicitly labelled an estimate. Missing remote/optional metrics stay null with reasons. Returns findings, bottlenecks per group, formula, assumptions and exclusions; never writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["measurements"],
      properties: {
        measurements: {
          type: "array", minItems: 1, maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "mode", "workers", "solveMs"],
            properties: {
              id: { type: "string", minLength: 1 },
              caseName: { type: "string", minLength: 1 },
              mode: { type: "string", enum: ["strong", "weak"] },
              workers: { type: "integer", minimum: 1, maximum: 100000 },
              setupMs: { type: "number", minimum: 0 },
              solveMs: { type: "number", exclusiveMinimum: 0 },
              outputMs: { type: "number", minimum: 0 },
              queueDelayMs: { type: "number", minimum: 0 },
              peakMemoryBytes: { type: "number", minimum: 0 },
              partitionCells: { type: "array", minItems: 1, maxItems: 100000, items: { type: "number", exclusiveMinimum: 0 } },
              workUnits: { type: "number", exclusiveMinimum: 0 },
              warmup: { type: "boolean" },
            },
          },
        },
        efficiencyThreshold: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        imbalanceThreshold: { type: "number", minimum: 1 },
        queueDelayFraction: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    invoke: async (args) => assessScalingReport(args as unknown as ScalingReportOptions),
  };
}
