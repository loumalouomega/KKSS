/**
 * Shape checks on linear tetrahedra, before a solve: inside-out or very flat
 * elements, and a solid that is only one element thick.
 */
type Point = [number, number, number];

/** Below this, an element is so flat that it spoils the solution near it (1 for a regular tetrahedron). */
const FLAT = 0.05;

export interface TetShape {
  total: number; insideOut: number; flat: number; everyNodeOnSurface: boolean;
  /** Share of the surface area where one element spans the whole thickness. */
  thinShare: number;
  /** Indices into `tets` of the elements there. */
  thin: number[];
}

export function tetShape(nodes: ReadonlyMap<number, Point>, tets: readonly (readonly number[])[]): TetShape {
  const faces = new Map<string, { ids: number[]; tet: number; opposite: number } | null>();
  const used = new Set<number>();
  let insideOut = 0, flat = 0, total = 0;
  for (const [index, tet] of tets.entries()) {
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
      faces.set(key, faces.has(key) ? null : { ids, tet: index, opposite: tet[6 - face[0]! - face[1]! - face[2]!]! });
    }
  }
  const outer = [...faces.values()].flatMap(face => face ?? []);
  const surface = new Set(outer.flatMap(face => face.ids));
  return { total, insideOut, flat, everyNodeOnSurface: total > 0 && [...used].every(n => surface.has(n)), ...thinWalls(nodes, outer) };
}

/**
 * A surface face is thin when the node across its element lies on a surface
 * that faces the other way: one element spans the whole thickness there.
 */
function thinWalls(nodes: ReadonlyMap<number, Point>, outer: readonly { ids: number[]; tet: number; opposite: number }[]): { thinShare: number; thin: number[] } {
  const normals = new Map<number, number[][]>();
  const faces = outer.map(face => {
    const [a, b, c] = face.ids.map(n => nodes.get(n)!) as [Point, Point, Point];
    const u = [0, 1, 2].map(i => b[i]! - a[i]!), v = [0, 1, 2].map(i => c[i]! - a[i]!), inward = [0, 1, 2].map(i => nodes.get(face.opposite)![i]! - a[i]!);
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(...cross) || 1;
    const side = cross[0]! * inward[0]! + cross[1]! * inward[1]! + cross[2]! * inward[2]! > 0 ? -1 : 1;
    const normal = cross.map(x => side * x / length);
    for (const n of face.ids) { const list = normals.get(n); if (list) list.push(normal); else normals.set(n, [normal]); }
    return { ...face, normal, area: length / 2 };
  });
  let all = 0, thinArea = 0;
  const thin = new Set<number>();
  for (const face of faces) {
    all += face.area;
    if (!normals.get(face.opposite)?.some(n => n[0]! * face.normal[0]! + n[1]! * face.normal[1]! + n[2]! * face.normal[2]! < -0.7)) continue;
    thinArea += face.area;
    thin.add(face.tet);
  }
  return { thinShare: all ? thinArea / all : 0, thin: [...thin] };
}
