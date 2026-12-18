import { describe, expect, it } from "vitest";
import {
  assessDimensionalAudit,
  convertDimension,
  dimensionalAuditTool,
  type DimensionalInput,
} from "../app/main/services/workflows/dimensionalAudit";

describe("unit conversion and dimensional audit", () => {
  it("converts known units to SI and rejects unknown or incompatible units", () => {
    expect(convertDimension(1, "length", "mm")).toMatchObject({ factor: 0.001, siValue: 0.001 });
    expect(convertDimension(1, "density", "g/cm^3")).toMatchObject({ factor: 1000, siValue: 1000 });
    expect(convertDimension(1, "stress", "GPa")).toMatchObject({ factor: 1e9, siValue: 1e9 });
    expect(() => convertDimension(1, "length", "m^2")).toThrow(/not a length unit/);
    expect(() => convertDimension(1, "length", "banana")).toThrow(/Unknown unit/);
  });

  it("reconciles equivalent metre-newton-second and millimetre-newton-second beam cases including density", () => {
    const common = (kind: "m" | "mm"): DimensionalInput[] => kind === "m" ? [
      { path: "geometry.length", dimension: "length", value: 1, unit: "m" },
      { path: "mesh.extent", dimension: "length", value: 1, unit: "m" },
      { path: "material.density", dimension: "density", value: 7850, unit: "kg/m^3" },
      { path: "material.E", dimension: "stress", value: 210e9, unit: "Pa" },
      { path: "time.duration", dimension: "time", value: 1, unit: "s" },
      { path: "gravity", dimension: "acceleration", value: 9.80665, unit: "m/s^2" },
      { path: "boundary.force", dimension: "force", value: 1000, unit: "N" },
    ] : [
      { path: "geometry.length", dimension: "length", value: 1000, unit: "mm" },
      { path: "mesh.extent", dimension: "length", value: 1000, unit: "mm" },
      { path: "material.density", dimension: "density", value: 7.85e-9, unit: "tonne/mm^3" },
      { path: "material.E", dimension: "stress", value: 210000, unit: "MPa" },
      { path: "time.duration", dimension: "time", value: 1, unit: "s" },
      { path: "gravity", dimension: "acceleration", value: 9806.65, unit: "mm/s^2" },
      { path: "boundary.force", dimension: "force", value: 1000, unit: "N" },
    ];
    const check = { name: "mesh matches geometry", leftPath: "geometry.length", rightPath: "mesh.extent", expectedRatio: 1, tolerance: 1e-9 };
    const metric = assessDimensionalAudit({ system: "m-N-s", inputs: common("m"), scaleChecks: [check] });
    const milli = assessDimensionalAudit({ system: "mm-N-s", inputs: common("mm"), scaleChecks: [check] });
    expect(metric.reviewRequired).toBe(false);
    expect(milli.reviewRequired).toBe(false);
    expect(metric.inputs.every(input => input.status === "consistent")).toBe(true);
    expect(milli.inputs.every(input => input.status === "consistent")).toBe(true);
    expect(metric.declaredUnits).toMatchObject({
      length: "m", time: "s", mass: "kg", force: "N", stress: "Pa", density: "kg/m^3", acceleration: "m/s^2",
    });
    expect(milli.declaredUnits).toMatchObject({
      length: "mm", time: "s", mass: "tonne", force: "N", stress: "MPa (N/mm^2)", density: "tonne/mm^3", acceleration: "mm/s^2",
    });
    expect(metric.scaleChecks[0]).toMatchObject({ ok: true, ratio: 1 });
    expect(milli.scaleChecks[0]).toMatchObject({ ok: true, ratio: 1 });
    for (const input of metric.inputs) {
      const other = milli.inputs.find(row => row.path === input.path)!;
      expect(other.siValue).toBeCloseTo(input.siValue, 9);
      expect(other.siUnit).toBe(input.siUnit);
    }
    const density = milli.inputs.find(input => input.path === "material.density")!;
    expect(density).toMatchObject({ convertedValue: 7.85e-9, convertedUnit: "tonne/mm^3", siValue: 7850, conversionFactor: 1 });
    const stress = metric.inputs.find(input => input.path === "material.E")!;
    expect(stress.siValue).toBeCloseTo(210e9, 3);
  });

  it("previews explicit conversions, flags untagged inputs and rejects 1000x length-scale errors", () => {
    const converted = assessDimensionalAudit({
      system: "m-N-s",
      inputs: [
        { path: "material.E", dimension: "stress", value: 210, unit: "GPa" },
        { path: "geometry.length", dimension: "length", value: 1, unit: "m" },
        { path: "mesh.extent", dimension: "length", value: 1000, unit: "m" },
      ],
      scaleChecks: [{ name: "geometry vs mesh", leftPath: "geometry.length", rightPath: "mesh.extent", tolerance: 1e-6 }],
    });
    expect(converted.inputs[0]).toMatchObject({
      status: "converted", expectedUnit: "Pa", conversionFactor: 1e9, convertedValue: 210e9, siValue: 210e9,
    });
    expect(converted.findings.join(" ")).toMatch(/Converted "material\.E"/);
    expect(converted.scaleChecks[0]).toMatchObject({ ok: false, ratio: 0.001, expectedRatio: 1 });
    expect(converted.scaleChecks[0].reason).toMatch(/mismatch factor 1000/);
    expect(converted.findings.join(" ")).toMatch(/1000x millimetre\/metre/);
    expect(converted.reviewRequired).toBe(true);

    const untagged = assessDimensionalAudit({
      system: "mm-N-s",
      inputs: [{ path: "geometry.length", dimension: "length", value: 1 }],
    });
    expect(untagged.inputs[0]).toMatchObject({ status: "untagged", inputUnit: null, expectedUnit: "mm", convertedValue: 1, siValue: 0.001 });
    expect(untagged.reviewRequired).toBe(true);
    expect(untagged.findings.join(" ")).toMatch(/Untagged input "geometry\.length"/);
  });

  it("validates paths and exposes the tool", async () => {
    expect(() => assessDimensionalAudit({ system: "m-N-s", inputs: [{ path: "a", dimension: "length", value: 1, unit: "m" }, { path: "a", dimension: "time", value: 1, unit: "s" }] })).toThrow(/Duplicate/);
    expect(() => assessDimensionalAudit({ system: "m-N-s", inputs: [{ path: "a", dimension: "length", value: 1, unit: "s" }] })).toThrow(/not a length unit/);
    expect(() => assessDimensionalAudit({ system: "m-N-s", inputs: [{ path: "a", dimension: "length", value: 1, unit: "m" }], scaleChecks: [{ name: "bad", leftPath: "a", rightPath: "missing" }] })).toThrow(/unknown input path/);
    const zero = assessDimensionalAudit({ system: "m-N-s", inputs: [{ path: "left", dimension: "length", value: 1, unit: "m" }, { path: "zero", dimension: "length", value: 0, unit: "m" }], scaleChecks: [{ name: "zero", leftPath: "left", rightPath: "zero" }] });
    expect(zero.scaleChecks[0]).toMatchObject({ ok: false, ratio: null, reason: expect.stringMatching(/zero/) });
    const tool = dimensionalAuditTool();
    expect(tool.name).toBe("app__run_dimensional_audit");
    const result = await tool.invoke({ system: "mm-N-s", inputs: [{ path: "length", dimension: "length", value: 1000, unit: "mm" }] }) as { inputs: { convertedValue: number }[] };
    expect(result.inputs[0].convertedValue).toBe(1000);
  });
});
