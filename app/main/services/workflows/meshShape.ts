/**
 * Shape checks on linear tetrahedra, before a solve: inside-out or very flat
 * elements, and a solid that is only one element thick.
 */
type Point = [number, number, number];

/** Below this, an element is so flat that it spoils the solution near it (1 for a regular tetrahedron). */
const FLAT = 0.05;

export interface TetShape { total: number; insideOut: number; flat: number; everyNodeOnSurface: boolean }

export function tetShape(nodes: ReadonlyMap<number, Point>, tets: readonly (readonly number[])[]): TetShape {
  const faces = new Map<string, number[] | null>();
  const used = new Set<number>();
  let insideOut = 0, flat = 0, total = 0;
  for (const tet of tets) {
    const p = tet.map(n => nodes.get(n));
    if (p.length !== 4 || p.some(v => !v)) continue;
    total++;
    const [a, b, c, d] = p as Point[];
    const u = [0, 1, 2].map(i => b![i]! - a![i]!), v = [0, 1, 2].map(i => c![i]! - a![i]!), w = [0, 1, 2].map(i => d![i]! - a![i]!);
    const volume = (u[0]! * (v[1]! * w[2]! - v[2]! * w[1]!) - u[1]! * (v[0]! * w[2]! - v[2]! * w[0]!) + u[2]! * (v[0]! * w[1]! - v[1]! * w[0]!)) / 6;
    let squares = 0;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) squares += (p[i]![0] - p[j]![0]) ** 2 + (p[i]![1] - p[j]![1]) ** 2 + (p[i]![2] - p[j]![2]) ** 2;
    const rms = Math.sqrt(squares / 6);
    if (volume < 0) insideOut++;
    if (6 * Math.SQRT2 * Math.abs(volume) < FLAT * rms ** 3) flat++;
    for (const n of tet) used.add(n);
    for (const face of [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]) {
      const ids = face.map(i => tet[i]!);
      const key = [...ids].sort((x, y) => x - y).join(" ");
      faces.set(key, faces.has(key) ? null : ids);
    }
  }
  const surface = new Set([...faces.values()].flatMap(ids => ids ?? []));
  return { total, insideOut, flat, everyNodeOnSurface: total > 0 && [...used].every(n => surface.has(n)) };
}
