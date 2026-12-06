import { describe, expect, it } from "vitest";
import { expandSampledSweep, expandSweep, parseSweepMode, parseSweepSampling } from "../app/main/services/workflows/sweepExpansion";

describe("expandSweep", () => {
  it("keeps the one-parameter labels the original sweep used", () => {
    for (const mode of ["grid", "paired"] as const) {
      const { rows, count } = expandSweep([{ name: "values.problem.timeStep", values: [0.05, "fast", true] }], mode);
      expect(count).toBe(3);
      expect(rows.map(r => r.label)).toEqual(["values.problem.timeStep=0.05", "values.problem.timeStep=fast", "values.problem.timeStep=true"]);
    }
  });
  it("expands a grid like nested loops, last parameter fastest", () => {
    const { rows, summary } = expandSweep([{ name: "a", values: [1, 2] }, { name: "b", values: ["x", "y", "z"] }], "grid");
    expect(summary).toBe("grid 2 × 3 = 6 rows");
    expect(rows.map(r => r.label)).toEqual(["a=1, b=x", "a=1, b=y", "a=1, b=z", "a=2, b=x", "a=2, b=y", "a=2, b=z"]);
    expect(rows[4].assignment).toEqual({ a: 2, b: "y" });
  });
  it("pairs equal-length lists and names the lengths when they differ", () => {
    expect(expandSweep([{ name: "a", values: [1, 2] }, { name: "b", values: [10, 20] }], "paired").rows.map(r => r.label)).toEqual(["a=1, b=10", "a=2, b=20"]);
    expect(() => expandSweep([{ name: "a", values: [1, 2] }, { name: "b", values: [10] }], "paired")).toThrow(/equal length \(a: 2, b: 1\)/);
  });
  it("refuses an oversized grid with its arithmetic, before building anything", () => {
    const big = (name: string, n: number) => ({ name, values: Array.from({ length: n }, (_, i) => i) });
    expect(() => expandSweep([big("a", 5), big("b", 5), big("c", 3)], "grid")).toThrow(/5 × 5 × 3 = 75 rows; the cap is 50/);
    expect(() => expandSweep([big("a", 51)], "grid")).toThrow(/cap is 50/);
    expect(expandSweep([big("a", 10), big("b", 5)], "grid").count).toBe(50);
  });
  it("validates parameters", () => {
    expect(() => expandSweep([], "grid")).toThrow();
    expect(() => expandSweep(Array.from({ length: 5 }, (_, i) => ({ name: `p${i}`, values: [1] })), "grid")).toThrow(/1–4/);
    expect(() => expandSweep([{ name: "a", values: [1] }, { name: "a", values: [2] }], "grid")).toThrow(/twice/);
    expect(() => expandSweep([{ name: "a", values: [1, 1] }], "grid")).toThrow(/repeated/);
    expect(() => expandSweep([{ name: "a", values: [] }], "grid")).toThrow(/at least one/);
  });
  it("parses the mode", () => {
    expect(parseSweepMode(undefined)).toBe("grid");
    expect(parseSweepMode("paired")).toBe("paired");
    expect(() => parseSweepMode("cartesian")).toThrow();
  });
});

describe("expandSampledSweep", () => {
  it("generates deterministic Latin Hypercube samples with one point per stratum", () => {
    const params = [{ name: "a", min: 0, max: 10 }, { name: "b", min: -5, max: 5 }];
    const first = expandSampledSweep(params, "latinHypercube", 10, 42);
    const second = expandSampledSweep(params, "latinHypercube", 10, 42);
    const otherSeed = expandSampledSweep(params, "latinHypercube", 10, 43);
    expect(first).toEqual(second);
    expect(first.rows).not.toEqual(otherSeed.rows);
    expect(first.count).toBe(10);
    expect(first.seed).toBe(42);
    // Each of the 10 strata [0,1), [1,2), ..., [9,10) for `a` has exactly 1 sample.
    const strataA = new Set(first.rows.map(r => Math.floor(r.assignment.a as number)));
    expect(strataA.size).toBe(10);
    for (const row of first.rows) {
      expect(row.assignment.a as number).toBeGreaterThanOrEqual(0);
      expect(row.assignment.a as number).toBeLessThanOrEqual(10);
      expect(row.assignment.b as number).toBeGreaterThanOrEqual(-5);
      expect(row.assignment.b as number).toBeLessThanOrEqual(5);
    }
  });

  it("generates deterministic Sobol samples for up to 10 parameters within bounds", () => {
    const params = Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, min: i, max: i + 1 }));
    const a = expandSampledSweep(params, "sobol", 16, 7);
    const b = expandSampledSweep(params, "sobol", 16, 7);
    expect(a).toEqual(b);
    expect(a.summary).toBe("Sobol 6 parameters → 16 rows (seed 7)");
    for (const row of a.rows) {
      params.forEach(p => {
        expect(row.assignment[p.name] as number).toBeGreaterThanOrEqual(p.min);
        expect(row.assignment[p.name] as number).toBeLessThanOrEqual(p.max);
      });
    }
  });

  it("enforces row cap, parameter cap, and bound validation", () => {
    expect(() => expandSampledSweep([{ name: "a", min: 0, max: 1 }], "sobol", 51, 1)).toThrow(/50/);
    expect(() => expandSampledSweep([{ name: "a", min: 5, max: 5 }], "latinHypercube", 5, 1)).toThrow(/min < max/);
    expect(() => expandSampledSweep(Array.from({ length: 11 }, (_, i) => ({ name: `p${i}`, min: 0, max: 1 })), "sobol", 5, 1)).toThrow(/1–10/);
    expect(parseSweepSampling("latinHypercube")).toBe("latinHypercube");
    expect(parseSweepSampling("sobol")).toBe("sobol");
    expect(() => parseSweepSampling("random")).toThrow();
  });
});
