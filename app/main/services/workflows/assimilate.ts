/**
 * Correcting a transient heat run with measurements: a stochastic ensemble
 * Kalman filter. The members are run by the solver between measurement times;
 * this part draws their start, updates them and judges the result. Pure.
 */
export interface Reading { time: number; x: number; y: number; z: number; value: number }

/** One reading per line: time,x,y,z,value. */
export function parseReadings(text: string): Reading[] {
  return text.split("\n").map(l => l.trim()).filter(Boolean).map((line, i) => {
    const [time, x, y, z, value] = line.split(",").map(s => Number(s.trim()));
    if (![time, x, y, z, value].every(v => Number.isFinite(v))) throw new Error(`Reading line ${i + 1} must be time,x,y,z,value.`);
    return { time: time!, x: x!, y: y!, z: z!, value: value! };
  });
}

/** Measurement times in order, each with the readings taken then. */
export function windows(readings: readonly Reading[], start: number): { time: number; readings: Reading[] }[] {
  if (!readings.length || readings.length > 200) throw new Error("Give 1 to 200 readings.");
  if (readings.some(r => !(r.time > start))) throw new Error(`Every reading must be later than the start time ${start}.`);
  const times = [...new Set(readings.map(r => r.time))].sort((a, b) => a - b);
  if (times.length > 20) throw new Error("Use at most 20 measurement times.");
  return times.map(time => ({ time, readings: readings.filter(r => r.time === time) }));
}

/** A repeatable random number source, normal with mean 0 and deviation 1. */
export function normals(seed: number): () => number {
  let state = seed >>> 0 || 1;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(uniform() || 1e-12)) * Math.cos(2 * Math.PI * uniform());
}

/** Starting fields: the guess plus a smooth random offset of the given size, so that neighbouring nodes err together. */
export function startingMembers(coords: ArrayLike<number>, members: number, guess: number, spread: number, random: () => number): number[][] {
  const nodes = coords.length / 3;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < coords.length; i++) { low[i % 3] = Math.min(low[i % 3]!, coords[i]!); high[i % 3] = Math.max(high[i % 3]!, coords[i]!); }
  const span = low.map((l, i) => high[i]! - l);
  const longest = Math.max(...span) || 1;
  // Waves along the directions the body really extends in.
  const axes = [0, 1, 2].filter(a => span[a]! > 0.2 * longest);
  return Array.from({ length: members }, () => {
    const level = random(), waves = axes.map(a => [a, random(), random()] as const);
    const norm = Math.sqrt(1 + waves.length * (1 / 4 + 1 / 16));
    return Array.from({ length: nodes }, (_, n) => {
      let offset = level;
      for (const [a, first, second] of waves) {
        const s = (coords[3 * n + a]! - low[a]!) / span[a]!;
        offset += first * Math.cos(Math.PI * s) / 2 + second * Math.cos(2 * Math.PI * s) / 4;
      }
      return guess + spread * offset / norm;
    });
  });
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length, m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    [m[c], m[p]] = [m[p]!, m[c]!];
    for (let r = c + 1; r < n; r++) { const f = m[r]![c]! / m[c]![c]!; for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (m[r]![n]! - x.slice(r + 1).reduce((s, v, k) => s + v * m[r]![r + 1 + k]!, 0)) / m[r]![r]!;
  return x;
}

export const mean = (members: readonly (readonly number[])[]): number[] => members[0]!.map((_, n) => members.reduce((s, m) => s + m[n]!, 0) / members.length);
export const spreadOf = (members: readonly (readonly number[])[]): number[] => { const m = mean(members); return m.map((v, n) => Math.sqrt(members.reduce((s, x) => s + (x[n]! - v) ** 2, 0) / (members.length - 1))); };

/**
 * Moves every member towards the readings. `predicted[i][j]` is member i at
 * sensor j; `noise` is the standard deviation of a reading, and is required to
 * be positive so that the small system is always solvable.
 */
export function update(members: readonly number[][], predicted: readonly number[][], observed: readonly number[], noise: number, random: () => number): number[][] {
  if (!(noise > 0)) throw new Error("Give the measurement noise as a positive number.");
  const count = members.length, state = mean(members), seen = mean(predicted);
  const y = predicted.map(p => p.map((v, j) => v - seen[j]!));
  const covariance = observed.map((_, j) => observed.map((_, k) => y.reduce((s, row) => s + row[j]! * row[k]!, 0) / (count - 1) + (j === k ? noise * noise : 0)));
  return members.map((member, i) => {
    const weights = solve(covariance, observed.map((v, j) => v + noise * random() - predicted[i]![j]!));
    // Each member's share of the correction, as a mix of the members' own deviations.
    const mix = y.map(row => row.reduce((s, v, j) => s + v * weights[j]!, 0) / (count - 1));
    return member.map((v, n) => v + members.reduce((s, other, k) => s + (other[n]! - state[n]!) * mix[k]!, 0));
  });
}

/** Every measurement time needed a push the same way, beyond the noise: the model, not the start, is likely wrong. */
export function biasNote(innovations: readonly number[], noise: number): string {
  const later = innovations.slice(1);
  if (later.length < 3 || !later.every(v => Math.abs(v) > 2 * noise && Math.sign(v) === Math.sign(later[0]!))) return "";
  return `After the first correction, the readings were still ${later[0]! > 0 ? "above" : "below"} the model at every measurement time. The model itself is probably biased (a load, material or boundary condition), and correcting the field hides that without fixing it.`;
}
