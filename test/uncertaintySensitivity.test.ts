import { describe, expect, it } from "vitest";
import {
  evaluateUncertaintySensitivity,
  uncertaintySensitivityTool,
  type UncertaintyOptions,
} from "../app/main/services/workflows/uncertaintySensitivity";

const inputs = [
  { name: "x1", distribution: "uniform" as const, min: 0, max: 1 },
  { name: "x2", distribution: "uniform" as const, min: 0, max: 1 },
];

const linearObservations = (samples: Array<{ sampleIndex: number; values: Record<string, number> }>) =>
  samples.map(sample => ({
    sampleIndex: sample.sampleIndex,
    outputs: { y: 10 * sample.values.x1 + 1 * sample.values.x2 },
  }));

describe("uncertainty propagation and sensitivity", () => {
  it("generates a deterministic seeded LHS design, reproduces on rerun and orders analytic linear sensitivities", () => {
    const first = evaluateUncertaintySensitivity({
      inputs, outputs: ["y"], design: { method: "latinHypercube", samples: 40, seed: 123 },
      includeSampling: true,
    });
    expect(first.analysis.available).toBe(false);
    expect(first.analysis.reason).toBe("No observations were supplied; uncertainty propagation and sensitivity analysis are unavailable.");
    expect(first.design).toMatchObject({
      method: "latinHypercube", requestedSamples: 40, effectiveSamples: 40,
      maxSolves: null, costPerSolve: null, budget: null, estimatedCost: null, requestedCost: null,
      truncated: false, truncatedBySolveCap: false, truncatedByBudget: false, withinBudget: true,
      seed: 123,
    });
    expect(first.design.generator).toBe("mulberry32 + inverse marginal CDF");
    expect(first.design.samplePreview).toHaveLength(10);
    expect(first.design.samples).toHaveLength(40);
    expect(first.design.samples?.[0]).toEqual(first.design.samplePreview[0]);
    expect(first.findings).toContain("Design: latinHypercube with 40 sample(s) (requested 40, seed 123); maxSolves none, costPerSolve n/a, budget n/a, estimated cost n/a, requested cost n/a; truncated = false.");
    expect(first.findings).toContain("No observations were supplied; uncertainty propagation and sensitivity analysis are unavailable.");

    const second = evaluateUncertaintySensitivity({
      inputs, outputs: ["y"], design: { method: "latinHypercube", samples: 40, seed: 123 },
      includeSampling: true,
    });
    expect(second.design.samplesDigest).toBe(first.design.samplesDigest);
    expect(second.design.samples).toEqual(first.design.samples);

    const otherSeed = evaluateUncertaintySensitivity({
      inputs, outputs: ["y"], design: { method: "latinHypercube", samples: 40, seed: 124 },
      includeSampling: true,
    });
    expect(otherSeed.design.samplesDigest).not.toBe(first.design.samplesDigest);

    const observations = linearObservations(first.design.samples as Array<{ sampleIndex: number; values: Record<string, number> }>);
    const report = evaluateUncertaintySensitivity({
      inputs, outputs: ["y"], design: { method: "latinHypercube", samples: 40, seed: 123 },
      observations,
    });
    expect(report.analysis).toMatchObject({
      available: true, declaredOutputs: ["y"], observationCount: 40, successfulSamples: 40,
      failedSamples: [], pendingSampleCount: 0, pendingSampleIndices: [], pendingTruncated: false,
    });
    expect(report.analysis.reason).toBeUndefined();
    const stats = report.analysis.outputStatistics[0];
    expect(stats).toMatchObject({ output: "y", available: true, sampleCount: 40 });
    expect(stats.mean).toBeGreaterThan(5.2);
    expect(stats.mean).toBeLessThan(5.8);
    expect(stats.standardDeviation).toBeGreaterThan(1);
    expect(stats.standardError).toBeGreaterThan(0);
    expect(stats.confidenceInterval).toMatchObject({ level: 0.95, method: "normal approximation" });
    expect(stats.confidenceInterval?.lower).toBeLessThan(stats.mean as number);
    expect(stats.confidenceInterval?.upper).toBeGreaterThan(stats.mean as number);
    expect(stats.min).toBeLessThan(stats.mean as number);
    expect(stats.max).toBeGreaterThan(stats.mean as number);

    const ranks = report.analysis.rankCorrelations.filter(row => row.output === "y");
    expect(ranks).toHaveLength(2);
    const x1Rank = ranks.find(row => row.input === "x1");
    const x2Rank = ranks.find(row => row.input === "x2");
    expect(x1Rank).toMatchObject({ rank: 1, available: true });
    expect(x2Rank).toMatchObject({ rank: 2, available: true });
    expect(x1Rank?.spearman).toBeGreaterThan(0.9);
    expect(Math.abs(x1Rank?.spearman ?? 0)).toBeGreaterThan(Math.abs(x2Rank?.spearman ?? 0));
    expect(report.analysis.varianceBased.available).toBe(true);
    expect(report.analysis.varianceBased.method).toBe("binned-conditional-mean (first-order variance of conditional expectation)");
    expect(report.analysis.varianceBased.bins).toBe(4);
    const variance = report.analysis.varianceBased.outputs[0];
    expect(variance.output).toBe("y");
    expect(variance.totalVariance).toBeGreaterThan(0);
    const idx1 = variance.indices.find(row => row.input === "x1");
    const idx2 = variance.indices.find(row => row.input === "x2");
    expect(idx1).toMatchObject({ rank: 1, available: true });
    expect(idx2).toMatchObject({ rank: 2, available: true });
    expect(idx1?.firstOrder).toBeGreaterThan(idx2?.firstOrder as number);
    expect(variance.sumFirstOrder).toBeGreaterThan(0.5);
    expect(variance.residualVarianceFraction).toBeLessThan(0.5);
    expect(report.findings.join(" ")).toMatch(/Output "y": mean /);
    expect(report.findings.join(" ")).toMatch(/Rank sensitivity for "y": x1 \(Spearman /);
    expect(report.findings.join(" ")).toMatch(/Variance-based first-order indices for "y"/);
    expect(report.formula).toMatch(/effectiveSamples = min\(samples, maxSolves, affordable\)/);
    expect(report.assumptions.join(" ")).toMatch(/Inputs are independent except for declared rank-correlation pairs/);
    expect(report.exclusions.join(" ")).toMatch(/No simulation, surrogate model or solver is run/);
  });

  it("induces target rank correlations, reports observed sample correlation and disables variance indices for correlated inputs", () => {
    const first = evaluateUncertaintySensitivity({
      inputs: [
        { name: "a", distribution: "uniform", min: 0, max: 1 },
        { name: "b", distribution: "uniform", min: 0, max: 1 },
      ],
      correlations: [{ a: "a", b: "b", rho: 0.8 }],
      outputs: ["y"],
      design: { method: "latinHypercube", samples: 200, seed: 9 },
      includeSampling: true,
    });
    expect(first.design.sampleRankCorrelations).toHaveLength(1);
    const corr = first.design.sampleRankCorrelations[0];
    expect(corr).toMatchObject({ a: "a", b: "b", targetRho: 0.8, tolerance: 0.2, withinTolerance: true });
    expect(corr.observedRankCorrelation).toBeGreaterThan(0.65);
    expect(corr.observedRankCorrelation).toBeLessThan(0.95);
    expect(corr.absoluteError).toBeCloseTo(Math.abs((corr.observedRankCorrelation as number) - 0.8), 8);
    expect(first.design.generator).toContain("Iman-Conover");

    const observations = (first.design.samples as Array<{ sampleIndex: number; values: Record<string, number> }>)
      .map(sample => ({ sampleIndex: sample.sampleIndex, outputs: { y: sample.values.a + sample.values.b } }));
    const report = evaluateUncertaintySensitivity({
      inputs: [
        { name: "a", distribution: "uniform", min: 0, max: 1 },
        { name: "b", distribution: "uniform", min: 0, max: 1 },
      ],
      correlations: [{ a: "a", b: "b", rho: 0.8 }],
      outputs: ["y"],
      design: { method: "latinHypercube", samples: 200, seed: 9 },
      observations,
    });
    expect(report.analysis.available).toBe(true);
    expect(report.analysis.outputStatistics[0]).toMatchObject({ output: "y", available: true, sampleCount: 200 });
    expect(report.analysis.rankCorrelations).toHaveLength(2);
    expect(report.analysis.varianceBased).toEqual({
      available: false, reason: "Correlated inputs are present; variance-based first-order indices require independent inputs.",
      method: "binned-conditional-mean", bins: 4, outputs: [],
    });
    expect(report.findings.join(" ")).toMatch(/Sample rank correlation a\/b: target 0\.8, observed /);
    expect(report.findings.join(" ")).toContain("Variance-based sensitivity unavailable: Correlated inputs are present; variance-based first-order indices require independent inputs.");
  });

  it("excludes failed and clears pending samples, resumes deterministically and enforces solve/budget caps", () => {
    const report = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }],
      outputs: ["y"],
      design: { method: "latinHypercube", samples: 8, seed: 4 },
      varianceBins: 2,
      observations: [
        { sampleIndex: 0, outputs: { y: 1 } },
        { sampleIndex: 1, outputs: { y: null }, failed: true, failureReason: "solver diverged" },
        { sampleIndex: 3, outputs: { y: null } },
        { sampleIndex: 4, outputs: { y: 4 } },
        { sampleIndex: 5, outputs: { y: 5 } },
        { sampleIndex: 6, outputs: { y: 6 } },
        { sampleIndex: 7, outputs: { y: 7 } },
      ],
    });
    expect(report.analysis).toMatchObject({
      available: true, successfulSamples: 5, observationCount: 7,
      failedSamples: [
        { sampleIndex: 1, reasons: ["solver diverged", 'Output "y" is null/missing.'] },
        { sampleIndex: 3, reasons: ['Output "y" is null/missing.'] },
      ],
      pendingSampleCount: 1, pendingSampleIndices: [2], pendingTruncated: false,
    });
    expect(report.analysis.outputStatistics[0]).toMatchObject({ output: "y", sampleCount: 5 });
    expect(report.findings.join(" ")).toMatch(/Failed sample\(s\) excluded \(2\): 1 \(solver diverged Output "y" is null\/missing\.\); 3 \(Output "y" is null\/missing\.\)\./);
    expect(report.findings.join(" ")).toContain("1 sample(s) are pending/unobserved: 2; rerun with the same seed and additional observations to resume deterministically.");
    expect(report.analysis.varianceBased.available).toBe(true);
    expect(report.analysis.varianceBased.bins).toBe(2);

    const tooFew = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }],
      outputs: ["y"], design: { method: "latinHypercube", samples: 8, seed: 4 },
      observations: [
        { sampleIndex: 0, outputs: { y: 1 } }, { sampleIndex: 1, outputs: { y: 2 } },
        { sampleIndex: 2, outputs: { y: 3 } }, { sampleIndex: 3, outputs: { y: 4 } },
        { sampleIndex: 4, outputs: { y: 5 } },
      ],
    });
    expect(tooFew.analysis.varianceBased.available).toBe(false);
    expect(tooFew.analysis.varianceBased.reason).toBe("At least 8 successful samples are required for 4 conditional-mean bins; have 5.");

    const budget = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }],
      outputs: ["y"],
      design: { method: "monteCarlo", samples: 10, seed: 1, costPerSolve: 2, budget: 9 },
      includeSampling: true,
    });
    expect(budget.design).toMatchObject({
      requestedSamples: 10, effectiveSamples: 4, costPerSolve: 2, budget: 9,
      estimatedCost: 8, requestedCost: 20, truncated: true,
      truncatedBySolveCap: false, truncatedByBudget: true, withinBudget: false,
    });
    expect(budget.design.samples).toHaveLength(4);
    expect(budget.findings).toContain("Sampling was bounded to 4 of 10 requested samples by the budget; no unbudgeted samples were generated.");

    const solveCap = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }],
      outputs: ["y"], design: { method: "monteCarlo", samples: 10, seed: 1, maxSolves: 3 },
    });
    expect(solveCap.design).toMatchObject({
      requestedSamples: 10, effectiveSamples: 3, maxSolves: 3, estimatedCost: null,
      truncated: true, truncatedBySolveCap: true, truncatedByBudget: false, withinBudget: true,
    });
    expect(() => evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }],
      design: { method: "monteCarlo", samples: 5, seed: 1, costPerSolve: 10, budget: 5 },
    })).toThrow(/cannot afford a single sample/);
  });

  it("supports all distributions and non-requested/short/constant variance cases", () => {
    const report = evaluateUncertaintySensitivity({
      inputs: [
        { name: "u", distribution: "uniform", min: 2, max: 4, unit: "m" },
        { name: "n", distribution: "normal", mean: 10, stdDev: 2, unit: "K" },
        { name: "ln", distribution: "lognormal", mean: 0, stdDev: 0.5 },
        { name: "tri", distribution: "triangular", min: 0, mode: 1, max: 4 },
      ],
      outputs: ["y"], design: { method: "monteCarlo", samples: 6, seed: 5 }, includeSampling: true,
    });
    const samples = report.design.samples as Array<{ sampleIndex: number; values: Record<string, number> }>;
    expect(samples).toHaveLength(6);
    for (const sample of samples) {
      expect(sample.values.u).toBeGreaterThanOrEqual(2);
      expect(sample.values.u).toBeLessThanOrEqual(4);
      expect(sample.values.tri).toBeGreaterThanOrEqual(0);
      expect(sample.values.tri).toBeLessThanOrEqual(4);
      expect(sample.values.ln).toBeGreaterThan(0);
    }
    const disabled = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }], outputs: ["y"],
      design: { method: "monteCarlo", samples: 4, seed: 3 }, observations: [
        { sampleIndex: 0, outputs: { y: null }, failed: true, failureReason: "boom" },
      ],
    });
    expect(disabled.analysis.varianceBased.available).toBe(false);
    expect(disabled.analysis.reason).toBe("No successful samples are available; uncertainty propagation and sensitivity analysis are unavailable.");
    expect(disabled.analysis.failedSamples[0].sampleIndex).toBe(0);
    expect(disabled.analysis.varianceBased.reason).toBe("No successful samples are available; uncertainty propagation and sensitivity analysis are unavailable.");

    const constant = evaluateUncertaintySensitivity({
      inputs: [
        { name: "x", distribution: "uniform", min: 0, max: 1 },
        { name: "c", distribution: "uniform", min: 2, max: 2.0000000001 },
      ],
      outputs: ["y"], design: { method: "monteCarlo", samples: 3, seed: 2 },
      observations: [
        { sampleIndex: 0, outputs: { y: 5 } }, { sampleIndex: 1, outputs: { y: 5 } }, { sampleIndex: 2, outputs: { y: 5 } },
      ],
    });
    expect(constant.analysis.outputStatistics[0]).toMatchObject({ output: "y", sampleCount: 3, mean: 5, standardDeviation: 0 });
    const cRank = constant.analysis.rankCorrelations.find(row => row.input === "c");
    expect(cRank).toMatchObject({ available: false, spearman: null, reason: "Input or output is constant across successful samples; rank correlation is undefined." });
    expect(constant.analysis.varianceBased.available).toBe(false);

    const noVariance = evaluateUncertaintySensitivity({
      inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }], outputs: ["y"],
      design: { method: "latinHypercube", samples: 8, seed: 2 }, varianceBins: 2, varianceIndices: true,
      observations: Array.from({ length: 8 }, (_, i) => ({ sampleIndex: i, outputs: { y: 5 } })),
    });
    expect(noVariance.analysis.varianceBased.available).toBe(true);
    expect(noVariance.analysis.varianceBased.outputs[0].totalVariance).toBe(0);
    expect(noVariance.analysis.varianceBased.outputs[0].indices[0]).toMatchObject({ input: "x", firstOrder: null, available: false, reason: "Output variance is zero; variance-based indices are undefined." });
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: UncertaintyOptions = {
      inputs, outputs: ["y"], design: { method: "latinHypercube", samples: 4, seed: 1 },
      observations: [{ sampleIndex: 0, outputs: { y: 1 } }, { sampleIndex: 1, outputs: { y: 2 } }],
    };
    expect(() => evaluateUncertaintySensitivity(null as never)).toThrow(/must be an object/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [] })).toThrow(/at least one input distribution/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "uniform", min: 0, max: 1 }, { name: "x", distribution: "uniform", min: 0, max: 1 }] })).toThrow(/Duplicate input distribution/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "beta" as never }] })).toThrow(/distribution must be/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "uniform", min: 2, max: 1 }] })).toThrow(/uniform requires/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "triangular", min: 0, mode: 5, max: 4 }] })).toThrow(/triangular requires/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "normal", stdDev: 1 }] })).toThrow(/mean must be/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "normal", mean: 0, stdDev: 0 }] })).toThrow(/stdDev must be/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, inputs: [{ name: "x", distribution: "lognormal", mean: 0, stdDev: 1, unit: "" }] })).toThrow(/unit/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlations: {} as never })).toThrow(/correlations must be an array/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlations: [{ a: "x1", b: "missing", rho: 0.5 }] })).toThrow(/unknown input/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlations: [{ a: "x1", b: "x1", rho: 0.5 }] })).toThrow(/two distinct/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlations: [{ a: "x1", b: "x2", rho: 1 }] })).toThrow(/|rho| < 1/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlations: [{ a: "x1", b: "x2", rho: 0.5 }, { a: "x2", b: "x1", rho: 0.4 }] })).toThrow(/repeats pair/);
    expect(() => evaluateUncertaintySensitivity({
      ...valid,
      inputs: [
        { name: "a", distribution: "uniform", min: 0, max: 1 },
        { name: "b", distribution: "uniform", min: 0, max: 1 },
        { name: "c", distribution: "uniform", min: 0, max: 1 },
      ],
      correlations: [{ a: "a", b: "b", rho: 0.95 }, { a: "b", b: "c", rho: 0.95 }, { a: "a", b: "c", rho: -0.5 }],
    })).toThrow(/not positive definite/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: null as never })).toThrow(/design must be an object/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "sobol" as never, samples: 4, seed: 1 } })).toThrow(/method must be/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "latinHypercube", samples: 0, seed: 1 } })).toThrow(/between 1 and 100000/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "latinHypercube", samples: 4, seed: 1.5 } })).toThrow(/seed must be an integer/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "latinHypercube", samples: 4, seed: 1, maxSolves: 0 } })).toThrow(/maxSolves must be a positive integer/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "latinHypercube", samples: 4, seed: 1, costPerSolve: -1 } })).toThrow(/costPerSolve must be a non-negative/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, design: { method: "latinHypercube", samples: 4, seed: 1, budget: -1 } })).toThrow(/budget must be a non-negative/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, confidenceLevel: 1 })).toThrow(/confidenceLevel/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, varianceIndices: "yes" as never })).toThrow(/varianceIndices must be a boolean/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, varianceBins: 1 })).toThrow(/varianceBins/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, correlationTolerance: -1 })).toThrow(/correlationTolerance/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, includeSampling: 1 as never })).toThrow(/includeSampling must be a boolean/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, outputs: [] })).toThrow(/outputs must be a non-empty array/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, outputs: ["y", "y"] })).toThrow(/outputs repeats/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, outputs: [""] })).toThrow(/outputs\[0\]/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: {} as never })).toThrow(/observations must be an array/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 4, outputs: { y: 1 } }] })).toThrow(/sampleIndex must be an integer between/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 0, outputs: { y: 1 } }, { sampleIndex: 0, outputs: { y: 2 } }] })).toThrow(/repeats sampleIndex/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 0, outputs: { y: Number.NaN } }] })).toThrow(/finite number or null/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 0, outputs: { y: 1, z: 2 } }] })).toThrow(/undeclared output/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 0, outputs: { y: 1 }, failed: "no" as never }] })).toThrow(/failed must be a boolean/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, observations: [{ sampleIndex: 0, outputs: { y: 1 }, failureReason: "" }] })).toThrow(/failureReason/);
    expect(() => evaluateUncertaintySensitivity({ ...valid, outputs: undefined, observations: [{ sampleIndex: 0, outputs: {} }] })).toThrow(/supply no output values/);

    const tool = uncertaintySensitivityTool();
    expect(tool.name).toBe("app__run_uncertainty_sensitivity");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { design: { effectiveSamples: number } };
    expect(output.design.effectiveSamples).toBe(4);
  });
});
