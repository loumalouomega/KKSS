/**
 * Uniaxial fatigue assessment from a stress history (pure, Electron-free).
 *
 * A stress history is reduced to turning points, counted with the standard
 * four-point rainflow rule (full cycles kept at count 1, boundary half cycles
 * at count 0.5), optionally corrected for mean stress (Goodman or Gerber),
 * looked up on a user-supplied S-N curve (log-log interpolation) and summed
 * with Miner's rule. Nothing is extrapolated or guessed: an amplitude outside
 * the supplied S-N range is reported as out-of-range and the total damage is
 * withheld (partialDamage still carries the in-range sum). The S-N stress
 * variable is a stress RANGE, matching the cycle range |peak - valley|.
 */
import type { AppTool } from "../chat/appTools";
import { fatigueKernel } from "./kkssCore";

export interface StressSample { time?: number; value: number }
export type StressInput = number | StressSample;
export interface SnPoint { stressRange: number; cycles: number }
export type MeanStressCorrection = "none" | "goodman" | "gerber";

export interface RainflowCycle {
  range: number;
  mean: number;
  /** 1 for a closed full cycle, 0.5 for a residual half cycle. */
  count: 1 | 0.5;
  /** Sample indices of the two turning points in the supplied history. */
  startIndex: number;
  endIndex: number;
}

export interface OutOfRangeCycle {
  range: number;
  effectiveRange: number;
  mean: number;
  count: 1 | 0.5;
  startIndex: number;
  endIndex: number;
  reason: string;
}

export interface ControllingCycle {
  range: number;
  effectiveRange: number;
  mean: number;
  count: 1 | 0.5;
  startIndex: number;
  endIndex: number;
  cyclesToFailure: number;
  damage: number;
}

export interface FatigueAssessment {
  version: 1;
  sampleCount: number;
  startTime?: number;
  endTime?: number;
  unit?: string;
  range: { min: number; max: number };
  fullCycles: number;
  halfCycles: number;
  cycles: RainflowCycle[];
  totalCycleCount: number;
  cyclesTruncated: boolean;
  meanStressCorrection: MeanStressCorrection;
  ultimateStrength?: number;
  snCurve: Array<SnPoint & { log10Range: number; log10Cycles: number }>;
  interpolation: "log-log";
  damage: number | null;
  partialDamage: number;
  complete: boolean;
  outOfRange: OutOfRangeCycle[];
  controllingCycles: ControllingCycle[];
  formula: string;
  inputs: {
    sampleCount: number;
    fullCycles: number;
    halfCycles: number;
    meanStressCorrection: MeanStressCorrection;
    ultimateStrength?: number;
    unit?: string;
  };
  assumptions: string[];
  exclusions: string[];
  findings: string[];
}

export interface FatigueOptions {
  meanStressCorrection?: MeanStressCorrection;
  ultimateStrength?: number;
  unit?: string;
  /** Maximum cycles returned in `cycles`/`controllingCycles` (the damage always sums every cycle). */
  cycleLimit?: number;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const outputLimit = (value: unknown): number =>
  finite(value) ? Math.min(5000, Math.max(1, Math.floor(value))) : 200;

/** Parse a history of numbers or {time, value} objects; times must be strictly increasing when given. */
export function parseStressSamples(raw: unknown): { values: number[]; times?: number[] } {
  if (!Array.isArray(raw)) throw new Error("samples must be an array of numbers or {time, value} objects.");
  if (raw.length < 2) throw new Error("A stress history needs at least two samples.");
  if (raw.length > 200000) throw new Error("A stress history is limited to 200000 samples.");
  const values: number[] = [];
  const kind = typeof raw[0] === "number" ? "number" : "object";
  const candidateTimes: (number | undefined)[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item === "number") {
      if (kind !== "number") throw new Error("Use either all numbers or all {time, value} samples, not a mixture.");
      if (!finite(item)) throw new Error(`Sample ${i} is not a finite number.`);
      values.push(item);
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      if (kind !== "object") throw new Error("Use either all numbers or all {time, value} samples, not a mixture.");
      const record = item as Record<string, unknown>;
      if (!finite(record.value)) throw new Error(`Sample ${i} needs a finite value.`);
      if (record.time !== undefined && !finite(record.time)) throw new Error(`Sample ${i} needs a finite time.`);
      candidateTimes.push(finite(record.time) ? record.time : undefined);
      values.push(record.value);
    } else {
      throw new Error(`Sample ${i} must be a number or a {time, value} object.`);
    }
  }
  const timed = candidateTimes.some(t => t !== undefined);
  if (timed && candidateTimes.some(t => t === undefined)) throw new Error("Either every sample supplies time or none does.");
  let times: number[] | undefined;
  if (timed) {
    times = candidateTimes as number[];
    for (let i = 1; i < times.length; i++) if (times[i] <= times[i - 1]) throw new Error("Sample times must be strictly increasing.");
  }
  return { values, ...(times ? { times } : {}) };
}

/** Parse and validate an S-N curve; points are sorted by increasing stress range. */
export function parseSnCurve(raw: unknown): SnPoint[] {
  if (!Array.isArray(raw) || raw.length < 2) throw new Error("snCurve needs at least two {stressRange, cycles} points.");
  if (raw.length > 100) throw new Error("snCurve is limited to 100 points.");
  const points: SnPoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`snCurve point ${i} must be an object.`);
    const r = item as Record<string, unknown>;
    if (!finite(r.stressRange) || r.stressRange <= 0) throw new Error(`snCurve point ${i} needs a positive stressRange.`);
    if (!finite(r.cycles) || r.cycles <= 0) throw new Error(`snCurve point ${i} needs positive cycles.`);
    points.push({ stressRange: r.stressRange, cycles: r.cycles });
  }
  points.sort((a, b) => a.stressRange - b.stressRange);
  for (let i = 1; i < points.length; i++) {
    if (points[i].stressRange === points[i - 1].stressRange) throw new Error("snCurve has duplicate stressRange values.");
    if (!(points[i].cycles < points[i - 1].cycles)) throw new Error("snCurve cycles must strictly decrease as stressRange increases.");
  }
  return points;
}

interface TurningPoint { value: number; index: number }

function turningPoints(values: readonly number[]): TurningPoint[] {
  const compressed: TurningPoint[] = [];
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (compressed.length && compressed[compressed.length - 1].value === value) {
      compressed[compressed.length - 1].index = i;
    } else {
      compressed.push({ value, index: i });
    }
  }
  if (compressed.length <= 2) return compressed;
  const out: TurningPoint[] = [compressed[0]];
  for (let i = 1; i + 1 < compressed.length; i++) {
    const a = compressed[i - 1].value, b = compressed[i].value, c = compressed[i + 1].value;
    if ((b - a) * (c - b) < 0) out.push(compressed[i]);
  }
  out.push(compressed[compressed.length - 1]);
  return out;
}

/** Four-point rainflow count of a stress history. Every cycle keeps its sample indices. */
export function rainflowCount(values: readonly number[]): RainflowCycle[] {
  if (values.length < 2) return [];
  const stack: TurningPoint[] = [];
  const cycles: RainflowCycle[] = [];
  for (const point of turningPoints(values)) {
    stack.push(point);
    while (stack.length >= 4) {
      const n = stack.length;
      const a = stack[n - 4], b = stack[n - 3], c = stack[n - 2], d = stack[n - 1];
      const x = Math.abs(b.value - a.value), y = Math.abs(c.value - b.value), z = Math.abs(d.value - c.value);
      if (!(y <= x && y <= z)) break;
      cycles.push({ range: y, mean: (b.value + c.value) / 2, count: 1, startIndex: b.index, endIndex: c.index });
      stack.splice(n - 3, 2);
    }
  }
  for (let i = 0; i + 1 < stack.length; i++) {
    const a = stack[i], b = stack[i + 1];
    cycles.push({ range: Math.abs(b.value - a.value), mean: (a.value + b.value) / 2, count: 0.5, startIndex: a.index, endIndex: b.index });
  }
  return cycles;
}

/** Interpolate log10(N) linearly against log10(stressRange); undefined outside the supplied range. */
export function cyclesToFailure(sn: readonly SnPoint[], stressRange: number): number | undefined {
  if (!finite(stressRange) || stressRange <= 0 || sn.length < 2) return undefined;
  if (stressRange < sn[0].stressRange || stressRange > sn[sn.length - 1].stressRange) return undefined;
  for (let i = 0; i + 1 < sn.length; i++) {
    const a = sn[i], b = sn[i + 1];
    if (stressRange >= a.stressRange && stressRange <= b.stressRange) {
      if (stressRange === a.stressRange) return a.cycles;
      if (stressRange === b.stressRange) return b.cycles;
      const la = Math.log10(a.stressRange), lb = Math.log10(b.stressRange);
      const fraction = (Math.log10(stressRange) - la) / (lb - la);
      const logN = Math.log10(a.cycles) + fraction * (Math.log10(b.cycles) - Math.log10(a.cycles));
      return 10 ** logN;
    }
  }
  return undefined;
}

export function trueStressRange(range: number, mean: number, method: MeanStressCorrection, ultimateStrength?: number): number {
  if (method === "none") return range;
  if (!finite(ultimateStrength) || ultimateStrength <= 0) throw new Error("Mean-stress correction requires a positive ultimateStrength.");
  const amplitude = range / 2;
  const ratio = mean / ultimateStrength;
  const denominator = method === "goodman" ? 1 - ratio : 1 - ratio * ratio;
  if (!(denominator > 0)) return Number.POSITIVE_INFINITY;
  return 2 * (amplitude / denominator);
}

export interface FatigueKernelResult {
  fullCycles: number;
  halfCycles: number;
  totalCycleCount: number;
  zeroRangeCycles: number;
  complete: boolean;
  partialDamage: number;
  rangeMin: number;
  rangeMax: number;
  cycles: RainflowCycle[];
  outOfRange: Array<RainflowCycle & { effectiveRange: number; code: 1 | 2 | 3 }>;
  controlling: ControllingCycle[];
}

function fatigueKernelTs(
  values: readonly number[],
  sn: readonly SnPoint[],
  method: MeanStressCorrection,
  ultimateStrength: number | undefined,
  limit: number,
): FatigueKernelResult {
  const rawCycles = rainflowCount(values);
  const nonzero = rawCycles.filter(cycle => cycle.range > 0);
  const fullCycles = nonzero.filter(cycle => cycle.count === 1).length;
  const halfCycles = nonzero.filter(cycle => cycle.count === 0.5).length;
  const outOfRange: FatigueKernelResult["outOfRange"] = [];
  const scored: ControllingCycle[] = [];
  let partialDamage = 0;
  for (const cycle of nonzero) {
    let effectiveRange: number;
    try {
      effectiveRange = trueStressRange(cycle.range, cycle.mean, method, ultimateStrength);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
    if (!Number.isFinite(effectiveRange)) {
      outOfRange.push({ ...cycle, effectiveRange: 0, code: 3 });
      continue;
    }
    const life = cyclesToFailure(sn, effectiveRange);
    if (life === undefined) {
      outOfRange.push({ ...cycle, effectiveRange, code: effectiveRange < sn[0].stressRange ? 1 : 2 });
      continue;
    }
    const damage = cycle.count / life;
    partialDamage += damage;
    scored.push({ ...cycle, effectiveRange, cyclesToFailure: life, damage });
  }
  scored.sort((a, b) => b.damage - a.damage || b.range - a.range || a.startIndex - b.startIndex);
  let rangeMin = values[0], rangeMax = values[0];
  for (const value of values) { if (value < rangeMin) rangeMin = value; if (value > rangeMax) rangeMax = value; }
  return {
    fullCycles, halfCycles, totalCycleCount: nonzero.length,
    zeroRangeCycles: rawCycles.length - nonzero.length,
    complete: outOfRange.length === 0, partialDamage, rangeMin, rangeMax,
    cycles: nonzero.slice(0, limit), outOfRange, controlling: scored.slice(0, limit),
  };
}

function fatigueKernelWasm(
  values: readonly number[],
  sn: readonly SnPoint[],
  method: MeanStressCorrection,
  ultimateStrength: number | undefined,
  limit: number,
): FatigueKernelResult | undefined {
  const methodCode = method === "none" ? 0 : method === "goodman" ? 1 : 2;
  const snRanges = Float64Array.from(sn, point => point.stressRange);
  const snCycles = Float64Array.from(sn, point => point.cycles);
  const out = fatigueKernel(values, snRanges, snCycles, limit, methodCode, ultimateStrength ?? 0);
  if (!out || out.length < 12) return undefined;
  const totalCycleCount = out[2];
  const outCount = out[4];
  const returnedCycles = out[9];
  const returnedControlling = out[10];
  const expected = 12 + returnedCycles * 5 + outCount * 7 + returnedControlling * 8;
  if (!Number.isInteger(totalCycleCount) || !Number.isInteger(outCount) || !Number.isInteger(returnedCycles) || !Number.isInteger(returnedControlling)
    || returnedCycles < 0 || returnedControlling < 0 || outCount < 0 || out.length !== expected) return undefined;
  const cycles: RainflowCycle[] = [];
  let offset = 12;
  for (let i = 0; i < returnedCycles; i++) {
    cycles.push({
      range: out[offset], mean: out[offset + 1], count: out[offset + 2] === 1 ? 1 : 0.5,
      startIndex: out[offset + 3], endIndex: out[offset + 4],
    });
    offset += 5;
  }
  const outOfRange: FatigueKernelResult["outOfRange"] = [];
  for (let i = 0; i < outCount; i++) {
    outOfRange.push({
      range: out[offset], mean: out[offset + 1], count: out[offset + 2] === 1 ? 1 : 0.5,
      startIndex: out[offset + 3], endIndex: out[offset + 4],
      effectiveRange: out[offset + 5], code: out[offset + 6] as 1 | 2 | 3,
    });
    offset += 7;
  }
  const controlling: ControllingCycle[] = [];
  for (let i = 0; i < returnedControlling; i++) {
    controlling.push({
      range: out[offset], mean: out[offset + 1], count: out[offset + 2] === 1 ? 1 : 0.5,
      startIndex: out[offset + 3], endIndex: out[offset + 4],
      effectiveRange: out[offset + 5], cyclesToFailure: out[offset + 6], damage: out[offset + 7],
    });
    offset += 8;
  }
  return {
    fullCycles: out[0], halfCycles: out[1], totalCycleCount,
    zeroRangeCycles: out[3], complete: out[5] !== 0, partialDamage: out[6],
    rangeMin: out[7], rangeMax: out[8], cycles, outOfRange, controlling,
  };
}

function outOfRangeReason(
  entry: FatigueKernelResult["outOfRange"][number],
  method: MeanStressCorrection,
  ultimateStrength: number | undefined,
  sn: readonly SnPoint[],
): string {
  if (entry.code === 3) {
    return `${method} correction denominator is non-positive (mean ${entry.mean} against ultimate strength ${ultimateStrength}).`;
  }
  if (entry.code === 1) {
    return `effective stress range ${entry.effectiveRange} is below the supplied S-N minimum ${sn[0].stressRange}; no extrapolation is made.`;
  }
  return `effective stress range ${entry.effectiveRange} is above the supplied S-N maximum ${sn[sn.length - 1].stressRange}; no extrapolation is made.`;
}

function analyzeFatigue(
  samples: unknown,
  snRaw: unknown,
  options: FatigueOptions,
  kernel: (values: readonly number[], sn: readonly SnPoint[], method: MeanStressCorrection, ultimateStrength: number | undefined, limit: number) => FatigueKernelResult,
): FatigueAssessment {
  const { values, times } = parseStressSamples(samples);
  const sn = parseSnCurve(snRaw);
  const method = options.meanStressCorrection ?? "none";
  if (method !== "none" && method !== "goodman" && method !== "gerber") throw new Error("meanStressCorrection must be none, goodman or gerber.");
  const ultimateStrength = options.ultimateStrength;
  if (method !== "none" && (!finite(ultimateStrength) || ultimateStrength <= 0)) {
    throw new Error(`${method} mean-stress correction requires a positive ultimateStrength.`);
  }
  if (options.unit !== undefined && (typeof options.unit !== "string" || !options.unit.trim())) throw new Error("unit must be a non-empty label when given.");
  const unit = options.unit?.trim();
  const limit = outputLimit(options.cycleLimit);
  const result = kernel(values, sn, method, ultimateStrength, limit);
  const { fullCycles, halfCycles, totalCycleCount, zeroRangeCycles, complete, partialDamage } = result;
  const cycles = result.cycles;
  const damage = complete ? partialDamage : null;
  const outOfRange: OutOfRangeCycle[] = result.outOfRange.map(entry => ({
    range: entry.range, mean: entry.mean, count: entry.count,
    startIndex: entry.startIndex, endIndex: entry.endIndex,
    effectiveRange: entry.effectiveRange,
    reason: outOfRangeReason(entry, method, ultimateStrength, sn),
  }));
  const findings: string[] = [];
  if (!complete) findings.push(`${outOfRange.length} out-of-range cycle(s) fall outside the supplied S-N range or valid mean-stress range; total damage is withheld (partialDamage covers only in-range cycles).`);
  if (zeroRangeCycles > 0) findings.push(`${zeroRangeCycles} constant-value zero-range cycle(s) carry no stress range and contribute zero damage.`);
  if (values.every(value => value === values[0])) findings.push("The stress history is constant; no cycles were counted.");
  if (unit === undefined) findings.push("No stress unit label was supplied; S-N stress ranges are assumed to be in the same unit as the history.");
  const assumptions = [
    "Uniaxial scalar stress history; multiaxial stress states, plasticity history and environmental effects are outside this assessment.",
    `S-N curve uses stress RANGE (peak minus valley) on supplied points only; interpolation is log10(N) linear in log10(stress range) with no extrapolation.`,
    "Rainflow uses the standard four-point rule; residual boundary half cycles are kept at count 0.5 and summed with count 1 full cycles by Miner's linear damage rule.",
    method === "none" ? "No mean-stress correction was applied." : `Mean-stress correction: ${method === "goodman" ? "Goodman" : "Gerber"} with ultimate strength ${ultimateStrength}; negative means are handled by the same formula.`,
    "Damage is an index, never a safety factor or crack-life prediction; a complete flag is required before treating it as total.",
  ];
  return {
    version: 1,
    sampleCount: values.length,
    ...(times?.length ? { startTime: times[0], endTime: times[times.length - 1] } : {}),
    ...(unit ? { unit } : {}),
    range: { min: result.rangeMin, max: result.rangeMax },
    fullCycles, halfCycles,
    cycles, totalCycleCount, cyclesTruncated: totalCycleCount > cycles.length,
    meanStressCorrection: method,
    ...(method !== "none" ? { ultimateStrength } : {}),
    snCurve: sn.map(point => ({ ...point, log10Range: Math.log10(point.stressRange), log10Cycles: Math.log10(point.cycles) })),
    interpolation: "log-log",
    damage, partialDamage, complete, outOfRange, controllingCycles: result.controlling,
    formula: "For each rainflow cycle i: effectiveRange_i = meanStressCorrection(range_i, mean_i); damage = sum(count_i / N(effectiveRange_i)), where log10(N) interpolates the supplied S-N points and out-of-range cycles withhold the total.",
    inputs: {
      sampleCount: values.length, fullCycles, halfCycles, meanStressCorrection: method,
      ...(method !== "none" ? { ultimateStrength } : {}), ...(unit ? { unit } : {}),
    },
    assumptions, exclusions: [
      "Only non-zero stress ranges are counted; constant-value samples collapse to their turning points and never create cycles.",
      "No smoothing, filtering or resampling is applied to the history; every supplied sample participates in turning-point extraction.",
    ],
    findings,
  };
}

export function assessFatigue(samples: unknown, snRaw: unknown, options: FatigueOptions = {}): FatigueAssessment {
  return analyzeFatigue(samples, snRaw, options, (values, sn, method, ultimateStrength, limit) =>
    fatigueKernelWasm(values, sn, method, ultimateStrength, limit) ?? fatigueKernelTs(values, sn, method, ultimateStrength, limit));
}

/** Oracle/fallback path using only the TypeScript numeric kernel. */
export function assessFatigueTs(samples: unknown, snRaw: unknown, options: FatigueOptions = {}): FatigueAssessment {
  return analyzeFatigue(samples, snRaw, options, fatigueKernelTs);
}

export function fatigueTool(): AppTool {
  return {
    name: "app__run_fatigue_assessment",
    description:
      "Read-only uniaxial fatigue assessment of a stress history: four-point rainflow counting (full cycles count 1, residual half cycles count 0.5, sample indices retained), user-supplied S-N points interpreted as stress RANGE vs cycles with log-log interpolation and no extrapolation, optional Goodman or Gerber mean-stress correction (needs positive ultimateStrength), Miner damage and controlling cycles. An amplitude outside the S-N range or an invalid mean is reported in outOfRange and damage is null (partialDamage covers in-range cycles only); a constant history yields zero cycles. Returns formula, inputs, assumptions, exclusions and findings (including undeclared unit); never solves or writes.",
    inputSchema: {
      type: "object",
      properties: {
        samples: {
          type: "array", minItems: 2, maxItems: 200000,
          items: { anyOf: [{ type: "number" }, { type: "object", properties: { time: { type: "number" }, value: { type: "number" } }, required: ["value"], additionalProperties: false }] },
          description: "Stress history in order: numbers or {time, value} objects with strictly increasing times.",
        },
        snCurve: {
          type: "array", minItems: 2, maxItems: 100,
          items: { type: "object", properties: { stressRange: { type: "number" }, cycles: { type: "number" } }, required: ["stressRange", "cycles"], additionalProperties: false },
          description: "User-supplied S-N points: stress range (same unit as samples) and cycles to failure; ranges increase as cycles decrease.",
        },
        meanStressCorrection: { type: "string", enum: ["none", "goodman", "gerber"] },
        ultimateStrength: { type: "number", description: "Positive ultimate strength in the stress unit; required for goodman/gerber." },
        unit: { type: "string", description: "Optional stress unit label; shown beside stress ranges on the result, never converted." },
        cycleLimit: { type: "integer", minimum: 1, maximum: 5000, description: "Maximum cycles returned in the cycle lists (default 200); damage always uses every cycle." },
      },
      required: ["samples", "snCurve"],
      additionalProperties: false,
    },
    invoke: async (args) => assessFatigue(args.samples, args.snCurve, {
      ...(args.meanStressCorrection !== undefined ? { meanStressCorrection: args.meanStressCorrection as MeanStressCorrection } : {}),
      ...(args.ultimateStrength !== undefined ? { ultimateStrength: args.ultimateStrength as number } : {}),
      ...(args.unit !== undefined ? { unit: args.unit as string } : {}),
      ...(args.cycleLimit !== undefined ? { cycleLimit: args.cycleLimit as number } : {}),
    }),
  };
}
