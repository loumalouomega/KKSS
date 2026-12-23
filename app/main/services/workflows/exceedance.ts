/**
 * How often is a limit exceeded? Empirical percentiles and an exact
 * (Clopper–Pearson) interval on the fraction of successful samples over a
 * limit. Zero exceedances are never reported as zero risk. Pure.
 */

export interface LimitSpec {
  output: string;
  limit: number;
  /** "above" (default): exceeding means value > limit; "below": value < limit. */
  direction: "above" | "below";
}

export interface ExceedanceResult {
  output: string;
  limit: number;
  direction: "above" | "below";
  exceedances: number;
  sampleCount: number;
  probability: number;
  interval: { level: number; lower: number; upper: number; method: string };
  /** Further runs needed before the estimate has about ten exceedances, or,
   *  when none were seen, before the upper bound falls to the target. */
  moreRunsNeeded: number | null;
  statement: string;
}

export const ZERO_TARGET = 0.01;
const WANTED_EXCEEDANCES = 10;

/** P(X <= k) for X ~ Binomial(n, p), in log space. */
function binomialCdf(k: number, n: number, p: number): number {
  if (p <= 0) return 1;
  if (p >= 1) return k >= n ? 1 : 0;
  const logP = Math.log(p);
  const logQ = Math.log1p(-p);
  let logTerm = n * logQ;
  let sum = Math.exp(logTerm);
  for (let i = 1; i <= k; i++) {
    logTerm += Math.log((n - i + 1) / i) + logP - logQ;
    sum += Math.exp(logTerm);
  }
  return Math.min(1, sum);
}

/** Solves f(p) = 0 for a decreasing f on [0, 1]. */
function bisect(f: (p: number) => number): number {
  let low = 0, high = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (f(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function exactInterval(k: number, n: number, level: number): { lower: number; upper: number } {
  const alpha = 1 - level;
  // With no (or only) exceedances the interval is one-sided at the full level.
  if (k === 0) return { lower: 0, upper: 1 - alpha ** (1 / n) };
  if (k === n) return { lower: alpha ** (1 / n), upper: 1 };
  const lower = bisect((p) => binomialCdf(k - 1, n, p) - (1 - alpha / 2));
  const upper = bisect((p) => binomialCdf(k, n, p) - alpha / 2);
  return { lower, upper };
}

/** Linear interpolation between order statistics (Hyndman–Fan type 7). */
export function percentile(sorted: readonly number[], p: number): number {
  const at = ((sorted.length - 1) * p) / 100;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

const pct = (value: number): string => `${Number((100 * value).toPrecision(2))}%`;

export function exceedance(values: readonly number[], spec: LimitSpec, level: number, failed: number): ExceedanceResult {
  const n = values.length;
  const k = values.filter((v) => (spec.direction === "above" ? v > spec.limit : v < spec.limit)).length;
  const probability = k / n;
  const { lower, upper } = exactInterval(k, n, level);
  let moreRunsNeeded: number | null = null;
  if (k === 0) {
    const needed = Math.ceil(Math.log(1 - level) / Math.log(1 - ZERO_TARGET));
    if (needed > n) moreRunsNeeded = needed - n;
  } else if (k < WANTED_EXCEEDANCES) {
    moreRunsNeeded = Math.ceil((WANTED_EXCEEDANCES * n) / k) - n;
  }
  const side = spec.direction === "above" ? "above" : "below";
  const head = `"${spec.output}" ${side} ${spec.limit}`;
  const percent = `${Number((level * 100).toPrecision(4))}%`;
  const statement = (k === 0
    ? `${head}: no exceedance in ${n} run(s), which does not mean zero risk: below about ${pct(upper)}, at ${percent} confidence.`
    : `${head}: ${k} of ${n} run(s), ${pct(probability)} (between ${pct(lower)} and ${pct(upper)} at ${percent} confidence).`)
    + (moreRunsNeeded ? ` The limit is rare for this number of runs; about ${moreRunsNeeded} more would be needed${k === 0 ? ` to show it is below ${pct(ZERO_TARGET)}` : ""}.` : "")
    + (failed ? ` ${failed} failed run(s) are listed separately and not counted; they may be the critical ones.` : "");
  return {
    output: spec.output, limit: spec.limit, direction: spec.direction, exceedances: k, sampleCount: n, probability,
    interval: { level, lower, upper, method: "Clopper-Pearson exact" }, moreRunsNeeded, statement,
  };
}

export function parseLimits(raw: unknown, outputs: readonly string[]): LimitSpec[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 50) throw new Error("limits must be an array of at most 50 entries.");
  return raw.map((item, i) => {
    const r = (item ?? {}) as Record<string, unknown>;
    if (typeof r.output !== "string" || !outputs.includes(r.output)) throw new Error(`limits[${i}].output must be one of the declared outputs.`);
    if (typeof r.limit !== "number" || !Number.isFinite(r.limit)) throw new Error(`limits[${i}].limit must be a finite number.`);
    const direction = r.direction === undefined ? "above" : r.direction;
    if (direction !== "above" && direction !== "below") throw new Error(`limits[${i}].direction must be above or below.`);
    return { output: r.output, limit: r.limit, direction };
  });
}

export function parsePercentiles(raw: unknown): number[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 20 || raw.some((p) => typeof p !== "number" || !(p > 0 && p < 100))) {
    throw new Error("percentiles must be at most 20 numbers strictly between 0 and 100.");
  }
  return [...new Set(raw as number[])].sort((a, b) => a - b);
}
