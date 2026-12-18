import { describe, expect, it } from "vitest";
import { assessScalingReport, scalingReportTool } from "../app/main/services/workflows/scalingReport";

describe("scaling and cost report", () => {
  const strong = [
    { id: "w1-warm", caseName: "beam", mode: "strong" as const, workers: 1, solveMs: 1000, setupMs: 999, outputMs: 999, warmup: true },
    { id: "w1-a", caseName: "beam", mode: "strong" as const, workers: 1, solveMs: 100, setupMs: 10, outputMs: 5, peakMemoryBytes: 500, queueDelayMs: 1 },
    { id: "w1-b", caseName: "beam", mode: "strong" as const, workers: 1, solveMs: 104, setupMs: 12, outputMs: 5, peakMemoryBytes: 520, queueDelayMs: 3 },
    { id: "w2-a", caseName: "beam", mode: "strong" as const, workers: 2, solveMs: 52, setupMs: 12, outputMs: 5, peakMemoryBytes: 600, queueDelayMs: 2, partitionCells: [100, 100] },
    { id: "w2-b", caseName: "beam", mode: "strong" as const, workers: 2, solveMs: 54, setupMs: 12, outputMs: 5, peakMemoryBytes: 620, queueDelayMs: 4, partitionCells: [98, 102] },
    { id: "w4-a", caseName: "beam", mode: "strong" as const, workers: 4, solveMs: 30, setupMs: 14, outputMs: 6, peakMemoryBytes: 900, queueDelayMs: 5, partitionCells: [100, 100, 200, 100] },
    { id: "w4-b", caseName: "beam", mode: "strong" as const, workers: 4, solveMs: 34, setupMs: 14, outputMs: 6, peakMemoryBytes: 940, queueDelayMs: 7, partitionCells: [100, 100, 200, 100] },
    { id: "w8-a", caseName: "beam", mode: "strong" as const, workers: 8, solveMs: 20, setupMs: 18, outputMs: 8, peakMemoryBytes: 1500, queueDelayMs: 20, partitionCells: [100, 100, 100, 100, 200, 100, 100, 100] },
    { id: "w8-b", caseName: "beam", mode: "strong" as const, workers: 8, solveMs: 22, setupMs: 18, outputMs: 8, peakMemoryBytes: 1600, queueDelayMs: 24, partitionCells: [100, 100, 100, 100, 200, 100, 100, 100] },
  ];

  it("aggregates repeated timings, separates phases, computes strong speedup/efficiency, core-hours and bottlenecks", () => {
    const report = assessScalingReport({ measurements: strong });
    const base = report.configs.find(config => config.caseName === "beam" && config.workers === 1)!;
    expect(base).toMatchObject({ repeats: 2, warmupsExcluded: 1, solveMs: 102, setupMs: 11, outputMs: 5, totalMs: 118 });
    expect(base.phaseSharesPercent.setup).toBeCloseTo((11 / 118) * 100, 8);
    expect(base.phaseSharesPercent.solve).toBeCloseTo((102 / 118) * 100, 8);
    expect(base.coreHours.solve).toBeCloseTo(102 / 3_600_000, 12);
    expect(base.coreHours.total).toBeCloseTo(118 / 3_600_000, 12);
    const w4 = report.configs.find(config => config.workers === 4)!;
    expect(w4).toMatchObject({ solveMs: 32, setupMs: 14, outputMs: 6, totalMs: 52, peakMemoryBytes: 920 });
    expect(w4.partitionImbalance).toBeCloseTo(1.6, 12);
    expect(w4.partitionWorkersMatch).toBe(true);
    expect(w4.coreHours.solve).toBeCloseTo((4 * 32) / 3_600_000, 12);
    expect(w4.coreHours.total).toBeCloseTo((4 * 52) / 3_600_000, 12);

    const rows = report.rows.filter(row => row.caseName === "beam");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ workers: 1, solveSpeedup: 1, solveEfficiency: 1, totalSpeedup: 1, totalEfficiency: 1, incrementalSolveEfficiency: null });
    expect(rows[1].solveSpeedup).toBeCloseTo(102 / 53, 12);
    expect(rows[1].solveEfficiency).toBeCloseTo((102 / 53) / 2, 12);
    expect(rows[1].incrementalSolveEfficiency).toBeCloseTo((102 / 53) / 2, 12);
    expect(rows[2].solveEfficiency).toBeCloseTo((102 / 32) / 4, 12);
    expect(rows[3].solveEfficiency).toBeCloseTo((102 / 21) / 8, 12);
    expect(rows[3].totalEfficiency).toBeCloseTo((118 / 47) / 8, 12);
    expect(rows[0].throughputSpeedup).toBeNull();
    expect(rows[0].reasons.solveSpeedup).toBeUndefined();
    expect(rows[3].projectedSolveMs).toBeCloseTo(21 * (8 / 16) / ((32 / 21) / 2), 10);
    expect(rows[3].projectedSolveCoreHours).toBeCloseTo(16 * rows[3].projectedSolveMs! / 3_600_000, 10);

    const group = report.groups.find(group => group.caseName === "beam")!;
    expect(group).toMatchObject({ mode: "strong", baselineWorkers: 1, workers: [1, 2, 4, 8], projectionWorkers: 16 });
    expect(group.bottlenecks.join(" ")).toMatch(/partition imbalance/);
    expect(group.bottlenecks.join(" ")).toMatch(/Solve efficiency falls/);
    expect(group.bottlenecks.join(" ")).toMatch(/queue delay/);
    expect(group.bottlenecks.join(" ")).toMatch(/setup is/);
    expect(report.findings.join(" ")).toMatch(/warm-up row/);
  });

  it("computes weak scaling efficiency, throughput speedup from workUnits and a next-size projection", () => {
    const rows = [1, 2, 4].map((workers, index) => ({
      id: `weak-${workers}`, caseName: "channel", mode: "weak" as const, workers,
      solveMs: [100, 104, 112][index], setupMs: 10, outputMs: 5, workUnits: [100, 200, 400][index],
      partitionCells: Array.from({ length: workers }, () => 50),
    }));
    const report = assessScalingReport({ measurements: rows });
    const scaling = report.rows;
    expect(scaling[0]).toMatchObject({ solveSpeedup: null, solveEfficiency: 1, throughputSpeedup: 1, totalEfficiency: 1 });
    expect(scaling[0].reasons.solveSpeedup).toMatch(/Weak scaling/);
    expect(scaling[1].solveEfficiency).toBeCloseTo(100 / 104, 12);
    expect(scaling[1].throughputSpeedup).toBeCloseTo((200 / 104) / (100 / 100), 12);
    expect(scaling[2].solveEfficiency).toBeCloseTo(100 / 112, 12);
    expect(scaling[2].totalEfficiency).toBeCloseTo((100 + 10 + 5) / (112 + 10 + 5), 12);
    expect(scaling[2].totalSpeedup).toBeCloseTo((400 / (112 + 15)) / (100 / 115), 12);
    expect(scaling[2].projectedSolveMs).toBeCloseTo(112 / (104 / 112), 10);
    expect(scaling[2].projectedSolveCoreHours).toBeCloseTo(8 * scaling[2].projectedSolveMs! / 3_600_000, 10);
    const group = report.groups[0];
    expect(group).toMatchObject({ mode: "weak", baselineWorkers: 1, projectionWorkers: 8 });
    expect(group.bottlenecks.join(" ")).toMatch(/Solve efficiency falls/);
  });

  it("keeps missing remote metrics visible and refuses to project from one configuration", () => {
    const report = assessScalingReport({
      measurements: [
        { id: "only", caseName: "remote", mode: "strong", workers: 4, solveMs: 50 },
      ],
    });
    const config = report.configs[0];
    expect(config).toMatchObject({
      caseName: "remote", repeats: 1, solveMs: 50, setupMs: null, outputMs: null, totalMs: null,
      queueDelayMs: null, peakMemoryBytes: null, partitionImbalance: null, partitionWorkersMatch: null, workUnits: null,
    });
    expect(config.missing.map(entry => entry.field)).toEqual(expect.arrayContaining(["setupMs", "outputMs", "totalMs", "queueDelayMs", "peakMemoryBytes", "partitionCells", "workUnits"]));
    expect(config.coreHours.total).toBeNull();
    expect(config.phaseSharesPercent.setup).toBeNull();
    expect(report.findings.join(" ")).toMatch(/missing setupMs/);
    const row = report.rows[0];
    expect(row.projectedSolveMs).toBeNull();
    expect(row.reasons.projectedSolveMs).toMatch(/At least two measured worker counts/);
    expect(report.groups[0].projectionWorkers).toBe(8);
  });

  it("withholds partially reported optional metrics and flags partition worker-count mismatches", () => {
    const report = assessScalingReport({
      measurements: [
        { id: "a", caseName: "partial", mode: "strong", workers: 2, solveMs: 10, setupMs: 2, outputMs: 1, peakMemoryBytes: 10, partitionCells: [1, 2] },
        { id: "b", caseName: "partial", mode: "strong", workers: 2, solveMs: 12, setupMs: 2, outputMs: 1 },
      ],
    });
    const config = report.configs[0];
    expect(config.peakMemoryBytes).toBeNull();
    expect(config.partitionImbalance).toBeNull();
    expect(config.partial).toEqual(expect.arrayContaining(["peakMemoryBytes", "partitionCells"]));
    expect(config.missing.map(entry => entry.field)).toEqual(expect.arrayContaining(["peakMemoryBytes", "partitionCells"]));

    const mismatch = assessScalingReport({
      measurements: [
        { id: "a", caseName: "mismatch", mode: "strong", workers: 4, solveMs: 10, partitionCells: [1, 2, 3] },
        { id: "b", caseName: "mismatch", mode: "strong", workers: 1, solveMs: 40, partitionCells: [5] },
      ],
    });
    expect(mismatch.configs.find(config => config.workers === 4)!.partitionWorkersMatch).toBe(false);
    expect(mismatch.groups[0].bottlenecks.join(" ")).toMatch(/entry count differs/);
  });

  it("validates measurements and exposes the tool", async () => {
    expect(() => assessScalingReport({ measurements: [] })).toThrow(/at least one/);
    expect(() => assessScalingReport({ measurements: [{ id: "x", mode: "strong", workers: 1, solveMs: 1 }, { id: "x", mode: "strong", workers: 2, solveMs: 1 }] })).toThrow(/Duplicate/);
    expect(() => assessScalingReport({ measurements: [{ id: "x", mode: "strong", workers: 0, solveMs: 1 }] })).toThrow(/workers/);
    expect(() => assessScalingReport({ measurements: [{ id: "x", mode: "strong", workers: 1, solveMs: 1, setupMs: -1 }] })).toThrow(/setupMs/);
    expect(() => assessScalingReport({ measurements: [{ id: "x", mode: "weak", workers: 1, solveMs: 1, warmup: true }] })).toThrow(/only warm-up/);
    const tool = scalingReportTool();
    expect(tool.name).toBe("app__run_scaling_report");
    const result = await tool.invoke({ measurements: [{ id: "one", mode: "strong", workers: 1, solveMs: 10 }] }) as { configs: unknown[] };
    expect(result.configs).toHaveLength(1);
  });
});
