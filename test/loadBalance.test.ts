import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { appliedForce, balance } from "../app/main/services/workflows/loadBalance";
import { parseMdpaGeometry } from "../app/main/services/workflows/preflight";

const dir = path.join(__dirname, "../doc/public/examples/tutorials/structural");
const geometry = parseMdpaGeometry(fs.readFileSync(path.join(dir, "mesh.mdpa"), "utf8"));
const settings = () => JSON.parse(fs.readFileSync(path.join(dir, "mesh.kratoscase.json"), "utf8"));

describe("applied load against reactions", () => {
  it("totals the cantilever's pressure as pressure times face area", () => {
    const { force, sources } = appliedForce(settings(), geometry);
    expect(sources).toEqual(["surfacePressure on Load"]);
    const size = Math.hypot(...force);
    const extent = [0, 1, 2].map(i => { const v = [...geometry.nodes.values()].map(p => p[i]!); return Math.max(...v) - Math.min(...v); }).sort((a, b) => a - b);
    expect(size).toBeGreaterThan(0);
    // The loaded face is one face of the box, so the force is p times one of its face areas.
    const areas = [extent[0]! * extent[1]!, extent[0]! * extent[2]!, extent[1]! * extent[2]!];
    expect(areas.some(a => Math.abs(size - 1e5 * a) < 1e-6 * size)).toBe(true);
  });
  it("sums point loads per node and refuses what it cannot total", () => {
    const small = parseMdpaGeometry("Begin Nodes\n1 0 0 0\n2 1 0 0\nEnd Nodes\nBegin SubModelPart P\nBegin SubModelPartNodes\n1\n2\nEnd SubModelPartNodes\nEnd SubModelPart\n");
    const base = { problemtypeId: "structural", values: { problem: { solverType: "static" } } };
    const point = { conditionId: "pointLoad", smpPath: "P", values: { modulus: 5, direction: [0, 0, -2] } };
    expect(appliedForce({ ...base, assignments: [point] }, small).force).toEqual([0, 0, -10]);
    expect(() => appliedForce({ ...base, assignments: [{ conditionId: "selfWeight", smpPath: "P", values: {} }] }, small)).toThrow(/cannot be worked out/);
    expect(() => appliedForce({ ...base, assignments: [{ ...point, conditionId: "surfaceLoad" }] }, small)).toThrow(/no conditions/);
    // A load entered as a total is the force itself, whatever the area.
    const total = { ...point, conditionId: "surfaceLoad", values: { modulus: 500, direction: [0, 0, -2], loadMode: "total" } };
    expect(appliedForce({ ...base, assignments: [total] }, small).force).toEqual([0, 0, -500]);
    expect(() => appliedForce({ ...base, values: { problem: { solverType: "dynamic" } } }, small)).toThrow(/static/);
  });
  it("judges the balance within one percent", () => {
    expect(balance([0, -100, 0], [0, 100.5, 0]).status).toBe("balanced");
    expect(balance([0, -100, 0], [0, 50, 0])).toMatchObject({ status: "unbalanced", imbalancePercent: 50 });
  });
});
