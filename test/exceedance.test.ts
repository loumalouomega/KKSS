import { describe, expect, it } from "vitest";
import { exactInterval, exceedance, percentile } from "../app/main/services/workflows/exceedance";
import { evaluateUncertaintySensitivity, type UncertaintyOptions } from "../app/main/services/workflows/uncertaintySensitivity";

const design = { method: "latinHypercube" as const, samples: 2000, seed: 7 };

describe("chance of exceeding a limit", () => {
  it("finds 2.3% above two standard deviations of a normal output", () => {
    const inputs = [{ name: "x", distribution: "normal" as const, mean: 10, stdDev: 2 }];
    const base = { inputs, design, outputs: ["y"] } satisfies UncertaintyOptions;
    const samples = evaluateUncertaintySensitivity({ ...base, includeSampling: true }).design.samples!;
    const report = evaluateUncertaintySensitivity({
      ...base,
      observations: samples.map((s) => ({ sampleIndex: s.sampleIndex, outputs: { y: s.values.x } })),
      limits: [{ output: "y", limit: 14 }],
      percentiles: [50, 97.725],
    });
    const found = report.analysis.exceedances![0];
    expect(found.probability).toBeGreaterThan(0.015);
    expect(found.probability).toBeLessThan(0.03);
    expect(found.interval.lower).toBeLessThanOrEqual(0.02275);
    expect(found.interval.upper).toBeGreaterThanOrEqual(0.02275);
    expect(report.analysis.percentiles![0].values[0].value).toBeCloseTo(10, 1);
    expect(report.findings).toContain(found.statement);
  });
  it("never calls no exceedance zero risk", () => {
    const result = exceedance(new Array(50).fill(1), { output: "y", limit: 2, direction: "above" }, 0.95, 3);
    expect(result.probability).toBe(0);
    expect(result.interval.upper).toBeCloseTo(0.058, 3);
    expect(result.statement).toContain("does not mean zero risk");
    expect(result.statement).toContain("below about 5.8%");
    expect(result.statement).toContain("3 failed run(s)");
    expect(result.moreRunsNeeded).toBe(249);
  });
  it("counts below-limits and asks for more runs when exceedances are rare", () => {
    const values = [1, ...new Array(99).fill(5)];
    const result = exceedance(values, { output: "y", limit: 2, direction: "below" }, 0.95, 0);
    expect(result.exceedances).toBe(1);
    expect(result.moreRunsNeeded).toBe(900);
  });
  it("matches known exact intervals and interpolates percentiles", () => {
    expect(exactInterval(5, 10, 0.95).lower).toBeCloseTo(0.1871, 3);
    expect(exactInterval(5, 10, 0.95).upper).toBeCloseTo(0.8129, 3);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
  });
  it("rejects a limit on an undeclared output", () => {
    expect(() => evaluateUncertaintySensitivity({ inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }], design: { ...design, samples: 3 }, outputs: ["y"], limits: [{ output: "z", limit: 1 }] })).toThrow(/declared outputs/);
  });
});
