/**
 * Estimate a whole field from a few readings, as the mix of earlier runs that
 * fits the readings best. Pure. It is an estimate: nothing is solved, and it
 * can only show patterns those runs already had.
 */
export interface Reading { node: number; value: number }

export interface Rebuilt {
  field: Float64Array;
  /** Independent patterns found in the runs. */
  patterns: number;
  /** Largest misfit at the sensors, relative to the largest reading. */
  misfit: number;
  /** Sensors whose reading lies outside what the runs saw there. */
  outside: number[];
}

/**
 * Differences smaller than this, relative to the largest run, are rounding in
 * the result files, not a pattern. Fitting them would amplify sensor errors.
 */
const NOISE = 1e-5;

/** Modified Gram-Schmidt; a column that adds nothing is left out. */
function orthogonalise(columns: readonly Float64Array[]): { q: Float64Array[]; r: number[][]; kept: number[] } {
  const q: Float64Array[] = [], r: number[][] = [], kept: number[] = [];
  const scale = Math.max(...columns.map(c => Math.hypot(...c)), 0);
  columns.forEach((column, index) => {
    const v = Float64Array.from(column);
    const along = q.map(base => {
      let dot = 0;
      for (let i = 0; i < v.length; i++) dot += base[i]! * v[i]!;
      for (let i = 0; i < v.length; i++) v[i]! -= dot * base[i]!;
      return dot;
    });
    const size = Math.hypot(...v);
    if (size <= NOISE * scale) return;
    q.push(v.map(x => x / size));
    r.push([...along, size]);
    kept.push(index);
  });
  return { q, r, kept };
}

export function rebuildField(values: readonly ArrayLike<number>[], readings: readonly Reading[]): Rebuilt {
  if (values.length < 2) throw new Error("At least two runs are needed.");
  const nodes = values[0]!.length;
  if (!nodes || values.some(v => v.length !== nodes)) throw new Error("The runs do not hold the same nodes.");
  const runs = values.map(v => Float64Array.from(v));
  if (runs.some(run => run.some(x => !Number.isFinite(x)))) throw new Error("The field holds non-finite values.");
  if (!readings.length || readings.some(s => !Number.isInteger(s.node) || s.node < 0 || s.node >= nodes || !Number.isFinite(s.value))) throw new Error("Each sensor needs a node of the mesh and a number.");
  if (new Set(readings.map(s => s.node)).size !== readings.length) throw new Error("Each sensor needs its own node.");
  const { kept } = orthogonalise(runs);
  if (!kept.length) throw new Error("The field is zero in every run.");
  if (readings.length < kept.length) throw new Error(`The runs hold ${kept.length} patterns, so at least ${kept.length} sensors are needed.`);
  const patterns = kept.map(i => runs[i]!);
  const atSensors = orthogonalise(patterns.map(p => Float64Array.from(readings, s => p[s.node]!)));
  if (atSensors.kept.length < patterns.length) throw new Error("These sensors cannot tell the patterns of the runs apart. Move one.");
  // Least squares: R a = Qᵀ y, solved from the last pattern back.
  const rhs = atSensors.q.map(base => readings.reduce((sum, s, i) => sum + base[i]! * s.value, 0));
  const weights = new Array<number>(patterns.length).fill(0);
  for (let k = patterns.length - 1; k >= 0; k--) {
    let rest = rhs[k]!;
    for (let j = k + 1; j < patterns.length; j++) rest -= atSensors.r[j]![k]! * weights[j]!;
    weights[k] = rest / atSensors.r[k]![k]!;
  }
  const field = new Float64Array(nodes);
  patterns.forEach((p, k) => { for (let i = 0; i < nodes; i++) field[i]! += weights[k]! * p[i]!; });
  const largest = Math.max(...readings.map(s => Math.abs(s.value)), 1e-300);
  const misfit = Math.max(...readings.map(s => Math.abs(field[s.node]! - s.value))) / largest;
  const outside = readings.filter(s => {
    const seen = runs.map(run => run[s.node]!);
    const lo = Math.min(...seen), hi = Math.max(...seen), slack = 1e-9 * Math.max(Math.abs(lo), Math.abs(hi));
    return s.value < lo - slack || s.value > hi + slack;
  }).map(s => s.node);
  return { field, patterns: patterns.length, misfit, outside };
}
