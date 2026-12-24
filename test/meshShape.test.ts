import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { tetShape } from "../app/main/services/workflows/meshShape";
import { parseMdpaGeometry, runPreflight } from "../app/main/services/workflows/preflight";

/** A box of unit cubes, six tetrahedra each, all the same way out. */
function box(nx: number, ny: number, nz: number) {
  const nodes = new Map<number, [number, number, number]>(), tets: number[][] = [];
  const id = (i: number, j: number, k: number) => 1 + i + (nx + 1) * (j + (ny + 1) * k);
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.set(id(i, j, k), [i, j, k]);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = (a: number, b: number, d: number) => id(i + a, j + b, k + d);
    for (const [p, q] of [[c(1, 0, 0), c(1, 1, 0)], [c(1, 1, 0), c(0, 1, 0)], [c(0, 1, 0), c(0, 1, 1)], [c(0, 1, 1), c(0, 0, 1)], [c(0, 0, 1), c(1, 0, 1)], [c(1, 0, 1), c(1, 0, 0)]]) tets.push([c(0, 0, 0), p!, q!, c(1, 1, 1)]);
  }
  return { nodes, tets };
}

describe("tetrahedron shape", () => {
  it("sees a plate one element thick, and not a thicker one", () => {
    const thin = box(4, 4, 1), thick = box(4, 4, 2);
    expect(tetShape(thin.nodes, thin.tets)).toMatchObject({ everyNodeOnSurface: true, insideOut: 0, flat: 0 });
    expect(tetShape(thick.nodes, thick.tets).everyNodeOnSurface).toBe(false);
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
