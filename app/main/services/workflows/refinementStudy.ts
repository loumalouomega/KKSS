/**
 * Independent space and time refinement study over explicit sampled runs
 * (pure, Electron-free).
 *
 * Reuses the existing Richardson/GCI solver (`refinement.ts`). Runs that share
 * a `meshRevision` form temporal sequences over their time steps (h = timeStep);
 * runs that share a `timeStep` form spatial sequences over `meshSize`
 * (h = meshSize). Physical sampling times are matched across every usable run
 * of a sequence within `timeTolerance`; unmatched samples are named, never
 * interpolated. A sequence needs at least three distinct usable levels, and
 * every estimate keeps its triple, ratios, observed order, extrapolated value
 * and GCI — or is withheld with a reason for oscillatory, degenerate,
 * non-asymptotic (consecutive orders differing by more than `orderTolerance`)
 * or incompatible data. Spatial sequences whose time step is coarser than the
 * finest temporal step (or an explicit `maxSpatialTimeStep`) are flagged.
 */
import type { AppTool } from "../chat/appTools";
import { richardson } from "./refinement";

export interface RefinementStudySample {
  time: number;
  value: number | null;
}

export interface RefinementStudyRun {
  id: string;
  meshRevision?: string;
  meshSize?: number;
  timeStep: number;
  state?: "succeeded" | "failed" | "diverged";
  compatible?: boolean;
  samples: RefinementStudySample[];
}

export interface RefinementStudyOptions {
  runs: RefinementStudyRun[];
  quantity?: string;
  unit?: string;
  timeTolerance?: number;
  orderTolerance?: number;
  maxSpatialTimeStep?: number;
}

export type RefinementEstimateStatus = "estimated" | "oscillatory" | "non-asymptotic" | "unavailable";

export interface RefinementLevel {
  runId: string;
  h: number;
  timeStep: number;
  meshRevision?: string;
  meshSize?: number;
  value: number;
}

export interface RefinementTriple {
  runIds: string[];
  ratios: number[];
  observedOrder: number | null;
  extrapolatedValue: number | null;
  gciPercent: number | null;
  reason?: string;
}

export interface RefinementTimeEstimate {
  samplingTime: number;
  status: RefinementEstimateStatus;
  reason?: string;
  levels: RefinementLevel[];
  triples: RefinementTriple[];
  observedOrder: number | null;
  extrapolatedValue: number | null;
  gciPercent: number | null;
}

export interface RefinementSequenceRun {
  id: string;
  meshRevision?: string;
  meshSize?: number;
  timeStep: number;
  usable: boolean;
  reasons: string[];
}

export interface RefinementSequence {
  kind: "temporal" | "spatial";
  fixed: { meshRevision: string; meshSize?: number } | { timeStep: number };
  sufficientTimeStep: boolean | null;
  timeStepReason?: string;
  qualified: boolean;
  reasons: string[];
  runs: RefinementSequenceRun[];
  matchedTimes: number[];
  unmatchedSamples: { runId: string; time: number; reason?: string }[];
  estimates: RefinementTimeEstimate[];
  findings: string[];
}

export interface RefinementStudyReport {
  version: 1;
  quantity?: string;
  unit?: string;
  tolerances: { timeTolerance: number; orderTolerance: number; maxSpatialTimeStep: number | null };
  temporalSequences: RefinementSequence[];
  spatialSequences: RefinementSequence[];
  qualifiedRunIds: string[];
  unqualifiedRuns: { id: string; reasons: string[] }[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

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

function parseSamples(raw: unknown, runIndex: number): RefinementStudySample[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error(`runs[${runIndex}].samples needs at least one sample.`);
  if (raw.length > 10000) throw new Error(`runs[${runIndex}].samples is limited to 10000 samples.`);
  let previous = Number.NEGATIVE_INFINITY;
  return raw.map((item, sampleIndex) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`runs[${runIndex}].samples[${sampleIndex}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (!finite(row.time)) throw new Error(`runs[${runIndex}].samples[${sampleIndex}].time must be a finite number.`);
    if (!(row.time > previous)) throw new Error(`runs[${runIndex}].samples times must be strictly increasing.`);
    previous = row.time;
    if (row.value !== null && !finite(row.value)) throw new Error(`runs[${runIndex}].samples[${sampleIndex}].value must be a finite number or null.`);
    return { time: row.time, value: row.value as number | null };
  });
}

function parseRuns(raw: unknown): RefinementStudyRun[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("runs needs at least one run.");
  if (raw.length > 200) throw new Error("runs is limited to 200 entries.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`runs[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = nonEmpty(row.id, `runs[${index}].id`);
    if (seen.has(id)) throw new Error(`Duplicate run id "${id}".`);
    seen.add(id);
    if (!positive(row.timeStep)) throw new Error(`runs[${index}].timeStep must be a positive finite number.`);
    let meshSize: number | undefined;
    if (row.meshSize !== undefined) {
      if (!positive(row.meshSize)) throw new Error(`runs[${index}].meshSize must be a positive finite number when given.`);
      meshSize = row.meshSize;
    }
    let meshRevision: string | undefined;
    if (row.meshRevision !== undefined) meshRevision = nonEmpty(row.meshRevision, `runs[${index}].meshRevision`);
    if (row.state !== undefined && row.state !== "succeeded" && row.state !== "failed" && row.state !== "diverged") {
      throw new Error(`runs[${index}].state must be succeeded, failed or diverged when given.`);
    }
    if (row.compatible !== undefined && typeof row.compatible !== "boolean") throw new Error(`runs[${index}].compatible must be a boolean when given.`);
    return {
      id,
      ...(meshRevision ? { meshRevision } : {}),
      ...(meshSize !== undefined ? { meshSize } : {}),
      timeStep: row.timeStep,
      ...(row.state !== undefined ? { state: row.state as RefinementStudyRun["state"] } : {}),
      ...(row.compatible !== undefined ? { compatible: row.compatible } : {}),
      samples: parseSamples(row.samples, index),
    };
  });
}

function runLevelReasons(run: RefinementStudyRun): string[] {
  const reasons: string[] = [];
  if (run.state !== undefined && run.state !== "succeeded") reasons.push(`run state is "${run.state}", not succeeded`);
  if (run.compatible === false) reasons.push("declared incompatible with the other levels");
  if (!run.samples.some(sample => sample.value !== null && Number.isFinite(sample.value))) reasons.push("no finite sample values");
  return reasons;
}

function matchSamples(
  runs: RefinementStudyRun[],
  tolerance: number
): {
  matched: { time: number; values: Map<string, number> }[];
  unmatched: { runId: string; time: number; reason?: string }[];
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
  const matched: { time: number; values: Map<string, number> }[] = [];
  const unmatched: { runId: string; time: number; reason?: string }[] = [];
  const matchedTimes: number[] = [];
  for (const cluster of clusters) {
    const byRun = new Map<string, Array<{ runId: string; sample: RefinementStudySample }>>();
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

function evaluateEstimate(levels: RefinementLevel[], tolerance: number): RefinementTimeEstimate {
  const triples: RefinementTriple[] = [];
  let failure: { status: RefinementEstimateStatus; reason: string } | undefined;
  for (let i = 0; i + 2 < levels.length; i++) {
    const tripleLevels = levels.slice(i, i + 3);
    const h = tripleLevels.map(level => level.h);
    const f = tripleLevels.map(level => level.value);
    const ratios = [h[1] / h[0], h[2] / h[1]];
    const runIds = tripleLevels.map(level => level.runId);
    const numbers = richardson(h, f);
    if (!numbers) {
      const d21 = f[1] - f[0];
      const d32 = f[2] - f[1];
      const oscillatory = d21 === 0 || d32 === 0 || Math.sign(d21) !== Math.sign(d32);
      const reason = oscillatory
        ? `Levels ${runIds.join(" → ")} are oscillatory or degenerate (successive differences do not share a consistent sign); the observed order and GCI are withheld.`
        : `Levels ${runIds.join(" → ")} have a non-positive or out-of-range observed order (search range 0–100) or are insufficiently refined; the estimate is withheld.`;
      if (!failure) failure = { status: oscillatory ? "oscillatory" : "unavailable", reason };
      triples.push({ runIds, ratios, observedOrder: null, extrapolatedValue: null, gciPercent: null, reason });
    } else {
      triples.push({ runIds, ...numbers });
    }
  }
  if (failure) {
    for (const triple of triples) {
      triple.observedOrder = null;
      triple.extrapolatedValue = null;
      triple.gciPercent = null;
    }
    return { samplingTime: 0, status: failure.status, reason: failure.reason, levels, triples, observedOrder: null, extrapolatedValue: null, gciPercent: null };
  }
  const orders = triples.map(triple => triple.observedOrder!);
  for (let i = 1; i < orders.length; i++) {
    const previous = orders[i - 1];
    const current = orders[i];
    if (Math.abs(current - previous) / Math.max(Math.abs(current), Math.abs(previous), Number.MIN_VALUE) > tolerance) {
      for (const triple of triples) {
        triple.observedOrder = null;
        triple.extrapolatedValue = null;
        triple.gciPercent = null;
      }
      return {
        samplingTime: 0,
        status: "non-asymptotic",
        reason: `Consecutive observed orders differ by more than ${round(tolerance * 100)}% (${round(previous)} vs ${round(current)}); the asymptotic-range assumption failed and all estimates for this sampling time are withheld.`,
        levels, triples, observedOrder: null, extrapolatedValue: null, gciPercent: null,
      };
    }
  }
  const finest = triples[0];
  return {
    samplingTime: 0,
    status: "estimated",
    levels,
    triples,
    observedOrder: finest.observedOrder,
    extrapolatedValue: finest.extrapolatedValue,
    gciPercent: finest.gciPercent,
  };
}

export function studyRefinement(options: RefinementStudyOptions): RefinementStudyReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Refinement study arguments must be an object.");
  const runs = parseRuns(options.runs);
  const quantity = options.quantity === undefined ? undefined : nonEmpty(options.quantity, "quantity", 160);
  const unit = options.unit === undefined ? undefined : nonEmpty(options.unit, "unit", 40);
  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  const orderTolerance = options.orderTolerance === undefined ? 0.1 : options.orderTolerance;
  const maxSpatialTimeStep = options.maxSpatialTimeStep;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");
  if (!finite(orderTolerance) || orderTolerance <= 0) throw new Error("orderTolerance must be a positive finite number.");
  if (maxSpatialTimeStep !== undefined && !positive(maxSpatialTimeStep)) throw new Error("maxSpatialTimeStep must be a positive finite number when given.");

  const globalReasons = new Map<string, string[]>();
  for (const run of runs) globalReasons.set(run.id, runLevelReasons(run));
  const qualifiedRunIds = runs.filter(run => globalReasons.get(run.id)!.length === 0).map(run => run.id);
  const unqualifiedRuns = runs
    .filter(run => globalReasons.get(run.id)!.length > 0)
    .map(run => ({ id: run.id, reasons: globalReasons.get(run.id)! }));

  const temporalSequences: RefinementSequence[] = [];
  const spatialSequences: RefinementSequence[] = [];
  const findings: string[] = [];

  // Temporal sequences: fixed meshRevision, varying timeStep.
  const temporalGroups = new Map<string, RefinementStudyRun[]>();
  for (const run of runs) {
    if (!run.meshRevision) continue;
    const list = temporalGroups.get(run.meshRevision) ?? [];
    list.push(run);
    temporalGroups.set(run.meshRevision, list);
  }
  for (const [meshRevision, group] of [...temporalGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const reasons: string[] = [];
    const sequenceFindings: string[] = [];
    const sequenceRuns: RefinementSequenceRun[] = group.map(run => {
      const usable = (globalReasons.get(run.id) ?? []).length === 0;
      return {
        id: run.id, meshRevision: run.meshRevision, ...(run.meshSize !== undefined ? { meshSize: run.meshSize } : {}),
        timeStep: run.timeStep, usable, reasons: [...(globalReasons.get(run.id) ?? [])],
      };
    });
    const usable = group.filter(run => (globalReasons.get(run.id) ?? []).length === 0);
    const declaredSizes = new Set(usable.map(run => run.meshSize).filter((size): size is number => size !== undefined));
    if (declaredSizes.size > 1) reasons.push("usable runs declare conflicting meshSize values for one meshRevision.");
    const distinctSteps = new Map<number, string[]>();
    for (const run of usable) {
      const key = run.timeStep;
      const existing = [...distinctSteps.keys()].find(value => close(value, key, timeTolerance));
      if (existing !== undefined) distinctSteps.get(existing)!.push(run.id);
      else distinctSteps.set(key, [run.id]);
    }
    const duplicateSteps = [...distinctSteps.values()].filter(ids => ids.length > 1);
    if (duplicateSteps.length) {
      reasons.push(`Temporal sequence on meshRevision "${meshRevision}" repeats time steps (${duplicateSteps.map(ids => ids.join(", ")).join("; ")}); distinct levels are required.`);
    }
    if (distinctSteps.size < 3) reasons.push(`Temporal sequence on meshRevision "${meshRevision}" needs at least three usable runs with distinct time steps (found ${distinctSteps.size}).`);
    const matched = matchSamples(usable, timeTolerance);
    if (usable.length >= 3 && matched.unmatched.length) {
      sequenceFindings.push(`Temporal sequence on meshRevision "${meshRevision}" excluded ${matched.unmatched.length} unmatched sample(s) whose physical times did not align across every usable level.`);
    }
    if (usable.length >= 3 && !matched.matched.length) reasons.push("No common physical sampling time with finite values exists across every usable level.");
    const qualified = reasons.length === 0;
    const estimates: RefinementTimeEstimate[] = [];
    if (qualified) {
      for (const match of matched.matched) {
        const orderedLevels = usable
          .map(run => ({ run, h: run.timeStep }))
          .sort((a, b) => a.h - b.h)
          .map(({ run, h }) => ({
            runId: run.id, h, timeStep: run.timeStep,
            meshRevision: run.meshRevision, ...(run.meshSize !== undefined ? { meshSize: run.meshSize } : {}),
            value: match.values.get(run.id)!,
          }));
        const estimate = evaluateEstimate(orderedLevels, orderTolerance);
        estimate.samplingTime = match.time;
        estimates.push(estimate);
      }
    }
    const sequence: RefinementSequence = {
      kind: "temporal",
      fixed: { meshRevision, ...(declaredSizes.size === 1 ? { meshSize: [...declaredSizes][0] } : {}) },
      sufficientTimeStep: null,
      qualified,
      reasons: [...new Set(reasons)],
      runs: sequenceRuns,
      matchedTimes: matched.matchedTimes.map(round),
      unmatchedSamples: matched.unmatched.map(entry => ({ ...entry, time: round(entry.time) })),
      estimates,
      findings: [...new Set(sequenceFindings)],
    };
    temporalSequences.push(sequence);
    if (!qualified) findings.push(`Temporal sequence on meshRevision "${meshRevision}" is unqualified: ${sequence.reasons.join(" ")}`);
    for (const estimate of estimates) {
      if (estimate.status !== "estimated") findings.push(`Temporal sequence on meshRevision "${meshRevision}" at time ${round(estimate.samplingTime)} withheld: ${estimate.reason}`);
    }
  }

  // Finest time step of a qualified temporal sequence informs the spatial
  // time-step warning; without a temporal sequence there is nothing to compare.
  const usableTemporalSteps = temporalSequences
    .filter(sequence => sequence.qualified)
    .flatMap(sequence => sequence.estimates[0]?.levels.map(level => level.timeStep) ?? []);
  const finestTemporalStep = usableTemporalSteps.length ? Math.min(...usableTemporalSteps) : null;

  // Spatial sequences: fixed timeStep, varying meshSize.
  const spatialGroups: Array<{ timeStep: number; runs: RefinementStudyRun[] }> = [];
  for (const run of runs) {
    const existing = spatialGroups.find(group => close(group.timeStep, run.timeStep, timeTolerance));
    if (existing) existing.runs.push(run);
    else spatialGroups.push({ timeStep: run.timeStep, runs: [run] });
  }
  spatialGroups.sort((a, b) => a.timeStep - b.timeStep);
  for (const group of spatialGroups) {
    const reasons: string[] = [];
    const sequenceFindings: string[] = [];
    const sequenceRuns: RefinementSequenceRun[] = group.runs.map(run => {
      const baseReasons = [...(globalReasons.get(run.id) ?? [])];
      if (baseReasons.length === 0 && run.meshSize === undefined) baseReasons.push("meshSize is required to qualify for a spatial sequence");
      return {
        id: run.id, ...(run.meshRevision ? { meshRevision: run.meshRevision } : {}),
        ...(run.meshSize !== undefined ? { meshSize: run.meshSize } : {}),
        timeStep: run.timeStep, usable: baseReasons.length === 0, reasons: baseReasons,
      };
    });
    const usable = group.runs.filter(run => {
      const base = globalReasons.get(run.id) ?? [];
      return base.length === 0 && run.meshSize !== undefined;
    });
    let sufficientTimeStep: boolean | null = null;
    let timeStepReason: string | undefined;
    if (maxSpatialTimeStep !== undefined) {
      sufficientTimeStep = group.timeStep <= maxSpatialTimeStep * (1 + 1e-12);
      if (!sufficientTimeStep) {
        timeStepReason = `Spatial sequence time step ${round(group.timeStep)} exceeds maxSpatialTimeStep ${round(maxSpatialTimeStep)}; the spatial estimate may include temporal error.`;
        sequenceFindings.push(timeStepReason);
      }
    } else if (finestTemporalStep !== null) {
      sufficientTimeStep = group.timeStep <= finestTemporalStep * (1 + 1e-12);
      if (!sufficientTimeStep) {
        timeStepReason = `Spatial sequence time step ${round(group.timeStep)} is coarser than the finest temporal time step ${round(finestTemporalStep)}; the spatial estimate may include temporal error.`;
        sequenceFindings.push(timeStepReason);
      }
    }
    const distinctSizes = new Map<number, string[]>();
    for (const run of usable) {
      const key = run.meshSize!;
      const existing = [...distinctSizes.keys()].find(value => close(value, key, 1e-12));
      if (existing !== undefined) distinctSizes.get(existing)!.push(run.id);
      else distinctSizes.set(key, [run.id]);
    }
    const duplicateSizes = [...distinctSizes.values()].filter(ids => ids.length > 1);
    if (duplicateSizes.length) {
      reasons.push(`Spatial sequence at time step ${round(group.timeStep)} repeats mesh sizes (${duplicateSizes.map(ids => ids.join(", ")).join("; ")}); distinct levels are required.`);
    }
    if (distinctSizes.size < 3) reasons.push(`Spatial sequence at time step ${round(group.timeStep)} needs at least three usable runs with distinct meshSize values (found ${distinctSizes.size}).`);
    const matched = matchSamples(usable, timeTolerance);
    if (usable.length >= 3 && matched.unmatched.length) {
      sequenceFindings.push(`Spatial sequence at time step ${round(group.timeStep)} excluded ${matched.unmatched.length} unmatched sample(s) whose physical times did not align across every usable level.`);
    }
    if (usable.length >= 3 && !matched.matched.length) reasons.push("No common physical sampling time with finite values exists across every usable level.");
    const qualified = reasons.length === 0;
    const estimates: RefinementTimeEstimate[] = [];
    if (qualified) {
      for (const match of matched.matched) {
        const orderedLevels = usable
          .map(run => ({ run, h: run.meshSize! }))
          .sort((a, b) => a.h - b.h)
          .map(({ run, h }) => ({
            runId: run.id, h, timeStep: run.timeStep,
            meshRevision: run.meshRevision, meshSize: run.meshSize, value: match.values.get(run.id)!,
          }));
        const estimate = evaluateEstimate(orderedLevels, orderTolerance);
        estimate.samplingTime = match.time;
        estimates.push(estimate);
      }
    }
    const sequence: RefinementSequence = {
      kind: "spatial",
      fixed: { timeStep: group.timeStep },
      sufficientTimeStep,
      ...(timeStepReason ? { timeStepReason } : {}),
      qualified,
      reasons: [...new Set(reasons)],
      runs: sequenceRuns,
      matchedTimes: matched.matchedTimes.map(round),
      unmatchedSamples: matched.unmatched.map(entry => ({ ...entry, time: round(entry.time) })),
      estimates,
      findings: [...new Set(sequenceFindings)],
    };
    spatialSequences.push(sequence);
    if (!qualified) findings.push(`Spatial sequence at time step ${round(group.timeStep)} is unqualified: ${sequence.reasons.join(" ")}`);
    for (const estimate of estimates) {
      if (estimate.status !== "estimated") findings.push(`Spatial sequence at time step ${round(group.timeStep)} at time ${round(estimate.samplingTime)} withheld: ${estimate.reason}`);
    }
  }

  for (const run of unqualifiedRuns) findings.push(`Run "${run.id}" is excluded from refinement sequences: ${run.reasons.join("; ")}.`);
  if (!temporalSequences.length) findings.push("No temporal sequence qualified: runs need a shared meshRevision and at least three distinct time steps.");
  if (!spatialSequences.length) findings.push("No spatial sequence qualified: runs need a shared timeStep and at least three distinct meshSize values.");

  return {
    version: 1,
    ...(quantity ? { quantity } : {}),
    ...(unit ? { unit } : {}),
    tolerances: { timeTolerance, orderTolerance, maxSpatialTimeStep: maxSpatialTimeStep ?? null },
    temporalSequences,
    spatialSequences,
    qualifiedRunIds,
    unqualifiedRuns,
    findings: [...new Set(findings)],
    formula: "For three levels h_fine < h_medium < h_coarse with refinement ratios r21 = h_medium / h_fine and r32 = h_coarse / h_medium and values f_fine, f_medium, f_coarse, the observed order p > 0 solves |(f_coarse - f_medium)/(f_medium - f_fine)| = r21^p × (r32^p - 1)/(r21^p - 1) (searched on 0–100); correction = (f_medium - f_fine)/(r21^p - 1); extrapolatedValue = f_fine - correction; gciPercent = 125 × |correction / f_fine| (safety factor 1.25, null when f_fine is zero). Temporal sequences use h = timeStep at one meshRevision; spatial sequences use h = meshSize at one timeStep. Consecutive observed orders with four or more levels must agree within orderTolerance.",
    assumptions: [
      "Each temporal sequence holds a meshRevision fixed while timeStep changes; each spatial sequence holds timeStep fixed while meshSize changes. Runs must share geometry, physics settings and quantity definition with a consistent unit label (never converted).",
      "At least three distinct usable levels per sequence are required; a run with a non-succeeded state, declared incompatibility, missing meshSize (for spatial) or no finite sample values is excluded and named.",
      "Physical sampling times are matched only when every usable level has one finite sample within timeTolerance (default 1e-9 relative/abs); no interpolation, shifting or resampling between times is performed, and unmatched samples are listed.",
      "Monotone convergence in an assumed asymptotic range is required; oscillatory or degenerate triples yield no observed order/extrapolated value/GCI, and with four or more levels consecutive observed orders differing by more than orderTolerance (default 10%) mark the estimate non-asymptotic and withhold it.",
      "A spatial sequence whose time step exceeds the finest temporal step (or an explicit maxSpatialTimeStep) is still reported when structurally qualified, with sufficientTimeStep=false and a finding that temporal error may contaminate the spatial estimate.",
      "The observed order search range is 0–100; extrapolated values and GCI are only computed when the supplied values are finite and the ratios are strictly greater than one. A zero finest value yields gciPercent=null rather than dividing by zero.",
    ],
    exclusions: [
      "No solver run, mesh generator, result-field parser or evidence checker is invoked; the caller supplies run identities, mesh/time metadata and sampled values.",
      "No sampling-time interpolation, resampling, smoothing or unit conversion is applied; only the supplied physical samples at matched times are compared.",
      "No automatic rejection of non-monotone data beyond withholding a triple; no error bars, uncertainty propagation or temporal-spatial interaction term is estimated here.",
      "An estimated observed order or GCI assumes the run metadata is truthful and the levels belong to one refinement family; it does not prove mesh quality, solver convergence or solution correctness.",
      "The analysis does not choose the next refinement step or build a combined error budget; it reports which sequences qualify and why any estimate was withheld.",
    ],
  };
}

export function refinementStudyTool(): AppTool {
  return {
    name: "app__run_refinement_study",
    description:
      "Read-only independent space and time refinement study over explicit sampled runs: groups runs sharing meshRevision into temporal sequences (h = timeStep) and runs sharing timeStep into spatial sequences (h = meshSize), matches physical sampling times across every usable level within timeTolerance (listing unmatched samples, never interpolating), and computes Richardson/GCI estimates at each matched time with observed order, extrapolated value, ratios and GCI. Requires at least three distinct usable levels; excludes non-succeeded/incompatible/null-only runs with reasons; withholds estimates for oscillatory, degenerate or non-asymptotic consecutive-order trends (orderTolerance) and reports structural reasons; flags spatial time steps coarser than the finest temporal step or maxSpatialTimeStep. Returns qualified runs, unqualified runs and why, sequences, estimates, findings, formula, assumptions and exclusions; never runs solvers or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["runs"],
      properties: {
        quantity: { type: "string", description: "Optional quantity label, echoed only." },
        unit: { type: "string", description: "Optional quantity unit label, echoed only; never converted." },
        timeTolerance: { type: "number", minimum: 0, description: "Relative/absolute tolerance for matching physical sampling times (default 1e-9)." },
        orderTolerance: { type: "number", exclusiveMinimum: 0, description: "Maximum relative difference between consecutive observed orders for four or more levels (default 0.1)." },
        maxSpatialTimeStep: { type: "number", exclusiveMinimum: 0, description: "Optional maximum time step for spatial sequences; coarser sequences get sufficientTimeStep=false and a finding." },
        runs: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "timeStep", "samples"],
            properties: {
              id: { type: "string", minLength: 1 },
              meshRevision: { type: "string", minLength: 1, description: "Identifies the fixed mesh for temporal sequences." },
              meshSize: { type: "number", exclusiveMinimum: 0, description: "Characteristic mesh size h for spatial sequences." },
              timeStep: { type: "number", exclusiveMinimum: 0 },
              state: { type: "string", enum: ["succeeded", "failed", "diverged"] },
              compatible: { type: "boolean" },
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
    invoke: async (args) => studyRefinement(args as unknown as RefinementStudyOptions),
  };
}
