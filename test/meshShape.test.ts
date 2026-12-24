import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { cornerShape, tetShape } from "../app/main/services/workflows/meshShape";
import { parseMdpaGeometry, runPreflight } from "../app/main/services/workflows/preflight";

/** Unit cubes, six tetrahedra each, wherever `filled` says. */
function cells(nx: number, ny: number, nz: number, filled: (i: number, j: number, k: number) => boolean) {
  const nodes = new Map<number, [number, number, number]>(), tets: number[][] = [], cell: [number, number, number][] = [];
  const id = (i: number, j: number, k: number) => 1 + i + (nx + 1) * (j + (ny + 1) * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!filled(i, j, k)) continue;
    const c = (a: number, b: number, d: number) => { const n = id(i + a, j + b, k + d); nodes.set(n, [i + a, j + b, k + d]); return n; };
    for (const [p, q] of [[c(1, 0, 0), c(1, 1, 0)], [c(1, 1, 0), c(0, 1, 0)], [c(0, 1, 0), c(0, 1, 1)], [c(0, 1, 1), c(0, 0, 1)], [c(0, 0, 1), c(1, 0, 1)], [c(1, 0, 1), c(1, 0, 0)]]) { tets.push([c(0, 0, 0), p!, q!, c(1, 1, 1)]); cell.push([i, j, k]); }
  }
  return { nodes, tets, cell };
}
const box = (nx: number, ny: number, nz: number) => cells(nx, ny, nz, () => true);

describe("tetrahedron shape", () => {
  it("sees a plate one element thick, and not a thicker one", () => {
    const thin = box(4, 4, 1), thick = box(4, 4, 2);
    expect(tetShape(thin.nodes, thin.tets)).toMatchObject({ everyNodeOnSurface: true, insideOut: 0, flat: 0 });
    expect(tetShape(thick.nodes, thick.tets).everyNodeOnSurface).toBe(false);
  });
  it("names the one thin flange of a bracket", () => {
    // A 4×4×4 block with a flange one element thick sticking out of it.
    const { nodes, tets, cell } = cells(10, 4, 4, (i, _j, k) => i < 4 || k === 0);
    const list = (name: string, ids: number[]) => [`Begin SubModelPart ${name}`, "Begin SubModelPartElements", ...ids.map(String), "End SubModelPartElements", "End SubModelPart"];
    const ids = (keep: (c: [number, number, number]) => boolean) => cell.flatMap((c, i) => keep(c) ? [i + 1] : []);
    const mdpaText = ["Begin Nodes", ...[...nodes].map(([n, p]) => `${n} ${p.join(" ")}`), "End Nodes", "Begin Elements SmallDisplacementElement3D4N", ...tets.map((t, i) => `${i + 1} 0 ${t.join(" ")}`), "End Elements", ...list("Block", ids(c => c[0] < 4)), ...list("Flange", ids(c => c[0] >= 4))].join("\n");
    const found = runPreflight({ caseSettings: { problemtypeId: "structural" }, mdpaText }).findings.filter(f => f.check === "mesh-shape");
    expect(found).toEqual([expect.objectContaining({ message: expect.stringContaining('mostly in "Flange"') })]);
  });
  it("counts inside-out and flat elements", () => {
    const nodes = new Map<number, [number, number, number]>([[1, [0, 0, 0]], [2, [1, 0, 0]], [3, [0, 1, 0]], [4, [0, 0, 1]], [5, [1, 1, 0.001]]]);
    expect(tetShape(nodes, [[1, 3, 2, 4], [1, 2, 3, 5]])).toMatchObject({ insideOut: 1, flat: 1 });
  });
  it("raises no alarm on any published tutorial mesh", () => {
    const root = path.join(__dirname, "../doc/public/examples/tutorials");
    const meshes = fs.readdirSync(root).map(d => path.join(root, d, "mesh.mdpa")).filter(f => fs.existsSync(f));
    expect(meshes.length).toBeGreaterThan(10);
    for (const file of meshes) {
      const mesh = parseMdpaGeometry(fs.readFileSync(file, "utf8"));
      const shape = tetShape(mesh.nodes, mesh.elements.filter(e => e.tet).map(e => e.nodes));
      expect({ file, ...shape }).toMatchObject({ insideOut: 0, flat: 0, everyNodeOnSurface: false });
      // The CoSimulation slab really is one element deep.
      if (!file.includes("cosim")) expect({ file, thin: shape.thinShare }).toMatchObject({ thin: 0 });
    }
  });
  it("reports them before a structural solve only", () => {
    const { nodes, tets } = box(4, 4, 1);
    const mdpaText = ["Begin Nodes", ...[...nodes].map(([n, p]) => `${n} ${p.join(" ")}`), "End Nodes", "Begin Elements SmallDisplacementElement3D4N", ...tets.map((t, i) => `${i + 1} 0 ${t.join(" ")}`), "End Elements"].join("\n");
    const of = (problemtypeId: string) => runPreflight({ caseSettings: { problemtypeId }, mdpaText }).findings.filter(f => f.check === "mesh-shape");
    expect(of("structural")).toEqual([expect.objectContaining({ severity: "advisory", message: expect.stringContaining("one element thick") })]);
    expect(of("fluid")).toEqual([]);
  });
});

describe("hexahedron and shell corner quality", () => {
  type P = [number, number, number];
  const cube: P[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
  const map = (points: P[]) => new Map(points.map((p, i) => [i + 1, p]));
  const hex = [[1, 2, 3, 4, 5, 6, 7, 8]];

  it("passes a cube and flags a collapsed or folded corner", () => {
    expect(cornerShape(map(cube), hex, "hex")).toEqual({ total: 1, folded: 0, skewed: 0 });
    const squashed = cube.map((p, i) => i === 6 ? [0.4, 0.4, 0.2] as P : p);
    expect(cornerShape(map(squashed), hex, "hex").skewed + cornerShape(map(squashed), hex, "hex").folded).toBe(1);
    const inverted = cube.map((p, i) => i === 6 ? [-0.5, -0.5, -0.5] as P : p);
    expect(cornerShape(map(inverted), hex, "hex").folded).toBe(1);
  });

  it("flags a sliver triangle and a concave quadrilateral, and passes good ones", () => {
    const points: P[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0.5, 0.01, 0], [0.9, 0.9, 0], [0.2, 0.2, 0]];
    const nodes = map(points);
    expect(cornerShape(nodes, [[1, 2, 3, 4], [1, 2, 3]], "face")).toEqual({ total: 2, folded: 0, skewed: 0 });
    expect(cornerShape(nodes, [[1, 2, 5]], "face")).toEqual({ total: 1, folded: 0, skewed: 1 });
    // The third corner is pushed inside, so it turns the other way.
    expect(cornerShape(nodes, [[1, 2, 7, 4]], "face").folded).toBe(1);
  });

  it("names a distorted shell element in the pre-solve check", () => {
    const mdpa = ["Begin Nodes", "1 0 0 0", "2 1 0 0", "3 1 1 0", "4 0 1 0", "5 0.5 0.01 0", "End Nodes",
      "Begin Elements ShellThinElementCorotational3D3N", "1 1 1 2 3", "2 1 1 2 5", "End Elements"].join("\n");
    const report = runPreflight({ caseSettings: { problemtypeId: "structural", assignments: [], materials: [], values: {} }, mdpaText: mdpa });
    expect(report.checked).toContain("mesh-shape");
    expect(report.findings.map(f => f.message).join(" ")).toContain("1 of 2 shell or 2D elements are badly skewed");
  });
});

describe("self weight on a face", () => {
  it("is flagged, and on the solid it is not", () => {
    const mdpa = ["Begin Nodes", "1 0 0 0", "2 1 0 0", "3 0 1 0", "4 0 0 1", "End Nodes", "Begin Elements SmallDisplacementElement3D4N", "1 1 1 2 3 4", "End Elements",
      "Begin SubModelPart Solid", "Begin SubModelPartNodes", "1 2 3 4", "End SubModelPartNodes", "Begin SubModelPartElements", "1", "End SubModelPartElements", "End SubModelPart",
      "Begin SubModelPart Face", "Begin SubModelPartNodes", "1 2 3", "End SubModelPartNodes", "End SubModelPart"].join("\n");
    const messages = (smpPath: string) => runPreflight({ caseSettings: { problemtypeId: "structural", materials: [], values: {}, assignments: [{ conditionId: "selfWeight", smpPath, values: { modulus: 9.81 } }] }, mdpaText: mdpa }).findings.map(f => f.message).join(" ");
    expect(messages("Face")).toContain("most of it is missing");
    expect(messages("Solid")).not.toContain("Self weight");
  });
});
