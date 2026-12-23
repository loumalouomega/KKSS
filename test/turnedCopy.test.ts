import { describe, expect, it } from "vitest";
import { compareTurned, turnMdpa, turnSettings } from "../app/main/services/workflows/turnedCopy";
import type { Quantity } from "../app/main/services/workflows/contracts";

const q = (component: string, reduction: string, value: number | null, field = "DISPLACEMENT"): Quantity => ({ field, kind: "Nodal", component, region: "global", time: 0, reduction, unit: "m", value, runId: "r", source: { kind: "project", path: "a", revision: "b" } });

describe("turned copy", () => {
  it("turns nodes a quarter turn about Z keeping their digits, four times being the original", () => {
    const mesh = "Begin Nodes\n1 9e-3 -2e-3 2.5e-3\n2 0 0 1\nEnd Nodes\n";
    expect(turnMdpa(mesh)).toBe("Begin Nodes\n1 2e-3 9e-3 2.5e-3\n2 0 0 1\nEnd Nodes\n");
    expect(turnMdpa(turnMdpa(turnMdpa(turnMdpa(mesh))))).toBe(mesh);
    expect(() => turnMdpa("Begin NodalData DISPLACEMENT\nEnd NodalData\n")).toThrow(/NodalData/);
  });
  it("turns directions and supports, and refuses what it does not know", () => {
    const { settings } = turnSettings({ problemtypeId: "structural", materials: [], assignments: [
      { conditionId: "displacement", smpPath: "A", values: { value: [0, null, 1] } },
      { conditionId: "surfacePressure", smpPath: "B", values: { value: 1 } },
    ] });
    expect((settings as any).assignments[0].values.value).toEqual([null, 0, 1]);
    expect(() => turnSettings({ problemtypeId: "structural", assignments: [{ conditionId: "spring", smpPath: "A", values: {} }] })).toThrow(/not known how this turns/);
    expect(() => turnSettings({ problemtypeId: "structural", materials: [{ lawId: "orthotropic" }] })).toThrow(/own directions/);
  });
  it("expects x and y to trade places with the extremes swapped, and catches a result that did not turn", () => {
    const original = [q("magnitude", "max", 3), q("x", "max", 2), q("y", "max", 1)];
    const turned = [q("magnitude", "max", 3), q("y", "max", 2), q("x", "min", -1)];
    expect(compareTurned(original, turned).status).toBe("consistent");
    const stuck = [q("magnitude", "max", 3), q("x", "max", 2), q("y", "max", 1), q("x", "min", 0)];
    expect(compareTurned(original, stuck).status).toBe("inconsistent");
    expect(compareTurned([q("x", "max", 1, "CAUCHY_STRESS")], []).status).toBe("not-assessed");
  });
});
