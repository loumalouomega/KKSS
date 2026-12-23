import { describe, expect, it } from "vitest";
import { convertUnit, unitsOfDimension, unitDimension } from "../app/shared/units";
import { unitConversionTool } from "../app/main/services/workflows/unitConversion";
import { formatResult } from "../app/renderer/home/unitPanel";

describe("unit converter", () => {
  it("converts the worked examples", () => {
    expect(convertUnit(1, "MPa", "N/mm²").result).toBeCloseTo(1, 12);
    expect(convertUnit(1, "MPa", "Pa").result).toBe(1e6);
    expect(formatResult(convertUnit(1, "MPa", "psi").result)).toBe("145.0377377");
    expect(convertUnit(7.85, "g/cm³", "kg/m^3").result).toBeCloseTo(7850, 9);
  });
  it("refuses different kinds and unknown units", () => {
    expect(() => convertUnit(1, "MPa", "m")).toThrow(/different kinds/);
    expect(() => convertUnit(1, "furlong", "m")).toThrow(/Unknown unit/);
    expect(() => convertUnit(NaN, "m", "mm")).toThrow(/finite/);
  });
  it("keeps temperature readings and differences apart", () => {
    expect(convertUnit(20, "°C", "K", "reading").result).toBeCloseTo(293.15, 10);
    expect(convertUnit(20, "degC", "K", "difference").result).toBe(20);
    expect(convertUnit(212, "°F", "°C", "reading").result).toBeCloseTo(100, 10);
    expect(() => convertUnit(20, "degC", "K")).toThrow(/reading or a difference/);
  });
  it("lists only units of one kind", () => {
    for (const unit of unitsOfDimension("pressure")) expect(unitDimension(unit)).toBe("pressure");
  });
  it("answers the assistant tool", async () => {
    await expect(unitConversionTool().invoke({ value: 1, from: "GPa", to: "MPa" })).resolves.toMatchObject({ result: 1000, dimension: "pressure" });
    await expect(unitConversionTool().invoke({ value: 1, from: "degC", to: "K", temperatureKind: "x" })).rejects.toThrow(/reading or difference/);
  });
});
