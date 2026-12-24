/**
 * Where to measure: the few nodes that say most about a field, from runs that
 * already exist. Pure.
 *
 * Greedy, one sensor at a time: take the allowed node whose values across the
 * runs are still worst described, then remove from every node what that sensor
 * explains. The answer covers only the conditions in those runs.
 */
export interface Sensor { index: number; remaining: number }

/** `values[run][node]`. The remaining error is the largest unexplained node norm, relative to the largest at the start. */
export function placeSensors(values: readonly ArrayLike<number>[], count: number, allowed: (node: number) => boolean = () => true): Sensor[] {
  const runs = values.length;
  if (runs < 2) throw new Error("At least two runs are needed.");
  const nodes = values[0]!.length;
  if (!nodes || values.some(v => v.length !== nodes)) throw new Error("The runs do not hold the same nodes.");
  if (!Number.isInteger(count) || count < 1 || count > runs) throw new Error(`Ask for 1 to ${runs} sensors: ${runs} runs cannot tell more apart.`);
  const rows = Float64Array.from({ length: nodes * runs }, (_, i) => Number(values[i % runs]![Math.floor(i / runs)]));
  if (rows.some(v => !Number.isFinite(v))) throw new Error("The field holds non-finite values.");
  const norm = (node: number) => Math.hypot(...rows.subarray(node * runs, (node + 1) * runs));
  let scale = 0;
  for (let n = 0; n < nodes; n++) scale = Math.max(scale, norm(n));
  if (scale === 0) throw new Error("The field is zero in every run.");
  const sensors: Sensor[] = [];
  while (sensors.length < count) {
    let best = -1, bestNorm = scale * 1e-10;
    for (let n = 0; n < nodes; n++) {
      if (!allowed(n)) continue;
      const size = norm(n);
      if (size > bestNorm) { best = n; bestNorm = size; }
    }
    if (best < 0) break; // nothing allowed is left to explain
    const q = Array.from(rows.subarray(best * runs, (best + 1) * runs), v => v / bestNorm);
    let worst = 0;
    for (let n = 0; n < nodes; n++) {
      let dot = 0;
      for (let r = 0; r < runs; r++) dot += rows[n * runs + r]! * q[r]!;
      for (let r = 0; r < runs; r++) rows[n * runs + r]! -= dot * q[r]!;
      worst = Math.max(worst, norm(n));
    }
    sensors.push({ index: best, remaining: worst / scale });
  }
  return sensors;
}
