import { describe, expect, it } from "vitest";
import { compareMillimetres, millimetreMdpa, millimetreSettings } from "../app/main/services/workflows/unitCopy";
import type { Quantity } from "../app/main/services/workflows/contracts";

const settings = {
  problemtypeId: "structural", values: { problem: { solverType: "static", displacementAbsTol: 1e-9 } },
  materials: [{ smpPath: "Solid", lawId: "x", values: { YOUNG_MODULUS: 2.1e11, DENSITY: 7850, POISSON_RATIO: 0.3 } }],
  assignments: [
    { conditionId: "parts", smpPath: "Solid", values: {} },
    { conditionId: "displacement", smpPath: "Fix", values: { value: [0, null, 0.001], constrained: true } },
    { conditionId: "surfaceLoad", smpPath: "A", values: { modulus: 2e6 } },
    { conditionId: "surfaceLoad", smpPath: "B", values: { modulus: 500, loadMode: "total" } },
    { conditionId: "surfacePressure", smpPath: "C", values: { value: 1e5 } },
    { conditionId: "selfWeight", smpPath: "Solid", values: {} },
  ],
};

describe("restating a case in millimetres", () => {
  it("converts every value by its unit and leaves total forces in newtons", () => {
    const out = millimetreSettings(settings as never).settings as unknown as typeof settings;
    expect(out.materials[0]!.values).toEqual({ YOUNG_MODULUS: 210000, DENSITY: 7.85e-9, POISSON_RATIO: 0.3 });
    expect(out.assignments.map(a => a.values)).toEqual([{}, { value: [0, null, 1], constrained: true }, { modulus: 2 }, { modulus: 500, loadMode: "total" }, { value: 0.1 }, { modulus: 9810 }]);
    expect(millimetreMdpa("Begin Nodes\n1 0.1 -2e-3 0\nEnd Nodes\n")).toBe("Begin Nodes\n1 100 -2 0\nEnd Nodes\n");
  });
  it("refuses anything whose unit it does not know", () => {
    const with_ = (patch: object) => () => millimetreSettings({ ...settings, ...patch } as never);
    expect(with_({ assignments: [{ conditionId: "spring", smpPath: "A", values: {} }] })).toThrow(/not known how this converts/);
    expect(with_({ materials: [{ smpPath: "A", values: { FRACTURE_ENERGY: 1 } }] })).toThrow(/unit of FRACTURE_ENERGY/);
    expect(with_({ assignments: [{ conditionId: "surfacePressure", smpPath: "A", values: { value: "2*t" } }] })).toThrow(/not a plain number/);
    expect(with_({ values: { problem: { solverType: "dynamic" } } })).toThrow(/dynamic/);
    expect(() => millimetreMdpa("Begin Properties 1\nDENSITY 1\nEnd Properties\n")).toThrow(/property values/);
  });
  it("expects displacements × 1000, stresses ÷ 1e6 and equal reactions", () => {
    const q = (field: string, value: number): Quantity => ({ field, kind: "Nodal", component: "magnitude", region: "global", reduction: "max", unit: "", time: 1, value } as Quantity);
    const original = [q("DISPLACEMENT", 0.002), q("VON_MISES_STRESS", 5e7), q("REACTION", 100)];
    expect(compareMillimetres(original, [q("DISPLACEMENT", 2), q("VON_MISES_STRESS", 50), q("REACTION", 100)]).status).toBe("consistent");
    expect(compareMillimetres(original, [q("DISPLACEMENT", 0.002)]).status).toBe("inconsistent");
  });
});
