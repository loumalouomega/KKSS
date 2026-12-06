/**
 * Expansion of a multi-parameter sweep into concrete rows.
 *
 * Pure. The row count is computed *before* anything is allocated, so an
 * oversized grid is refused with its arithmetic instead of being built and
 * truncated. A single parameter expands exactly like the original one-path
 * sweep (same labels), in either mode.
 */
import type { Json } from './contracts';

export const SWEEP_ROW_CAP = 50;
export const SWEEP_PARAMETER_CAP = 4;
export const SWEEP_SAMPLING_PARAMETER_CAP = 10;
export const DEFAULT_SWEEP_SEED = 1;
export type SweepMode = 'grid' | 'paired';
export type SweepSampling = 'latinHypercube' | 'sobol';
export interface SweepParameter { name: string; values: Json[] }
export interface SweepBoundParameter { name: string; min: number; max: number }
export interface SweepRow { label: string; assignment: Record<string, Json> }

const show = (value: Json): string => typeof value === 'string' ? value : JSON.stringify(value);
const roundSample = (value: number): number => {
  const rounded = Number(value.toPrecision(8));
  return Object.is(rounded, -0) ? 0 : rounded;
};

export function parseSweepMode(value: unknown): SweepMode {
  if (value === undefined || value === 'grid') return 'grid';
  if (value === 'paired') return 'paired';
  throw new Error('mode must be "grid" (all combinations) or "paired" (equal-length lists).');
}

export function parseSweepSampling(value: unknown): SweepSampling | undefined {
  if (value === undefined) return undefined;
  if (value === 'latinHypercube' || value === 'sobol') return value;
  throw new Error('sampling must be "latinHypercube" or "sobol".');
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Joe & Kuo (2008) primitive polynomials & initial direction numbers for dimensions 2..10.
// Dimension 1 uses v_k = 1 << (31 - k) (van der Corput base 2).
const SOBOL_SPECS: readonly { s: number; a: number; m: readonly number[] }[] = [
  { s: 1, a: 0, m: [1] }, // dim 2: x + 1
  { s: 2, a: 1, m: [1, 3] }, // dim 3: x^2 + x + 1
  { s: 3, a: 1, m: [1, 3, 1] }, // dim 4
  { s: 3, a: 2, m: [1, 1, 1] }, // dim 5
  { s: 4, a: 1, m: [1, 1, 3, 3] }, // dim 6
  { s: 4, a: 4, m: [1, 3, 5, 13] }, // dim 7
  { s: 5, a: 2, m: [1, 1, 5, 5, 17] }, // dim 8
  { s: 5, a: 4, m: [1, 1, 5, 5, 5] }, // dim 9
  { s: 5, a: 7, m: [1, 1, 7, 11, 19] }, // dim 10
];

function sobolDirectionNumbers(dim: number): Uint32Array {
  const dirs = new Uint32Array(32);
  if (dim === 0) {
    for (let k = 0; k < 32; k++) dirs[k] = (1 << (31 - k)) >>> 0;
    return dirs;
  }
  const { s, a, m } = SOBOL_SPECS[dim - 1];
  for (let k = 0; k < s; k++) dirs[k] = (m[k] << (31 - k)) >>> 0;
  for (let k = s; k < 32; k++) {
    let v = dirs[k - s] ^ (dirs[k - s] >>> s);
    for (let i = 1; i < s; i++) {
      if ((a >>> (s - 1 - i)) & 1) v ^= dirs[k - i];
    }
    dirs[k] = v >>> 0;
  }
  return dirs;
}

function sobolPoints(dimensions: number, count: number, seed: number): number[][] {
  const rng = mulberry32(seed);
  // Cranley-Patterson / digital shift per dimension from the recorded seed for deterministic reproducibility.
  const shifts = Array.from({ length: dimensions }, () => ((rng() * 0x100000000) >>> 0));
  const directions = Array.from({ length: dimensions }, (_, d) => sobolDirectionNumbers(d));
  const x = new Uint32Array(dimensions);
  const points: number[][] = [];
  for (let i = 0; i < count; i++) {
    if (i > 0) {
      // Gray-code index of the rightmost zero bit of i - 1
      let c = 0;
      let val = i - 1;
      while ((val & 1) === 1) { val >>>= 1; c++; }
      for (let d = 0; d < dimensions; d++) x[d] = (x[d] ^ directions[d][c]) >>> 0;
    }
    const row: number[] = [];
    for (let d = 0; d < dimensions; d++) {
      row.push(((x[d] ^ shifts[d]) >>> 0) / 4294967296);
    }
    points.push(row);
  }
  return points;
}

function latinHypercubePoints(dimensions: number, count: number, seed: number): number[][] {
  const rng = mulberry32(seed);
  const strata: number[][] = [];
  for (let d = 0; d < dimensions; d++) {
    const perm = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    strata.push(perm);
  }
  const points: number[][] = [];
  for (let i = 0; i < count; i++) {
    const row: number[] = [];
    for (let d = 0; d < dimensions; d++) {
      row.push((strata[d][i] + rng()) / count);
    }
    points.push(row);
  }
  return points;
}

export function expandSampledSweep(
  parameters: SweepBoundParameter[],
  sampling: SweepSampling,
  count: number,
  seed: number = DEFAULT_SWEEP_SEED,
): { rows: SweepRow[]; count: number; seed: number; sampling: SweepSampling; summary: string } {
  if (!Array.isArray(parameters) || parameters.length < 1 || parameters.length > SWEEP_SAMPLING_PARAMETER_CAP) {
    throw new Error(`Sample 1–${SWEEP_SAMPLING_PARAMETER_CAP} parameters.`);
  }
  if (!Number.isInteger(count) || count < 1 || count > SWEEP_ROW_CAP) {
    throw new Error(`Row count must be an integer between 1 and ${SWEEP_ROW_CAP}.`);
  }
  if (!Number.isInteger(seed)) throw new Error('seed must be an integer.');
  const normalizedSeed = seed >>> 0;
  const names = new Set<string>();
  for (const parameter of parameters) {
    if (!parameter || typeof parameter.name !== 'string' || !parameter.name) throw new Error('Every sweep parameter needs a name.');
    if (names.has(parameter.name)) throw new Error(`"${parameter.name}" is swept twice.`);
    names.add(parameter.name);
    if (typeof parameter.min !== 'number' || !Number.isFinite(parameter.min) || typeof parameter.max !== 'number' || !Number.isFinite(parameter.max)) {
      throw new Error(`"${parameter.name}" needs finite numeric min and max bounds.`);
    }
    if (parameter.min >= parameter.max) throw new Error(`"${parameter.name}" needs min < max.`);
  }
  const unitPoints = sampling === 'latinHypercube'
    ? latinHypercubePoints(parameters.length, count, normalizedSeed)
    : sobolPoints(parameters.length, count, normalizedSeed);
  const rows: SweepRow[] = unitPoints.map(point => {
    const assignment: Record<string, Json> = {};
    parameters.forEach((parameter, d) => {
      assignment[parameter.name] = roundSample(parameter.min + point[d] * (parameter.max - parameter.min));
    });
    return {
      label: parameters.map(parameter => `${parameter.name}=${show(assignment[parameter.name])}`).join(', '),
      assignment,
    };
  });
  const samplingLabel = sampling === 'latinHypercube' ? 'Latin Hypercube' : 'Sobol';
  const summary = `${samplingLabel} ${parameters.length} parameter${parameters.length === 1 ? '' : 's'} → ${count} rows (seed ${normalizedSeed})`;
  return { rows, count, seed: normalizedSeed, sampling, summary };
}

export function expandSweep(parameters: SweepParameter[], mode: SweepMode): { rows: SweepRow[]; count: number; summary: string } {
  if (!Array.isArray(parameters) || parameters.length < 1 || parameters.length > SWEEP_PARAMETER_CAP) throw new Error(`Sweep 1–${SWEEP_PARAMETER_CAP} parameters.`);
  const names = new Set<string>();
  for (const parameter of parameters) {
    if (!parameter || typeof parameter.name !== 'string' || !parameter.name) throw new Error('Every sweep parameter needs a name.');
    if (names.has(parameter.name)) throw new Error(`"${parameter.name}" is swept twice.`);
    names.add(parameter.name);
    if (!Array.isArray(parameter.values) || parameter.values.length < 1) throw new Error(`"${parameter.name}" needs at least one value.`);
    if (new Set(parameter.values.map(value => JSON.stringify(value))).size !== parameter.values.length) throw new Error(`"${parameter.name}" has repeated values.`);
  }
  let count: number, summary: string;
  if (mode === 'paired') {
    const lengths = parameters.map(parameter => parameter.values.length);
    if (new Set(lengths).size !== 1) throw new Error(`Paired lists must have equal length (${parameters.map((p, i) => `${p.name}: ${lengths[i]}`).join(', ')}).`);
    count = lengths[0];
    summary = `paired ${parameters.length} list${parameters.length === 1 ? '' : 's'} → ${count} rows`;
  } else {
    count = parameters.reduce((product, parameter) => product * parameter.values.length, 1);
    summary = `grid ${parameters.map(parameter => parameter.values.length).join(' × ')}${parameters.length > 1 ? ` = ${count}` : ''} rows`;
  }
  if (count > SWEEP_ROW_CAP) throw new Error(`The sweep expands to ${parameters.length > 1 && mode === 'grid' ? `${parameters.map(p => p.values.length).join(' × ')} = ` : ''}${count} rows; the cap is ${SWEEP_ROW_CAP}.`);
  const rows: SweepRow[] = [];
  for (let index = 0; index < count; index++) {
    const assignment: Record<string, Json> = {};
    if (mode === 'paired') parameters.forEach(parameter => { assignment[parameter.name] = parameter.values[index]; });
    else {
      let rest = index;
      // Last parameter varies fastest, so rows read like nested loops.
      for (let k = parameters.length - 1; k >= 0; k--) {
        const size = parameters[k].values.length;
        assignment[parameters[k].name] = parameters[k].values[rest % size];
        rest = Math.floor(rest / size);
      }
    }
    const ordered = Object.fromEntries(parameters.map(parameter => [parameter.name, assignment[parameter.name]]));
    rows.push({ label: parameters.map(parameter => `${parameter.name}=${show(ordered[parameter.name])}`).join(', '), assignment: ordered });
  }
  return { rows, count, summary };
}
