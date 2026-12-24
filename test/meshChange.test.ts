import { describe, expect, it } from "vitest";
import { meshChange, type MeshLevel } from "../app/main/services/workflows/meshChange";
import type { Quantity } from "../app/main/services/workflows/contracts";

const quantity = (value: number | null): Quantity => ({ field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "global", time: 0, reduction: "max", unit: "m", value, runId: "r", source: { kind: "project", path: "r.vtk", revision: "v" } });
// f = 1 + h² with h = elements^(-1/3): second order, converging to 1.
const level = (elements: number, value: number | null = 1 + elements ** (-2 / 3)): MeshLevel => ({ runId: `r${elements}`, meshRevision: `m${elements}`, elements, quantities: [quantity(value)] });

describe("change between meshes", () => {
  it("reports the change and, with three meshes, where the value is heading", () => {
    const out = meshChange([level(8000), level(1000), level(64000)], 3);
    if (out.status !== "compared") throw new Error(out.reason);
    expect(out.rows[0]!.levels.map(l => l.elements)).toEqual([1000, 8000, 64000]);
    expect(out.rows[0]!.changePercent).toBeLessThan(0);
    expect(out.rows[0]!.extrapolated).toBeCloseTo(1, 6);
  });
  it("leaves out what was not saved, and says why it cannot compare", () => {
    expect(meshChange([level(1000), level(1000)], 3)).toMatchObject({ status: "could-not-check", reason: expect.stringContaining("different mesh") });
    expect(meshChange([level(1000), level(8000, null)], 3)).toMatchObject({ status: "could-not-check", reason: expect.stringContaining("no quantity in common") });
  });
});
