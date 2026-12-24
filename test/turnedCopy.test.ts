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

describe("supports held in one direction", () => {
  const settings = (constrained: boolean[]) => ({ problemtypeId: "structural", assignments: [{ conditionId: "displacement", smpPath: "S", values: { value: [0, 0, 0], constrained } }] });
  const held = (s: unknown) => (s as { assignments: Array<{ values: { constrained: boolean[] } }> }).assignments[0]!.values.constrained;
  it("turns with the model and stays put when mirrored", () => {
    expect(held(turnSettings(settings([true, false, false])).settings)).toEqual([false, true, false]);
    expect(held(turnSettings(settings([true, false, false]), "mirror").settings)).toEqual([true, false, false]);
  });
});

describe("mirrored mesh", () => {
  const mdpa = ["Begin Nodes", "1 0 0 0", "2 1 0 0", "3 0 1 0", "4 0 0 1", "End Nodes",
    "Begin Elements SmallDisplacementElement3D4N", "1 1 1 2 3 4", "End Elements",
    "Begin Conditions SurfaceCondition3D3N", "1 1 1 3 2", "End Conditions"].join("\n");
  const parse = (text: string) => {
    const lines = text.split("\n"), nodes = new Map(lines.slice(1, 5).map(l => { const [id, ...p] = l.split(" ").map(Number); return [id!, p]; }));
    const at = (n: string) => nodes.get(Number(n))!;
    return { tet: lines[7]!.split(" ").slice(2).map(at), face: lines[10]!.split(" ").slice(2).map(at) };
  };
  const minus = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!);
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);
  const volume = ([a, b, c, d]: number[][]) => dot(cross(minus(b!, a!), minus(c!, a!)), minus(d!, a!)) / 6;
  const outward = ({ tet, face }: ReturnType<typeof parse>) => dot(cross(minus(face[1]!, face[0]!), minus(face[2]!, face[0]!)), minus(face[0]!, tet.find(p => !face.some(q => q.join() === p.join()))!));
  it("keeps the volume positive and the face pointing outward", () => {
    const before = parse(mdpa), after = parse(turnMdpa(mdpa, "mirror"));
    expect(volume(after.tet)).toBeCloseTo(volume(before.tet));
    expect(volume(after.tet)).toBeGreaterThan(0);
    expect(Math.sign(outward(after))).toBe(Math.sign(outward(before)));
    expect(turnMdpa(turnMdpa(mdpa, "mirror"), "mirror")).toContain("1 1 1 2 3 4");
  });
  it("refuses an element whose order it does not know", () => {
    expect(() => turnMdpa(mdpa.replace("3D4N", "3D10N"), "mirror")).toThrow(/not supported/);
  });
});

describe("mirrored results", () => {
  const q = (field: string, component: string, reduction: string, value: number) => ({ field, kind: "Nodal", component, region: "R", time: 1, reduction, unit: "m", value }) as never;
  it("flips x, keeps y, and flips the other components of a moment", () => {
    const report = compareTurned(
      [q("DISPLACEMENT", "x", "max", 2), q("DISPLACEMENT", "y", "max", 3), q("REACTION_MOMENT", "y", "max", 5)],
      [q("DISPLACEMENT", "x", "min", -2), q("DISPLACEMENT", "y", "max", 3), q("REACTION_MOMENT", "y", "min", -5)], 1e-3, "mirror");
    expect(report.status).toBe("consistent");
  });
});
