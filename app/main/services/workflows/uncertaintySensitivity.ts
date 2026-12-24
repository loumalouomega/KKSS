/**
 * Uncertainty propagation, rank correlation and variance-based sensitivity
 * (pure, Electron-free).
 *
 * Generates a deterministic Latin-hypercube or Monte-Carlo sample design from
 * declared input distributions, a seed and optional rank correlations
 * (Iman-Conover / Gaussian rank rearrangement), enforces a solve cap and cost
 * budget, resumes an interrupted ensemble by sample index (same seed reproduces
 * the samples), reports failed/missing samples explicitly, and computes output
 * means, normal-approximation confidence intervals, Spearman sensitivity ranks
 * and, for independent inputs, binned conditional-mean first-order variance
 * indices. Nothing is solved or written.
 */
import { createHash } from "node:crypto";
import { rankStatsKernel } from "./kkssCore";
import type { AppTool } from "../chat/appTools";
import { exceedance, parseLimits, parsePercentiles, percentile, type ExceedanceResult } from "./exceedance";

export type UncertaintyDistributionType = "uniform" | "normal" | "lognormal" | "triangular";
export interface UncertaintyInputDef {
  name: string;
  distribution: UncertaintyDistributionType;
  min?: number;
  max?: number;
  mean?: number;
  stdDev?: number;
  mode?: number;
  unit?: string;
}
export interface UncertaintyCorrelationDef {
  a: string;
  b: string;
  rho: number;
}
export interface UncertaintyDesignDef {
  method: "monteCarlo" | "latinHypercube";
  samples: number;
  seed: number;
  maxSolves?: number;
  costPerSolve?: number;
  budget?: number;
}
export interface UncertaintyObservationInput {
  sampleIndex: number;
  outputs: Record<string, number | null>;
  failed?: boolean;
  failureReason?: string;
}
export interface UncertaintyOptions {
  inputs: UncertaintyInputDef[];
  correlations?: UncertaintyCorrelationDef[];
  outputs?: string[];
  design: UncertaintyDesignDef;
  observations?: UncertaintyObservationInput[];
  confidenceLevel?: number;
  varianceIndices?: boolean;
  varianceBins?: number;
  correlationTolerance?: number;
  includeSampling?: boolean;
  limits?: Array<{ output: string; limit: number; direction?: "above" | "below" }>;
  percentiles?: number[];
}

interface DistributionSpec {
  name: string;
  distribution: UncertaintyDistributionType;
  unit?: string;
  min?: number;
  max?: number;
  mean?: number;
  stdDev?: number;
  mode?: number;
}
interface GeneratedDesign {
  effectiveSamples: number;
  values: number[][];
  digest: string;
}

export interface UncertaintySensitivityReport {
  version: 1;
  design: {
    method: "monteCarlo" | "latinHypercube";
    requestedSamples: number;
    effectiveSamples: number;
    maxSolves: number | null;
    costPerSolve: number | null;
    budget: number | null;
    estimatedCost: number | null;
    requestedCost: number | null;
    truncated: boolean;
    truncatedBySolveCap: boolean;
    truncatedByBudget: boolean;
    withinBudget: boolean;
    seed: number;
    generator: string;
    samplesDigest: string;
    samplePreview: Array<{ sampleIndex: number; values: Record<string, number> }>;
    sampleRankCorrelations: Array<{
      a: string;
      b: string;
      targetRho: number;
      observedRankCorrelation: number | null;
      absoluteError: number | null;
      tolerance: number;
      withinTolerance: boolean | null;
      reason?: string;
    }>;
    samples?: Array<{ sampleIndex: number; values: Record<string, number> }>;
  };
  analysis: {
    available: boolean;
    reason?: string;
    declaredOutputs: string[];
    observationCount: number;
    successfulSamples: number;
    failedSamples: Array<{ sampleIndex: number; reasons: string[] }>;
    pendingSampleCount: number;
    pendingSampleIndices: number[];
    pendingTruncated: boolean;
    percentiles?: Array<{ output: string; values: Array<{ percentile: number; value: number }> }>;
    exceedances?: ExceedanceResult[];
    outputStatistics: Array<{
      output: string;
      available: boolean;
      reason?: string;
      sampleCount: number;
      mean: number | null;
      standardDeviation: number | null;
      standardError: number | null;
      confidenceInterval: { level: number; lower: number | null; upper: number | null; method: string } | null;
      min: number | null;
      max: number | null;
    }>;
    rankCorrelations: Array<{
      input: string;
      output: string;
      spearman: number | null;
      absoluteSpearman: number | null;
      rank: number | null;
      available: boolean;
      reason?: string;
    }>;
    varianceBased: {
      available: boolean;
      reason?: string;
      method: string;
      bins: number;
      outputs: Array<{
        output: string;
        totalVariance: number;
        indices: Array<{
          input: string;
          firstOrder: number | null;
          rank: number | null;
          available: boolean;
          reason?: string;
        }>;
        sumFirstOrder: number;
        residualVarianceFraction: number;
      }>;
    };
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const DISTRIBUTIONS: UncertaintyDistributionType[] = ["uniform", "normal", "lognormal", "triangular"];

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 120): string | null {
  if (value === undefined) return null;
  return parseString(value, path, maxLength);
}
function parseBooleanOption(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean when given.`);
  return value;
}

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Acklam's rational approximation to the standard normal inverse CDF. */
function inverseNormalCdf(p: number): number {
  const x = Math.min(1 - 1e-15, Math.max(1e-15, p));
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0, -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q: number;
  let r: number;
  if (x < plow) {
    q = Math.sqrt(-2 * Math.log(x));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (x <= phigh) {
    q = x - 0.5;
    r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - x));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

function inverseMarginal(spec: DistributionSpec, u: number): number {
  const p = Math.min(1 - 1e-12, Math.max(1e-12, u));
  switch (spec.distribution) {
    case "uniform":
      return (spec.min as number) + p * ((spec.max as number) - (spec.min as number));
    case "normal":
      return (spec.mean as number) + (spec.stdDev as number) * inverseNormalCdf(p);
    case "lognormal":
      return Math.exp((spec.mean as number) + (spec.stdDev as number) * inverseNormalCdf(p));
    case "triangular": {
      const min = spec.min as number;
      const max = spec.max as number;
      const mode = spec.mode as number;
      const c = (mode - min) / (max - min);
      if (p < c) return min + Math.sqrt(p * (max - min) * (mode - min));
      return max - Math.sqrt((1 - p) * (max - min) * (max - mode));
    }
  }
}

function cholesky(matrix: number[][]): number[][] {
  const n = matrix.length;
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i][j];
      for (let k = 0; k < j; k++) sum -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(sum > 1e-12)) throw new Error("Input rank-correlation matrix is not positive definite; check the declared rho values.");
        l[i][j] = Math.sqrt(sum);
      } else {
        l[i][j] = sum / l[j][j];
      }
    }
  }
  return l;
}

interface RankStats {
  /** Spearman rho by [y][x]; null when a column is constant. */
  spearman: (number | null)[][];
  /** Variance of the y bin means over equal-count bins of x, by [y][x]. Empty without bins. */
  between: number[][];
}

/** Ascending order and mean-centred average ranks of one column. */
function rankColumn(values: number[]): { order: number[]; centered: Float64Array; squares: number } {
  const n = values.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a] - values[b] || a - b);
  const centered = new Float64Array(n);
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && values[order[j]] === values[order[i]]) j++;
    const average = (i + j - 1) / 2 + 1;
    for (let k = i; k < j; k++) centered[order[k]] = average;
    i = j;
  }
  let mean = 0;
  for (const rank of centered) mean += rank;
  mean /= n;
  let squares = 0;
  for (let i = 0; i < n; i++) { centered[i] -= mean; squares += centered[i] * centered[i]; }
  return { order, centered, squares };
}

/** TypeScript oracle/fallback. Each column is ranked once, not once per pair. */
export function rankStatsTs(x: number[][], y: number[][], bins: number): RankStats {
  const n = x[0].length;
  const xRanks = x.map(rankColumn);
  const binOf = bins > 0 ? xRanks.map(({ order }) => {
    const out = new Uint8Array(n);
    order.forEach((index, position) => { out[index] = Math.floor((position * bins) / n); });
    return out;
  }) : [];
  const spearman = y.map(column => {
    const ranked = rankColumn(column);
    return xRanks.map(({ centered, squares }) => {
      if (n < 2 || squares <= 1e-24 || ranked.squares <= 1e-24) return null;
      let products = 0;
      for (let i = 0; i < n; i++) products += centered[i] * ranked.centered[i];
      return Math.max(-1, Math.min(1, products / Math.sqrt(squares * ranked.squares)));
    });
  });
  const between = bins > 0 ? y.map(column => {
    const mean = column.reduce((sum, value) => sum + value, 0) / n;
    return binOf.map(binIndex => {
      const sums = new Float64Array(bins), counts = new Uint32Array(bins);
      for (let i = 0; i < n; i++) { sums[binIndex[i]] += column[i]; counts[binIndex[i]]++; }
      let total = 0;
      for (let b = 0; b < bins; b++) if (counts[b] > 0) total += (counts[b] / n) * (sums[b] / counts[b] - mean) ** 2;
      return total;
    });
  }) : [];
  return { spearman, between };
}

export function rankStats(x: number[][], y: number[][], bins: number): RankStats {
  // Small studies are not worth a cold Wasm start.
  const out = x[0].length * (x.length + y.length) > 5000 ? rankStatsKernel(x, y, bins) : undefined;
  if (!out) return rankStatsTs(x, y, bins);
  const rows = (from: number) => y.map((_, o) => Array.from(out.subarray(from + o * x.length, from + (o + 1) * x.length)));
  return {
    spearman: rows(0).map(row => row.map(rho => Number.isNaN(rho) ? null : rho)),
    between: bins > 0 ? rows(x.length * y.length) : [],
  };
}

function generateDesign(inputs: DistributionSpec[], correlations: UncertaintyCorrelationDef[], method: "monteCarlo" | "latinHypercube", samples: number, seed: number): GeneratedDesign {
  const random = mulberry32(seed);
  const dims = inputs.length;
  const baseU: number[][] = Array.from({ length: samples }, () => new Array<number>(dims).fill(0));
  if (method === "latinHypercube") {
    for (let d = 0; d < dims; d++) {
      const permutation = Array.from({ length: samples }, (_, i) => i);
      for (let i = samples - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
      }
      for (let i = 0; i < samples; i++) {
        baseU[i][d] = (permutation[i] + random()) / samples;
      }
    }
  } else {
    for (let i = 0; i < samples; i++) {
      for (let d = 0; d < dims; d++) baseU[i][d] = random();
    }
  }
  if (correlations.length > 0 && dims > 1) {
    const indexOf = new Map(inputs.map((input, index) => [input.name, index]));
    // Target Spearman rho -> Gaussian copula Pearson rho: 2 sin(pi rho / 6).
    const gaussian: number[][] = Array.from({ length: dims }, (_, i) => Array.from({ length: dims }, (_, j) => (i === j ? 1 : 0)));
    for (const corr of correlations) {
      const i = indexOf.get(corr.a) as number;
      const j = indexOf.get(corr.b) as number;
      const g = Math.max(-0.999999, Math.min(0.999999, 2 * Math.sin((Math.PI * corr.rho) / 6)));
      gaussian[i][j] = g;
      gaussian[j][i] = g;
    }
    const l = cholesky(gaussian);
    const correlatedNormals: number[][] = Array.from({ length: samples }, () => new Array<number>(dims).fill(0));
    for (let s = 0; s < samples; s++) {
      const raw = Array.from({ length: dims }, () => inverseNormalCdf(0.5 + (random() - 0.5) * (1 - 2e-12)));
      for (let d = 0; d < dims; d++) {
        let sum = 0;
        for (let k = 0; k <= d; k++) sum += l[d][k] * raw[k];
        correlatedNormals[s][d] = sum;
      }
    }
    const orderedU: number[][] = Array.from({ length: samples }, () => new Array<number>(dims).fill(0));
    for (let d = 0; d < dims; d++) {
      const sampleOrder = Array.from({ length: samples }, (_, i) => i)
        .sort((a, b) => correlatedNormals[a][d] - correlatedNormals[b][d] || a - b);
      const sortedU = baseU.map(row => row[d]).sort((a, b) => a - b);
      for (let rank = 0; rank < samples; rank++) orderedU[sampleOrder[rank]][d] = sortedU[rank];
    }
    for (let s = 0; s < samples; s++) {
      for (let d = 0; d < dims; d++) baseU[s][d] = orderedU[s][d];
    }
  }
  const values = baseU.map(row => row.map((u, d) => inverseMarginal(inputs[d], u)));
  const digest = createHash("sha256").update(JSON.stringify(values.map(row => row.map(round)))).digest("hex");
  return { effectiveSamples: samples, values, digest };
}

export function evaluateUncertaintySensitivity(options: UncertaintyOptions): UncertaintySensitivityReport {
  return evaluateWith(options, rankStats);
}

export function evaluateUncertaintySensitivityTs(options: UncertaintyOptions): UncertaintySensitivityReport {
  return evaluateWith(options, rankStatsTs);
}

function evaluateWith(options: UncertaintyOptions, stats: typeof rankStats): UncertaintySensitivityReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Uncertainty/sensitivity arguments must be an object.");
  if (!Array.isArray(options.inputs) || options.inputs.length < 1) throw new Error("inputs needs at least one input distribution.");
  if (options.inputs.length > 20) throw new Error("inputs is limited to 20 distributions.");
  const seenInputs = new Set<string>();
  const inputs: DistributionSpec[] = options.inputs.map((raw, index) => {
    const path = `inputs[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const name = parseString(record.name, `${path}.name`, 120);
    if (seenInputs.has(name)) throw new Error(`Duplicate input distribution "${name}".`);
    seenInputs.add(name);
    if (!DISTRIBUTIONS.includes(record.distribution as UncertaintyDistributionType)) throw new Error(`${path}.distribution must be uniform, normal, lognormal or triangular.`);
    const distribution = record.distribution as UncertaintyDistributionType;
    const unit = parseOptionalString(record.unit, `${path}.unit`, 40) ?? undefined;
    const out: DistributionSpec = { name, distribution, ...(unit ? { unit } : {}) };
    if (distribution === "uniform") {
      if (!finite(record.min) || !finite(record.max) || (record.min as number) >= (record.max as number)) throw new Error(`${path} uniform requires finite min < max.`);
      out.min = record.min as number; out.max = record.max as number;
    } else if (distribution === "triangular") {
      if (!finite(record.min) || !finite(record.max) || !finite(record.mode) || !((record.min as number) <= (record.mode as number) && (record.mode as number) <= (record.max as number)) || (record.min as number) === (record.max as number)) {
        throw new Error(`${path} triangular requires finite min <= mode <= max with min < max.`);
      }
      out.min = record.min as number; out.max = record.max as number; out.mode = record.mode as number;
    } else {
      if (!finite(record.mean)) throw new Error(`${path}.mean must be a finite number for ${distribution}.`);
      if (!positive(record.stdDev)) throw new Error(`${path}.stdDev must be a positive finite number for ${distribution}.`);
      out.mean = record.mean as number; out.stdDev = record.stdDev as number;
    }
    return out;
  });

  const rawCorrelations = options.correlations ?? [];
  if (!Array.isArray(rawCorrelations)) throw new Error("correlations must be an array when given.");
  if (rawCorrelations.length > 200) throw new Error("correlations is limited to 200 entries.");
  const pairKeys = new Set<string>();
  const correlations: UncertaintyCorrelationDef[] = rawCorrelations.map((raw, index) => {
    const path = `correlations[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const a = parseString(record.a, `${path}.a`, 120);
    const b = parseString(record.b, `${path}.b`, 120);
    if (!seenInputs.has(a) || !seenInputs.has(b)) throw new Error(`${path} references an unknown input.`);
    if (a === b) throw new Error(`${path} must reference two distinct inputs.`);
    if (!finite(record.rho) || Math.abs(record.rho) >= 1) throw new Error(`${path}.rho must satisfy |rho| < 1.`);
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (pairKeys.has(key)) throw new Error(`correlations repeats pair (${a}, ${b}).`);
    pairKeys.add(key);
    return { a, b, rho: record.rho as number };
  });

  if (!options.design || typeof options.design !== "object" || Array.isArray(options.design)) throw new Error("design must be an object.");
  const designRaw = options.design as unknown as Record<string, unknown>;
  if (designRaw.method !== "monteCarlo" && designRaw.method !== "latinHypercube") throw new Error("design.method must be monteCarlo or latinHypercube.");
  const method = designRaw.method as "monteCarlo" | "latinHypercube";
  if (!finite(designRaw.samples) || !Number.isInteger(designRaw.samples) || (designRaw.samples as number) < 1 || (designRaw.samples as number) > 100000) {
    throw new Error("design.samples must be an integer between 1 and 100000.");
  }
  const requestedSamples = designRaw.samples as number;
  if (!finite(designRaw.seed) || !Number.isInteger(designRaw.seed)) throw new Error("design.seed must be an integer.");
  const seed = designRaw.seed as number;
  let maxSolves: number | null = null;
  if (designRaw.maxSolves !== undefined) {
    if (!finite(designRaw.maxSolves) || !Number.isInteger(designRaw.maxSolves) || (designRaw.maxSolves as number) < 1) throw new Error("design.maxSolves must be a positive integer when given.");
    maxSolves = designRaw.maxSolves as number;
  }
  let costPerSolve: number | null = null;
  if (designRaw.costPerSolve !== undefined) {
    if (!nonNegative(designRaw.costPerSolve)) throw new Error("design.costPerSolve must be a non-negative finite number when given.");
    costPerSolve = designRaw.costPerSolve as number;
  }
  let budget: number | null = null;
  if (designRaw.budget !== undefined) {
    if (!nonNegative(designRaw.budget)) throw new Error("design.budget must be a non-negative finite number when given.");
    budget = designRaw.budget as number;
  }
  const affordableSamples = costPerSolve !== null && budget !== null && costPerSolve > 0 ? Math.floor(budget / costPerSolve) : requestedSamples;
  const effectiveSamples = Math.min(requestedSamples, maxSolves ?? requestedSamples, affordableSamples);
  if (effectiveSamples < 1) throw new Error(`Budget ${budget} with cost ${costPerSolve} per solve cannot afford a single sample.`);
  const truncatedBySolveCap = maxSolves !== null && maxSolves < requestedSamples;
  const truncatedByBudget = costPerSolve !== null && budget !== null && affordableSamples < requestedSamples;
  const estimatedCost = costPerSolve === null ? null : effectiveSamples * costPerSolve;
  const requestedCost = costPerSolve === null ? null : requestedSamples * costPerSolve;
  const withinBudget = budget === null || requestedCost === null ? true : requestedCost <= budget;

  const confidenceLevel = options.confidenceLevel === undefined ? 0.95 : options.confidenceLevel;
  if (!finite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error("confidenceLevel must be a finite number strictly between 0 and 1.");
  const varianceIndicesEnabled = parseBooleanOption(options.varianceIndices, "varianceIndices", true);
  const varianceBins = options.varianceBins === undefined ? 4 : options.varianceBins;
  if (!finite(varianceBins) || !Number.isInteger(varianceBins) || varianceBins < 2 || varianceBins > 50) throw new Error("varianceBins must be an integer between 2 and 50.");
  const correlationTolerance = options.correlationTolerance === undefined ? 0.2 : options.correlationTolerance;
  if (!nonNegative(correlationTolerance)) throw new Error("correlationTolerance must be a non-negative finite number.");
  const includeSampling = parseBooleanOption(options.includeSampling, "includeSampling", false);

  // Validate correlation matrix positive definiteness early (even when effectiveSamples small).
  if (correlations.length > 0 && inputs.length > 1) {
    const indexOf = new Map(inputs.map((input, index) => [input.name, index]));
    const gaussian: number[][] = Array.from({ length: inputs.length }, (_, i) => Array.from({ length: inputs.length }, (_, j) => (i === j ? 1 : 0)));
    for (const corr of correlations) {
      const i = indexOf.get(corr.a) as number;
      const j = indexOf.get(corr.b) as number;
      const g = Math.max(-0.999999, Math.min(0.999999, 2 * Math.sin((Math.PI * corr.rho) / 6)));
      gaussian[i][j] = g; gaussian[j][i] = g;
    }
    cholesky(gaussian);
  }

  const generated = generateDesign(inputs, correlations, method, effectiveSamples, seed);
  const samplePreview = generated.values.slice(0, Math.min(10, effectiveSamples)).map((row, sampleIndex) => ({
    sampleIndex,
    values: Object.fromEntries(inputs.map((input, dim) => [input.name, round(row[dim])])),
  }));
  // Note: replay-safe preview keys/values use input order and rounded values.

  const correlatedNames = [...new Set(correlations.flatMap(corr => [corr.a, corr.b]))];
  const correlatedColumns = correlatedNames.map(name => {
    const dim = inputs.findIndex(input => input.name === name);
    return generated.values.map(row => row[dim]);
  });
  const observedMatrix = correlations.length > 0 ? stats(correlatedColumns, correlatedColumns, 0).spearman : [];
  const sampleRankCorrelations = correlations.map(corr => {
    const observed = observedMatrix[correlatedNames.indexOf(corr.b)][correlatedNames.indexOf(corr.a)];
    if (observed === null) {
      return {
        a: corr.a, b: corr.b, targetRho: corr.rho, observedRankCorrelation: null,
        absoluteError: null, tolerance: correlationTolerance, withinTolerance: null,
        reason: "One input column is constant; observed rank correlation is undefined.",
      };
    }
    const error = Math.abs(observed - corr.rho);
    return {
      a: corr.a, b: corr.b, targetRho: corr.rho, observedRankCorrelation: round(observed),
      absoluteError: round(error), tolerance: correlationTolerance, withinTolerance: error <= correlationTolerance,
    };
  });

  const findings: string[] = [];
  const designFinding = `Design: ${method} with ${effectiveSamples} sample(s) (requested ${requestedSamples}, seed ${seed}); maxSolves ${maxSolves ?? "none"}, costPerSolve ${costPerSolve ?? "n/a"}, budget ${budget ?? "n/a"}, estimated cost ${estimatedCost === null ? "n/a" : round(estimatedCost)}, requested cost ${requestedCost === null ? "n/a" : round(requestedCost)}; truncated = ${truncatedBySolveCap || truncatedByBudget}${truncatedBySolveCap ? " (solve cap)" : ""}${truncatedByBudget ? " (budget)" : ""}.`;
  findings.push(designFinding);
  if (truncatedBySolveCap || truncatedByBudget) findings.push(`Sampling was bounded to ${effectiveSamples} of ${requestedSamples} requested samples by ${truncatedBySolveCap ? "maxSolves" : "the budget"}; no unbudgeted samples were generated.`);
  for (const row of sampleRankCorrelations) {
    if (row.observedRankCorrelation === null) findings.push(`Sample rank correlation ${row.a}/${row.b} unavailable: ${row.reason}`);
    else if (row.withinTolerance) findings.push(`Sample rank correlation ${row.a}/${row.b}: target ${round(row.targetRho)}, observed ${round(row.observedRankCorrelation)} (|error| ${round(row.absoluteError as number)} ≤ ${correlationTolerance}).`);
    else findings.push(`Sample rank correlation ${row.a}/${row.b}: target ${round(row.targetRho)}, observed ${round(row.observedRankCorrelation)} exceeds tolerance ${correlationTolerance} (|error| ${round(row.absoluteError as number)}); finite-sample rank correlation may not match the target exactly.`);
  }

  // Outputs and observations.
  const declaredOutputs: string[] = [];
  if (options.outputs !== undefined) {
    if (!Array.isArray(options.outputs) || options.outputs.length < 1) throw new Error("outputs must be a non-empty array when given.");
    if (options.outputs.length > 50) throw new Error("outputs is limited to 50 names.");
    const seenOutputs = new Set<string>();
    for (let i = 0; i < options.outputs.length; i++) {
      const name = parseString(options.outputs[i], `outputs[${i}]`, 120);
      if (seenOutputs.has(name)) throw new Error(`outputs repeats "${name}".`);
      seenOutputs.add(name);
      declaredOutputs.push(name);
    }
  }
  const rawObservations = options.observations ?? [];
  if (!Array.isArray(rawObservations)) throw new Error("observations must be an array when given.");
  if (rawObservations.length > 100000) throw new Error("observations is limited to 100000 entries.");
  const parsedObs: Array<{ sampleIndex: number; outputs: Record<string, number | null>; failed: boolean; failureReason: string | null }> = [];
  const observationIndices = new Set<number>();
  for (let index = 0; index < rawObservations.length; index++) {
    const path = `observations[${index}]`;
    const raw = rawObservations[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    if (!finite(record.sampleIndex) || !Number.isInteger(record.sampleIndex) || (record.sampleIndex as number) < 0 || (record.sampleIndex as number) >= effectiveSamples) {
      throw new Error(`${path}.sampleIndex must be an integer between 0 and ${effectiveSamples - 1}.`);
    }
    const sampleIndex = record.sampleIndex as number;
    if (observationIndices.has(sampleIndex)) throw new Error(`observations repeats sampleIndex ${sampleIndex}.`);
    observationIndices.add(sampleIndex);
    if (!record.outputs || typeof record.outputs !== "object" || Array.isArray(record.outputs)) throw new Error(`${path}.outputs must be an object.`);
    const outputs: Record<string, number | null> = {};
    for (const [key, value] of Object.entries(record.outputs as Record<string, unknown>)) {
      if (!key.trim() || key.length > 120) throw new Error(`${path}.outputs has an invalid output name "${key}".`);
      if (value !== null && !finite(value)) throw new Error(`${path}.outputs["${key}"] must be a finite number or null.`);
      outputs[key.trim()] = value === null ? null : (value as number);
    }
    if (declaredOutputs.length > 0) {
      for (const key of Object.keys(outputs)) if (!declaredOutputs.includes(key)) throw new Error(`${path}.outputs contains undeclared output "${key}".`);
    }
    let failureReason: string | null = null;
    if (record.failureReason !== undefined) failureReason = parseString(record.failureReason, `${path}.failureReason`, 240);
    const failed = record.failed === undefined ? false : ((): boolean => {
      if (typeof record.failed !== "boolean") throw new Error(`${path}.failed must be a boolean when given.`);
      return record.failed;
    })();
    parsedObs.push({ sampleIndex, outputs, failed, failureReason });
  }
  if (declaredOutputs.length === 0 && parsedObs.length > 0) {
    const names = new Set<string>();
    for (const obs of parsedObs) for (const key of Object.keys(obs.outputs)) names.add(key);
    if (names.size === 0) throw new Error("observations supply no output values and no outputs were declared.");
    declaredOutputs.push(...[...names].sort());
  }
  if (options.outputs === undefined && declaredOutputs.length === 0 && parsedObs.length > 0) throw new Error("No output names are available.");

  // Successful/failed/pending accounting.
  const failedSamples: Array<{ sampleIndex: number; reasons: string[] }> = [];
  const successfulIndices: number[] = [];
  for (const obs of parsedObs.sort((a, b) => a.sampleIndex - b.sampleIndex)) {
    const reasons: string[] = [];
    if (obs.failed) reasons.push(obs.failureReason ?? "Marked failed.");
    for (const output of declaredOutputs) {
      const value = obs.outputs[output];
      if (value === undefined) reasons.push(`Output "${output}" is missing.`);
      else if (value === null) reasons.push(`Output "${output}" is null/missing.`);
      else if (!finite(value)) reasons.push(`Output "${output}" is not finite.`);
    }
    if (reasons.length > 0) failedSamples.push({ sampleIndex: obs.sampleIndex, reasons: [...new Set(reasons)] });
    else successfulIndices.push(obs.sampleIndex);
  }
  const successfulSet = new Set(successfulIndices);
  const pendingIndices = Array.from({ length: effectiveSamples }, (_, i) => i).filter(i => !observationIndices.has(i));
  const pendingSampleIndices = pendingIndices.slice(0, 20);
  const pendingTruncated = pendingIndices.length > pendingSampleIndices.length;

  const obsByIndex = new Map(parsedObs.map(obs => [obs.sampleIndex, obs]));
  const outputColumns = declaredOutputs.map(output => successfulIndices.map(index => obsByIndex.get(index)?.outputs[output] as number));
  const inputColumns = inputs.map((_, dim) => successfulIndices.map(index => generated.values[index][dim]));
  // Variance bins are only used for independent inputs with enough samples.
  const hasCorrelatedInputs = correlations.some(corr => Math.abs(corr.rho) > 1e-12);
  const statBins = varianceIndicesEnabled && !hasCorrelatedInputs && successfulIndices.length >= 2 * varianceBins ? varianceBins : 0;
  const columnStats = successfulIndices.length > 0 ? stats(inputColumns, outputColumns, statBins) : undefined;
  const outputStatistics: UncertaintySensitivityReport["analysis"]["outputStatistics"] = [];
  const rankCorrelations: UncertaintySensitivityReport["analysis"]["rankCorrelations"] = [];
  const z = inverseNormalCdf((1 + confidenceLevel) / 2);
  let analysisAvailable = false;
  let analysisReason: string | undefined;
  if (parsedObs.length === 0) {
    analysisReason = "No observations were supplied; uncertainty propagation and sensitivity analysis are unavailable.";
  } else if (successfulIndices.length === 0) {
    analysisReason = "No successful samples are available; uncertainty propagation and sensitivity analysis are unavailable.";
  } else {
    analysisAvailable = true;
    for (const [outputIndex, output] of declaredOutputs.entries()) {
      const values = outputColumns[outputIndex];
      const n = values.length;
      const mean = values.reduce((sum, value) => sum + value, 0) / n;
      const min = Math.min(...values);
      const max = Math.max(...values);
      if (n < 2) {
        outputStatistics.push({
          output, available: true, reason: "At least two successful samples are required for standard deviation and confidence interval.",
          sampleCount: n, mean: round(mean), standardDeviation: null, standardError: null,
          confidenceInterval: { level: confidenceLevel, lower: null, upper: null, method: "normal approximation" },
          min: round(min), max: round(max),
        });
      } else {
        const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1);
        const stdDev = Math.sqrt(variance);
        const standardError = stdDev / Math.sqrt(n);
        outputStatistics.push({
          output, available: true, sampleCount: n, mean: round(mean), standardDeviation: round(stdDev),
          standardError: round(standardError),
          confidenceInterval: {
            level: confidenceLevel,
            lower: round(mean - z * standardError),
            upper: round(mean + z * standardError),
            method: "normal approximation",
          },
          min: round(min), max: round(max),
        });
      }
      for (const input of inputs) {
        const rho = columnStats!.spearman[outputIndex][inputs.indexOf(input)];
        rankCorrelations.push({
          input: input.name, output, spearman: rho === null ? null : round(rho),
          absoluteSpearman: rho === null ? null : round(Math.abs(rho)),
          rank: null, available: rho !== null,
          ...(rho === null ? { reason: "Input or output is constant across successful samples; rank correlation is undefined." } : {}),
        });
      }
      const ranked = rankCorrelations.filter(row => row.output === output && row.absoluteSpearman !== null)
        .sort((a, b) => (b.absoluteSpearman as number) - (a.absoluteSpearman as number) || a.input.localeCompare(b.input));
      ranked.forEach((row, index) => { row.rank = index + 1; });
    }
    for (const stat of outputStatistics) {
      if (stat.confidenceInterval && stat.mean !== null && stat.confidenceInterval.lower !== null) {
        findings.push(`Output "${stat.output}": mean ${stat.mean}, stdDev ${stat.standardDeviation}, CI ${confidenceLevel * 100}% [${stat.confidenceInterval.lower}, ${stat.confidenceInterval.upper}] (normal approximation) over ${stat.sampleCount} successful sample(s).`);
      } else {
        findings.push(`Output "${stat.output}": mean ${stat.mean} over ${stat.sampleCount} successful sample(s); confidence interval unavailable (${stat.reason}).`);
      }
      const ranked = rankCorrelations.filter(row => row.output === stat.output && row.available).sort((a, b) => (a.rank as number) - (b.rank as number));
      if (ranked.length > 0) findings.push(`Rank sensitivity for "${stat.output}": ${ranked.map(row => `${row.input} (Spearman ${row.spearman}, |rho| ${row.absoluteSpearman})`).join(", ")}.`);
      else findings.push(`Rank sensitivity for "${stat.output}" is unavailable (constant input/output values).`);
    }
  }
  if (failedSamples.length > 0) {
    findings.push(`Failed sample(s) excluded (${failedSamples.length}): ${failedSamples.map(item => `${item.sampleIndex} (${item.reasons.join(" ")})`).join("; ")}.`);
  }
  if (pendingIndices.length > 0) {
    findings.push(`${pendingIndices.length} sample(s) are pending/unobserved${pendingTruncated ? ` (first 20: ${pendingSampleIndices.join(", ")})` : `: ${pendingSampleIndices.join(", ")}`}; rerun with the same seed and additional observations to resume deterministically.`);
  }
  if (!analysisAvailable && analysisReason) findings.push(analysisReason);

  // Percentiles and limit exceedance over the successful samples.
  const limitSpecs = parseLimits(options.limits, declaredOutputs);
  const percentileList = parsePercentiles(options.percentiles);
  const percentileRows: Array<{ output: string; values: Array<{ percentile: number; value: number }> }> = [];
  const exceedances: ExceedanceResult[] = [];
  if (analysisAvailable) {
    for (const [outputIndex, output] of declaredOutputs.entries()) {
      const sorted = [...outputColumns[outputIndex]].sort((a, b) => a - b);
      if (percentileList.length) percentileRows.push({ output, values: percentileList.map((p) => ({ percentile: p, value: round(percentile(sorted, p)) })) });
      for (const spec of limitSpecs.filter((s) => s.output === output)) {
        const result = exceedance(sorted, spec, confidenceLevel, failedSamples.length);
        exceedances.push(result);
        findings.push(result.statement);
      }
    }
  } else if (limitSpecs.length || percentileList.length) {
    findings.push("Percentiles and limit exceedance are unavailable without successful observations.");
  }

  // Variance-based first-order indices for independent inputs.
  let varianceBased: UncertaintySensitivityReport["analysis"]["varianceBased"];
  if (!varianceIndicesEnabled) {
    varianceBased = { available: false, reason: "Variance-based indices were not requested (varianceIndices: false).", method: "binned-conditional-mean", bins: varianceBins, outputs: [] };
  } else if (!analysisAvailable) {
    varianceBased = { available: false, reason: analysisReason ?? "No successful samples are available for variance-based indices.", method: "binned-conditional-mean", bins: varianceBins, outputs: [] };
  } else if (hasCorrelatedInputs) {
    varianceBased = { available: false, reason: "Correlated inputs are present; variance-based first-order indices require independent inputs.", method: "binned-conditional-mean", bins: varianceBins, outputs: [] };
  } else if (successfulIndices.length < 2 * varianceBins) {
    varianceBased = {
      available: false,
      reason: `At least ${2 * varianceBins} successful samples are required for ${varianceBins} conditional-mean bins; have ${successfulIndices.length}.`,
      method: "binned-conditional-mean", bins: varianceBins, outputs: [],
    };
  } else {
    const outputs: UncertaintySensitivityReport["analysis"]["varianceBased"]["outputs"] = [];
    for (const [outputIndex, output] of declaredOutputs.entries()) {
      const values = outputColumns[outputIndex];
      const n = values.length;
      const mean = values.reduce((sum, value) => sum + value, 0) / n;
      const totalVariance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n;
      if (totalVariance <= 1e-24) {
        outputs.push({
          output, totalVariance: 0, indices: inputs.map(input => ({
            input: input.name, firstOrder: null, rank: null, available: false,
            reason: "Output variance is zero; variance-based indices are undefined.",
          })), sumFirstOrder: 0, residualVarianceFraction: 1,
        });
        continue;
      }
      const indices: Array<{ input: string; firstOrder: number | null; rank: number | null; available: boolean; reason?: string }> = [];
      for (let d = 0; d < inputs.length; d++) {
        const inputName = inputs[d].name;
        const inputValues = inputColumns[d];
        const min = Math.min(...inputValues);
        const max = Math.max(...inputValues);
        if (max - min <= 1e-24) {
          indices.push({ input: inputName, firstOrder: 0, rank: null, available: true, reason: "Input has zero variance; first-order index is zero." });
          continue;
        }
        const between = columnStats!.between[outputIndex][d];
        const firstOrder = Math.max(0, Math.min(1, between / totalVariance));
        indices.push({ input: inputName, firstOrder: round(firstOrder), rank: null, available: true });
      }
      const ranked = indices.filter(row => row.available && row.firstOrder !== null)
        .sort((a, b) => (b.firstOrder as number) - (a.firstOrder as number) || a.input.localeCompare(b.input));
      ranked.forEach((row, index) => { row.rank = index + 1; });
      const sumFirstOrder = indices.reduce((sum, row) => sum + (row.firstOrder ?? 0), 0);
      outputs.push({
        output, totalVariance: round(totalVariance), indices,
        sumFirstOrder: round(sumFirstOrder), residualVarianceFraction: round(1 - sumFirstOrder),
      });
    }
    varianceBased = { available: true, method: "binned-conditional-mean (first-order variance of conditional expectation)", bins: varianceBins, outputs };
  }
  if (varianceIndicesEnabled && !varianceBased.available && varianceBased.reason) findings.push(`Variance-based sensitivity unavailable: ${varianceBased.reason}`);
  if (varianceBased.available) {
    for (const out of varianceBased.outputs) {
      const ranked = out.indices.filter(row => row.available && row.firstOrder !== null).sort((a, b) => (b.firstOrder as number) - (a.firstOrder as number) || a.input.localeCompare(b.input));
      if (ranked.length > 0) findings.push(`Variance-based first-order indices for "${out.output}" (${varianceBased.bins} conditional-mean bins): ${ranked.map(row => `${row.input} ${row.firstOrder}`).join(", ")}; sum ${out.sumFirstOrder}, residual ${out.residualVarianceFraction}.`);
      else findings.push(`Variance-based indices for "${out.output}" are unavailable (zero output variance).`);
    }
  }

  return {
    version: 1,
    design: {
      method, requestedSamples, effectiveSamples, maxSolves, costPerSolve, budget,
      estimatedCost: estimatedCost === null ? null : round(estimatedCost),
      requestedCost: requestedCost === null ? null : round(requestedCost),
      truncated: truncatedBySolveCap || truncatedByBudget,
      truncatedBySolveCap, truncatedByBudget, withinBudget,
      seed, generator: "mulberry32 + inverse marginal CDF" + (correlations.length > 0 ? " + Gaussian-copula rank rearrangement (Iman-Conover)" : ""),
      samplesDigest: generated.digest,
      samplePreview,
      sampleRankCorrelations,
      ...(includeSampling ? {
        samples: generated.values.map((row, sampleIndex) => ({
          sampleIndex,
          values: Object.fromEntries(inputs.map((input, dim) => [input.name, round(row[dim])])),
        })),
      } : {}),
    },
    analysis: {
      available: analysisAvailable,
      ...(analysisReason ? { reason: analysisReason } : {}),
      declaredOutputs, observationCount: parsedObs.length,
      successfulSamples: successfulIndices.length,
      failedSamples, pendingSampleCount: pendingIndices.length,
      pendingSampleIndices, pendingTruncated,
      outputStatistics, rankCorrelations, varianceBased,
      ...(percentileRows.length ? { percentiles: percentileRows } : {}),
      ...(exceedances.length ? { exceedances } : {}),
    },
    findings: [...new Set(findings)],
    formula: "Design: requested samples are bounded by maxSolves and by floor(budget / costPerSolve); effectiveSamples = min(samples, maxSolves, affordable); estimatedCost = effectiveSamples × costPerSolve. Deterministic sampling uses seed-derived mulberry32 uniforms; latinHypercube stratifies each input into N equal-probability strata, monteCarlo draws independently. Rank correlations are induced by Gaussian-copula normals Z = L G (Cholesky of gaussian[r_ij] with gaussian[rho] = 2 sin(pi rho / 6), matching target Spearman rho) and assigning each input's sorted quantile uniforms by the rank order of its Z column (Iman-Conover). Marginal quantiles use inverse CDFs: uniform min + u(max − min), normal mean + sigma Φ⁻¹(u), lognormal exp(mean + sigma Φ⁻¹(u)), triangular inverse-CDF piece. Output mean = Σ y_i / n; sample standard deviation s = sqrt(Σ(y_i − mean)²/(n − 1)); normal-approximation CI = mean ± Φ⁻¹((1 + level)/2) · s/√n. Spearman rank correlation is Pearson correlation of average ranks of the input samples (all effective samples for sample pair checks; successful samples for output sensitivity). Variance-based first-order index for independent inputs uses bins equal-count rank strata and S_i = Var_bin(E[y | input bin]) / Var(y), with residual 1 − Σ S_i; it is a finite-sample/binned estimate, not an exact Sobol integral. Failed samples (marked failed or with any missing/non-finite declared output) are excluded whole and reported with reasons; unobserved sample indices are pending and reproducible with the same seed.",
    assumptions: [
      "Inputs are independent except for declared rank-correlation pairs; the Gaussian-copula/Iman-Conover construction reproduces target rank correlations approximately for finite sample sizes (sampleRankCorrelations reports observed values against correlationTolerance), not exact joint distributions.",
      "Observations are keyed by their deterministic sampleIndex; a rerun with the same inputs, correlations, design method, seed and effectiveSamples reproduces the exact same sample rows and digest (samplesDigest / samplePreview / optional samples). A sample with failed=true or missing/null/non-finite declared output is excluded as a whole and listed with reasons; unobserved indices are pending, never zero-filled.",
      "Output statistics use successful samples only; confidence intervals are normal approximations (mean ± z·s/√n), not bootstrap or exact small-sample t intervals. With fewer than two successful samples, variance/CI fields stay null with a reason.",
      "Variance-based first-order indices use equal-count rank bins over successfully observed independent samples and assume independent inputs; correlated inputs disable them with a reason. They are estimated conditional-mean variance fractions and satisfy only approximately Σ S_i + residual = 1; higher-order/interaction effects live in residualVarianceFraction.",
      "Solve budget is enforced before generating samples: effectiveSamples never exceeds maxSolves or floor(budget / costPerSolve). If truncated, the tool samples only effectiveSamples and reports the truncation and cost; no over-budget evaluations are requested. A zero effective sample count is refused.",
    ],
    exclusions: [
      "No simulation, surrogate model or solver is run; callers supply observations imported by sampleIndex. The tool does not generate model outputs, fit a surrogate or impute missing/failed sample values.",
      "Latin-hypercube and Monte-Carlo designs do not provide exact joint probability bounds or guaranteed target-rank-correlation equality; sampleRankCorrelations are diagnostics only and finite-sample error is expected.",
      "Spearman rank correlation measures monotone association only and is never labelled causation; a null value means an input or output is constant across successful samples, not zero sensitivity.",
      "Variance-based indices are first-order binned conditional-mean estimates for independent inputs only; they are not Saltelli pick-freeze Sobol indices, covariance-based estimators, or interaction decomposition, and correlated inputs are refused rather than adjusted.",
      "Cost estimation is linear in costPerSolve × effectiveSamples; no parallel wall-clock scaling, overhead, variable sample cost, resampling, Bayesian updating, surrogate training or extrapolation beyond observed distributions is performed.",
    ],
  };
}

export function uncertaintySensitivityTool(): AppTool {
  return {
    name: "app__run_uncertainty_sensitivity",
    description:
      "Read-only uncertainty propagation and sensitivity design/analysis over explicit input distributions, rank correlations, seed and sample budget. Generates deterministic latinHypercube or monteCarlo samples with optional Gaussian-copula/Iman-Conover rank rearrangement, reports effectiveSamples/cost/truncation and sampleRankCorrelations, excludes failed samples with reasons and lists pending indices for deterministic resume, computes output means with normal-approximation confidence intervals, optional percentiles and, for limits, the fraction of successful samples over each limit with an exact (Clopper-Pearson) interval (zero exceedances are reported as an upper bound, never as zero risk, with the further runs needed), Spearman rank sensitivity rankings and binned first-order variance-based indices for independent inputs. Accepts observations keyed by sampleIndex and never runs a solver, invents missing outputs or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["inputs", "design"],
      properties: {
        inputs: {
          type: "array", minItems: 1, maxItems: 20,
          items: {
            type: "object", additionalProperties: false, required: ["name", "distribution"],
            properties: {
              name: { type: "string", minLength: 1 },
              distribution: { type: "string", enum: ["uniform", "normal", "lognormal", "triangular"] },
              min: { type: "number" }, max: { type: "number" }, mean: { type: "number" },
              stdDev: { type: "number", exclusiveMinimum: 0 }, mode: { type: "number" },
              unit: { type: "string", minLength: 1 },
            },
          },
        },
        correlations: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["a", "b", "rho"],
            properties: { a: { type: "string", minLength: 1 }, b: { type: "string", minLength: 1 }, rho: { type: "number" } },
          },
        },
        outputs: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 1 } },
        design: {
          type: "object", additionalProperties: false, required: ["method", "samples", "seed"],
          properties: {
            method: { type: "string", enum: ["monteCarlo", "latinHypercube"] },
            samples: { type: "integer", minimum: 1, maximum: 100000 },
            seed: { type: "integer" },
            maxSolves: { type: "integer", minimum: 1 },
            costPerSolve: { type: "number", minimum: 0 },
            budget: { type: "number", minimum: 0 },
          },
        },
        observations: {
          type: "array", maxItems: 100000,
          items: {
            type: "object", additionalProperties: false, required: ["sampleIndex", "outputs"],
            properties: {
              sampleIndex: { type: "integer", minimum: 0 },
              outputs: { type: "object", additionalProperties: { type: ["number", "null"] } },
              failed: { type: "boolean" },
              failureReason: { type: "string", minLength: 1 },
            },
          },
        },
        confidenceLevel: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1 },
        varianceIndices: { type: "boolean" },
        varianceBins: { type: "integer", minimum: 2, maximum: 50 },
        correlationTolerance: { type: "number", minimum: 0 },
        includeSampling: { type: "boolean" },
        limits: {
          type: "array", maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["output", "limit"],
            properties: { output: { type: "string", minLength: 1 }, limit: { type: "number" }, direction: { type: "string", enum: ["above", "below"] } },
          },
        },
        percentiles: { type: "array", maxItems: 20, items: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 100 } },
      },
    },
    invoke: async (args) => evaluateUncertaintySensitivity(args as unknown as UncertaintyOptions),
  };
}
