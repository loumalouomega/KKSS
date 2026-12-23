import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Core {
  memory: WebAssembly.Memory;
  reserve(doubles: number): number;
  output(): number;
  guard(bytes: number, adapterLength: number): number;
  envelope(width: number): number;
  wake_kernel(n: number, blockCount: number, lagLimit: number): number;
  fatigue_kernel(n: number, m: number, limit: number, method: number, ultimate: number): number;
  scalar_profile_kernel(n: number, dx: number, domainLength: number, low: number, high: number): number;
  interface_overlap_kernel(ns: number, nt: number, nst: number, ntt: number): number;
  field_differences_kernel(na: number, nb: number, ea: number, eb: number, bboxTolerance: number): number;
  closed_surface_kernel(nodeCount: number, facetCount: number): number;
  mac_matrix_kernel(nd: number, nr: number, nc: number): number;
  sensor_csv_kernel(bytes: number): number;
  rank_stats_kernel(n: number, nx: number, ny: number, bins: number): number;
  manufactured_level_kernel(terms: number, points: number, elements: number, length: number, coefficient: number, sign: number): number;
}

let instance: Core | null | undefined;
let compiled: WebAssembly.Module | undefined;
// Wasm memory only grows. Drop an instance after an unusually large call so its
// peak is not held for the rest of the session; the compiled module is kept.
const RETAINED_BYTES = 32 * 1024 * 1024;
// Calls are synchronous. Rust may grow memory on every call, so never cache
// views and copy results before returning them to another consumer.
function compute(run: (core: Core) => number): Float64Array | undefined {
  if (instance === null) return undefined;
  try {
    if (!instance) {
      compiled ??= new WebAssembly.Module(readFileSync(join(__dirname, 'kkss_core.wasm')));
      instance = new WebAssembly.Instance(compiled).exports as unknown as Core;
    }
    const length = run(instance);
    const result = length < 0 ? undefined : new Float64Array(instance.memory.buffer, instance.output(), length).slice();
    if (instance.memory.buffer.byteLength > RETAINED_BYTES) instance = undefined;
    return result;
  } catch {
    instance = null; // Never reuse a trapped instance.
    return undefined;
  }
}

/** Reserve first: it may grow memory, which detaches the previous buffer. */
function reserveInput(core: Core, length: number): Float64Array {
  const pointer = core.reserve(length);
  return new Float64Array(core.memory.buffer, pointer, length);
}

/** Interleaved iteration/residual values. NaN marks a missing residual. */
export function guardPairs(text: string, adapter: string): Float64Array | undefined {
  return compute(core => {
    const prefix = Buffer.byteLength(adapter);
    const bytes = prefix + Buffer.byteLength(text);
    const ptr = core.reserve(Math.ceil(bytes / 8));
    const input = Buffer.from(core.memory.buffer, ptr, bytes);
    input.write(adapter);
    input.write(text, prefix);
    return core.guard(bytes, prefix);
  });
}

export function wasmEnvelope(values: Float64Array, width: number): Float64Array | undefined {
  return compute(core => {
    reserveInput(core, values.length).set(values);
    return core.envelope(width);
  });
}

/** Bounded wake numeric kernel input `[times, values]`; undefined falls back to TS. */
export function wakeKernel(times: ArrayLike<number>, values: ArrayLike<number>, blockCount: number, lagLimit: number): Float64Array | undefined {
  const n = times.length;
  if (n !== values.length) return undefined;
  return compute(core => {
    const input = reserveInput(core, 2 * n);
    input.set(times, 0);
    input.set(values, n);
    return core.wake_kernel(n, blockCount, lagLimit);
  });
}

/** Rainflow/S-N kernel over parsed values and sorted S-N points; undefined falls back to TS. */
export function fatigueKernel(
  values: ArrayLike<number>,
  snRanges: ArrayLike<number>,
  snCycles: ArrayLike<number>,
  limit: number,
  method: number,
  ultimateStrength: number,
): Float64Array | undefined {
  const n = values.length;
  const m = snRanges.length;
  if (m !== snCycles.length) return undefined;
  return compute(core => {
    const input = reserveInput(core, n + 2 * m);
    input.set(values, 0);
    input.set(snRanges, n);
    input.set(snCycles, n + m);
    return core.fatigue_kernel(n, m, limit, method, ultimateStrength);
  });
}

/** Periodic scalar profile numeric kernel; undefined falls back to TS. */
export function scalarProfileKernel(
  values: ArrayLike<number>,
  dx: number,
  domainLength: number,
  lowFraction: number,
  highFraction: number,
): Float64Array | undefined {
  const n = values.length;
  return compute(core => {
    reserveInput(core, n).set(values as ArrayLike<number>);
    return core.scalar_profile_kernel(n, dx, domainLength, lowFraction, highFraction);
  });
}

/** Prepared nonmatching-interface overlap sweep; undefined falls back to TS. */
export function interfaceOverlapKernel(input: Float64Array, ns: number, nt: number, nst: number, ntt: number): Float64Array | undefined {
  if (ns < 1 || nt < 1 || input.length !== 9 + (ns + 1) + (nt + 1) + (nst + ntt) * 9) return undefined;
  return compute(core => {
    reserveInput(core, input.length).set(input);
    return core.interface_overlap_kernel(ns, nt, nst, ntt);
  });
}

/** Prepared 2D field-differences sweep; undefined falls back to TS. */
export function fieldDifferencesKernel(
  input: Float64Array,
  na: number,
  nb: number,
  ea: number,
  eb: number,
  bboxTolerance: number,
): Float64Array | undefined {
  const expected = na * 3 + ea * 5 + nb * 3 + eb * 5;
  if (na < 3 || nb < 3 || ea < 1 || eb < 1 || input.length !== expected) return undefined;
  return compute(core => {
    reserveInput(core, input.length).set(input);
    return core.field_differences_kernel(na, nb, ea, eb, bboxTolerance);
  });
}

/** Closed-surface edge/winding/volume kernel; undefined falls back to TS. */
export function closedSurfaceKernel(input: Float64Array, nodeCount: number, facetCount: number): Float64Array | undefined {
  if (nodeCount < 3 || facetCount < 1 || input.length !== nodeCount * 3 + facetCount * 5) return undefined;
  return compute(core => {
    reserveInput(core, input.length).set(input);
    return core.closed_surface_kernel(nodeCount, facetCount);
  });
}

/** Mass-weighted MAC matrix kernel; undefined falls back to TS. */
export function macMatrixKernel(
  weights: ArrayLike<number>,
  refShapes: ReadonlyArray<ArrayLike<number>>,
  candShapes: ReadonlyArray<ArrayLike<number>>,
): Float64Array | undefined {
  const nd = weights.length;
  const nr = refShapes.length, nc = candShapes.length;
  if (nd < 1 || nr < 1 || nc < 1) return undefined;
  if (refShapes.some(shape => shape.length !== nd) || candShapes.some(shape => shape.length !== nd)) return undefined;
  return compute(core => {
    const total = nd + (nr + nc) * nd;
    const input = reserveInput(core, total);
    input.set(weights, 0);
    let offset = nd;
    for (const shape of refShapes) { input.set(shape, offset); offset += nd; }
    for (const shape of candShapes) { input.set(shape, offset); offset += nd; }
    return core.mac_matrix_kernel(nd, nr, nc);
  });
}

/** Sensor CSV parser kernel: sorted [time, value, uncertainty] triples (-1 = absent). */
export function sensorCsvKernel(csv: string): Float64Array | undefined {
  return compute(core => {
    const bytes = Buffer.byteLength(csv);
    const ptr = core.reserve(Math.ceil(bytes / 8));
    const input = Buffer.from(core.memory.buffer, ptr, bytes);
    input.write(csv);
    return core.sensor_csv_kernel(bytes);
  });
}

/**
 * Spearman rho for each y then x (NaN when a column is constant), followed by
 * the binned between-group variance in the same order when `bins > 0`.
 */
export function rankStatsKernel(x: ReadonlyArray<ArrayLike<number>>, y: ReadonlyArray<ArrayLike<number>>, bins: number): Float64Array | undefined {
  const n = x[0]?.length ?? 0;
  const columns = [...x, ...y];
  if (n < 2 || columns.some(column => column.length !== n)) return undefined;
  return compute(core => {
    const input = reserveInput(core, columns.length * n);
    columns.forEach((column, index) => input.set(column, index * n));
    return core.rank_stats_kernel(n, x.length, y.length, bins);
  });
}

/** One manufactured-solution mesh level: six raw error and norm integrals. */
export function manufacturedLevelKernel(
  terms: ReadonlyArray<readonly [kind: number, coefficient: number, parameter: number]>,
  rule: ReadonlyArray<readonly [node: number, weight: number]>,
  elements: number, length: number, coefficient: number, sign: number,
): Float64Array | undefined {
  const values = [...terms.flat(), ...rule.flat()];
  return compute(core => {
    reserveInput(core, values.length).set(values);
    return core.manufactured_level_kernel(terms.length, rule.length, elements, length, coefficient, sign);
  });
}
