/** Closed radial profiles shared by the Hub preview and STL writer.
 * Dimensions are in mm by convention. These are geometry examples, not rated parts. */
export const partIds = ["reducer", "pulley", "spline", "bushing"] as const;
export type PartId = typeof partIds[number];
export type Point = [number, number, number];
export type Triangle = [Point, Point, Point];
export const isPart = (id: unknown): id is PartId => partIds.some(key => key === id);

// Radius, height, optional tooth extension. Walk outwards on the bottom,
// up the outside and back down the bore, winding all facets outwards.
const profiles: Record<PartId, [number, number, number?][]> = {
  reducer: [[16, 0], [22, 0], [22, 4], [19, 4], [19, 7], [11, 28], [11, 32], [15, 32], [15, 36], [8, 36], [8, 28], [16, 7]],
  pulley: [[5, 0], [23, 0], [24, 1], [24, 3], [18, 5], [18, 7], [24, 9], [24, 11],
    [18, 13], [18, 15], [24, 17], [24, 19], [23, 20], [19, 20], [17, 16], [10, 16], [10, 22], [5, 22]],
  spline: [[4, 0], [8, 0], [8, 24], [12, 24, 3], [12, 46, 3], [4, 46]],
  bushing: [[9, 0], [14, 0], [15, 1], [15, 21], [22, 21], [22, 26], [21, 27], [10, 27], [9, 26]],
};

export function partGeometry(id: PartId): Triangle[] {
  const count = id === "spline" ? 12 : 16;
  const rings = profiles[id].map(([r, z, tooth = 0]) =>
    Array.from({ length: count * 6 }, (_, i): Point => {
      const a = i * 2 * Math.PI / (count * 6);
      const radius = r + tooth * [0, 0, 0.9, 1, 0.9, 0][i % 6];
      return [radius * Math.cos(a), radius * Math.sin(a), z];
    }));
  const faces: Triangle[] = [];
  rings.forEach((low, k) => {
    const high = rings[(k + 1) % rings.length];
    low.forEach((p, i) => {
      const j = (i + 1) % low.length;
      faces.push([p, low[j], high[j]], [p, high[j], high[i]]);
    });
  });
  return faces;
}

export function normal([a, b, c]: Triangle): Point {
  const [x,y,z] = b.map((v,i) => v - a[i]);
  const [u,v,w] = c.map((q,i) => q - a[i]);
  const cross = [y*w-z*v, z*u-x*w, x*v-y*u];
  const length = Math.hypot(...cross);
  return cross.map(n => n / length) as Point;
}

export function partStl(id: PartId) {
  const xyz = (p: Point) => p.map(n => Number(n.toFixed(7))).join(" ");
  const faces = partGeometry(id).map(f =>
    `facet normal ${xyz(normal(f))}\n  outer loop\n${f.map(p => "    vertex " + xyz(p)).join("\n")}\n  endloop\nendfacet`);
  return [`solid ${id}`, ...faces, `endsolid ${id}`, ""].join("\n");
}
