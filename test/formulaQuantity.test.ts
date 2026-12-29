import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../app/main/services/workflows/formulaQuantity";
import { parseVtk } from "../mesh-host/src/parser/vtkLegacyParser";

const model = parseVtk(`# vtk DataFile Version 3.0
t
ASCII
DATASET UNSTRUCTURED_GRID
POINTS 2 float
0 0 0
2 0 0
CELLS 1 3
2 0 1
CELL_TYPES 1
3
POINT_DATA 2
SCALARS VON_MISES_STRESS float 1
LOOKUP_TABLE default
50000000 125000000
VECTORS DISPLACEMENT float
0 0 0
0 0 -0.001
`);

describe("formula with units", () => {
  it("gives a safety margin that is smallest where the stress is largest", () => {
    const out = evaluateFormula(model, "yield / von_mises_stress", { VON_MISES_STRESS: "Pa" }, { yield: "250 MPa" });
    expect([out.units, out.unit, out.count]).toEqual(["checked", "1", 2]);
    expect(out.min).toMatchObject({ value: 2, node: 2, position: [2, 0, 0] });
    expect(out.max!.value).toBeCloseTo(5);
  });

  it("converts stated units and names the result's unit", () => {
    const out = evaluateFormula(model, "sqrt(displacement_z^2 + x*x)", { DISPLACEMENT: "mm", x: "m" });
    expect([out.unit, out.max!.value]).toEqual(["m", expect.closeTo(2, 9)]);
    expect(evaluateFormula(model, "von_mises_stress * x", { VON_MISES_STRESS: "Pa", x: "m" }).unit).toBe("kg*s^-2");
  });

  it("refuses incompatible units and missing fields, and says what is unchecked", () => {
    expect(() => evaluateFormula(model, "von_mises_stress + x", { VON_MISES_STRESS: "Pa", x: "m" })).toThrow("cannot add Pa and m");
    expect(() => evaluateFormula(model, "max(von_mises_stress, 1)", { VON_MISES_STRESS: "Pa" })).toThrow("Incompatible");
    expect(() => evaluateFormula(model, "stress_xx * 2")).toThrow(/stress_xx/i);
    expect(() => evaluateFormula(model, "von_mises_stress", { SIGMA: "Pa" })).toThrow('no field "sigma"');
    const out = evaluateFormula(model, "yield / von_mises_stress", {}, { yield: "250 MPa" });
    expect([out.units, out.unit, out.missingUnits]).toEqual(["unchecked", undefined, ["von_mises_stress"]]);
  });
});
