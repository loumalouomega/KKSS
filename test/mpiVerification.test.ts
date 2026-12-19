import { describe, expect, it } from "vitest";
import { evaluateMpiVerification, mpiVerificationTool, type MpiVerificationOptions } from "../app/main/services/workflows/mpiVerification";

function baseOptions(): MpiVerificationOptions {
  return {
    environment: { mpiAvailable: true, modules: ["KratosMultiphysics.mpi", "TrilinosApplication", "MetisApplication", "KratosCore"] },
    tutorialCaseId: "structural",
    runs: [
      {
        id: "r2", tutorialCaseId: "structural", ranks: 2, runnerKind: "native", live: true, host: "local", launcher: "mpirun",
        problemDataParallelType: "MPI", receipt: { status: "succeeded", effectiveRanks: 2 },
        comparison: { quantity: "tip displacement", threadedBaseline: { value: 1, unit: "mm" }, mpi: { value: 1.01, unit: "mm" }, tolerance: { absolute: 0.001, relativePercent: 2 } },
        partition: { cellsPerRank: [100, 104], weightedRepartition: null },
      },
      {
        id: "r4", tutorialCaseId: "structural", ranks: 4, runnerKind: "native", live: true, host: "local", launcher: "mpiexec",
        problemDataParallelType: "MPI", receipt: { status: "succeeded", effectiveRanks: 4 },
        comparison: { quantity: "tip displacement", threadedBaseline: { value: 1, unit: "mm" }, mpi: { value: 1.02, unit: "mm" }, tolerance: { absolute: 0.001, relativePercent: 2 } },
        partition: { cellsPerRank: [75, 75, 75, 95], weightedRepartition: { attempts: 3, cellsPerRank: [80, 80, 80, 80] } },
      },
    ],
    partialRank: { id: "kill-rank", ranks: 4, runnerKind: "native", live: true, host: "local", launcher: "mpirun", killedRank: 2, receipt: { status: "uncertain", effectiveRanks: 3 } },
    multiNode: { scope: "single-node-only", singleNodeVerified: true, reason: "pid markers cover local single-node ranks; multi-node launching is out of scope" },
  };
}

describe("live MPI verification audit", () => {
  it("verifies the MPI environment, required 2/4-rank tutorial runs, threaded-baseline comparisons, partition imbalance/weighted repartition, partial-dead uncertainty and single-node scope", () => {
    const report = evaluateMpiVerification(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.environment).toEqual({
      mpiAvailable: true, modules: ["KratosMultiphysics.mpi", "TrilinosApplication", "MetisApplication", "KratosCore"],
      requiredModules: ["KratosMultiphysics.mpi", "TrilinosApplication", "MetisApplication"], missingModules: [], accepted: true, issues: [],
    });
    expect(report.requiredRankCounts).toEqual([2, 4]);
    expect(report.missingRankCounts).toEqual([]);
    expect(report.runs).toHaveLength(2);
    const [r2, r4] = report.runs;
    expect(r2).toMatchObject({
      id: "r2", ranks: 2, parallelTypeMpi: true, passed: true, issues: [],
      receipt: { status: "succeeded", effectiveRanks: 2, ranksMatch: true, issues: [] },
      partition: { cellsPerRank: [100, 104], totalCells: 204, meanCells: 102, maxCells: 104, imbalance: 104 / 102, threshold: 1.1, aboveTenPercent: false, weightedRepartition: null, passed: true, issues: [] },
    });
    expect(r2.comparison).toMatchObject({
      quantity: "tip displacement", absoluteDifference: expect.closeTo(0.01, 10), withinTolerance: true, status: "within-tolerance", issues: [],
    });
    expect(r4.partition.cellsPerRank).toEqual([75, 75, 75, 95]);
    expect(r4.partition.imbalance).toBeCloseTo(95 / 80, 10);
    expect(r4.partition.aboveTenPercent).toBe(true);
    expect(r4.partition.weightedRepartition).toEqual({
      attempts: 3, cellsPerRank: [80, 80, 80, 80], totalCells: 320, meanCells: 80, maxCells: 80, imbalance: 1,
      attemptsAllowed: true, reducesImbalance: true, passed: true, issues: [],
    });
    expect(report.partialRank).toEqual({
      id: "kill-rank", ranks: 4, runnerKind: "native", live: true, host: "local", launcher: "mpirun", killedRank: 2,
      receipt: { status: "uncertain", effectiveRanks: 3 }, passed: true, issues: [],
    });
    expect(report.multiNode).toMatchObject({ scope: "single-node-only", singleNodeVerified: true, passed: true, issues: [] });
    expect(report.summary).toEqual({
      requiredRankCounts: [2, 4], runs: 2, passedRuns: 2, failedRuns: 0, missingRankCounts: [],
      environmentAccepted: true, partialRankPassed: true, multiNodeScope: "single-node-only", passed: true, blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('MPI verification audit for tutorial case "structural": required rank counts [2, 4], 2 run(s), 2 passed, 0 failed, missing rank counts [], environment accepted=true, partial-rank passed=true, multi-node scope single-node-only, blockers 0, status verified.');
    expect(report.findings[1]).toBe('Environment: mpiAvailable=true, modules [KratosMultiphysics.mpi, TrilinosApplication, MetisApplication, KratosCore], required [KratosMultiphysics.mpi, TrilinosApplication, MetisApplication], missing [], accepted=true.');
    expect(report.findings).toContain('Run "r4" (tutorial "structural", ranks 4, native live=true, host "local", launcher mpiexec): parallel_type "MPI" (MPI=true), receipt succeeded effective 4, comparison tip displacement baseline 1 mm vs MPI 1.02 mm => within-tolerance, partition cells [75, 75, 75, 95] mean 80 max 95 imbalance 1.1875 above10%=true, weighted attempts 3 imbalance 1, passed=true.');
    expect(report.findings).toContain('Read-only audit: no MPI launcher, mpirun/mpiexec/srun, solver, host connection, rank process, weighted partition or multi-node launch ran; all runner, receipt, comparison, partition and kill observations are supplied records (requiresReview=true, applied=false, executionAllowed=false).');
    expect(report.formula).toMatch(/environment\.mpiAvailable must be true/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No mpirun\/mpiexec\/srun invocation/);
  });

  it("flags missing MPI environment, mocked/stand-in/non-live/non-MPI runs, failed receipts, comparisons and partitions, missing rank counts, bad partial-rank receipts and unverified scope", () => {
    const options = baseOptions();
    options.environment = { mpiAvailable: false, modules: ["KratosCore"] };
    options.runs = [
      {
        id: "bad2", tutorialCaseId: "other", ranks: 2, runnerKind: "stand-in", live: false, host: "local", launcher: "srun",
        problemDataParallelType: "OpenMP", receipt: { status: "failed", effectiveRanks: 1 },
        comparison: { quantity: "tip", threadedBaseline: { value: 2, unit: "mm" }, mpi: { value: 2.5, unit: "cm" }, tolerance: { absolute: 0.1 } },
        partition: { cellsPerRank: [10, 10, 10], weightedRepartition: { attempts: 5, cellsPerRank: [10, 10] } },
      },
      {
        id: "outside4", tutorialCaseId: "structural", ranks: 4, runnerKind: "native", live: true, host: "local", launcher: "mpirun",
        problemDataParallelType: "MPI", receipt: { status: "succeeded", effectiveRanks: 4 },
        comparison: { quantity: "tip", threadedBaseline: { value: 2, unit: "mm" }, mpi: { value: 3, unit: "mm" }, tolerance: { absolute: 0.1 } },
        partition: { cellsPerRank: [1, 1, 1, 1], weightedRepartition: { attempts: 2, cellsPerRank: [2, 2, 2, 2] } },
      },
      {
        id: "null4", tutorialCaseId: "structural", ranks: 4, runnerKind: "native", live: true, host: "local", launcher: "mpirun",
        problemDataParallelType: "MPI", receipt: { status: "succeeded", effectiveRanks: 4 },
        comparison: { quantity: "tip", threadedBaseline: { value: 2, unit: "mm" }, mpi: { value: null, unit: "mm" }, tolerance: { absolute: 0.1 } },
        partition: { cellsPerRank: [0, 0], weightedRepartition: null },
      },
    ];
    options.partialRank = { id: "bad-partial", ranks: 4, runnerKind: "stand-in", live: false, host: "local", launcher: "mpirun", killedRank: 2, receipt: { status: "succeeded", effectiveRanks: 4 } };
    options.multiNode = { scope: "single-node-only", singleNodeVerified: false, reason: "not verified" };
    const report = evaluateMpiVerification(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.environment.issues).toEqual([
      "EnvironmentReport.mpi is false; an MPI-enabled Kratos probe is required.",
      "Missing MPI module(s): KratosMultiphysics.mpi, TrilinosApplication, MetisApplication.",
    ]);
    const bad2 = report.runs.find((run: any) => run.id === "bad2");
    expect(bad2.issues).toEqual(expect.arrayContaining([
      'Run targets tutorial case "other", not required case "structural".',
      'Runner kind is "stand-in", not a live native runner.',
      "Run is not marked live.",
      'ProjectParameters problem_data.parallel_type is "OpenMP", not "MPI".',
      'Receipt status is "failed", not succeeded.',
      "Effective rank count 1 does not match requested 2.",
      'Threaded baseline unit "mm" differs from MPI unit "cm".',
      "Partition records 3 cells-per-rank entries for 2 ranks.",
      "Weighted re-partition attempts 5 exceed maximum 4.",
    ]));
    expect(bad2.partition.weightedRepartition.issues).toContain("Weighted re-partition attempts 5 exceed maximum 4.");
    expect(bad2.partition.weightedRepartition.issues).toContain("Weighted re-partition imbalance 1 does not reduce initial imbalance 1.");
    expect(bad2.comparison.status).toBe("unit-mismatch");
    const outside4 = report.runs.find((run: any) => run.id === "outside4");
    expect(outside4.comparison).toMatchObject({ status: "outside-tolerance", withinTolerance: false, absoluteDifference: 1 });
    expect(outside4.comparison.issues[0]).toMatch(/differs from threaded baseline 2 by 1/);
    expect(outside4.partition.weightedRepartition.reducesImbalance).toBe(false);
    expect(outside4.partition.weightedRepartition.passed).toBe(false);
    const null4 = report.runs.find((run: any) => run.id === "null4");
    expect(null4.comparison).toMatchObject({ status: "unavailable", withinTolerance: null, absoluteDifference: null, relativePercent: null });
    expect(null4.comparison.issues).toEqual(["MPI result value is missing (null); no comparison was invented."]);
    expect(null4.partition.issues).toEqual(["Partition records 2 cells-per-rank entries for 4 ranks.", "Partition cells per rank have zero total cells."]);
    expect(report.missingRankCounts).toEqual([2, 4]);
    expect(report.partialRank.issues).toEqual([
      'Partial-rank runner kind is "stand-in", not native.',
      "Partial-rank test is not marked live.",
      "Partially-dead rank set falsely reports receipt status succeeded.",
      "Partially-dead rank set still reports 4 of 4 ranks effective after killing one rank.",
    ]);
    expect(report.multiNode.issues).toEqual(["Single-node rank verification is not recorded as complete."]);
    expect(report.blockers).toContain('Run "bad2": Run targets tutorial case "other", not required case "structural".');
    expect(report.blockers).toContain("Required MPI rank count 2 has no passed native live run.");
    expect(report.blockers).toContain("Partial rank: Partially-dead rank set falsely reports receipt status succeeded.");
    expect(report.summary).toMatchObject({ runs: 3, passedRuns: 0, failedRuns: 3, missingRankCounts: [2, 4], environmentAccepted: false, partialRankPassed: false });
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): MpiVerificationOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateMpiVerification({ ...valid(), ...patch } as never);
    const withRun = (patch: Record<string, unknown>): (() => unknown) => () => evaluateMpiVerification({ ...valid(), runs: [{ ...valid().runs[0], ...patch }] } as never);
    const baseRun = valid().runs[0];
    const basePartial = valid().partialRank;
    const withPartial = (patch: Record<string, unknown>): (() => unknown) => () => evaluateMpiVerification({ ...valid(), partialRank: { ...basePartial, ...patch } } as never);

    expect(() => evaluateMpiVerification(null as never)).toThrow(/must be an object/);
    expect(withOpt({ environment: null })).toThrow(/environment must be an object/);
    expect(withOpt({ environment: { mpiAvailable: "yes", modules: [] } })).toThrow(/environment\.mpiAvailable must be a boolean/);
    expect(withOpt({ environment: { mpiAvailable: true, modules: "x" } })).toThrow(/environment\.modules must be an array of up to 100 strings/);
    expect(withOpt({ environment: { mpiAvailable: true, modules: [""] } })).toThrow(/environment\.modules\[0\]/);
    expect(withOpt({ tutorialCaseId: "" })).toThrow(/tutorialCaseId/);
    expect(withOpt({ requiredRankCounts: "x" })).toThrow(/requiredRankCounts must be an array of 1 to 20/);
    expect(withOpt({ requiredRankCounts: [1] })).toThrow(/requiredRankCounts\[0\] must be an integer >= 2/);
    expect(withOpt({ requiredRankCounts: [2, 2] })).toThrow(/Duplicate required rank count 2/);
    expect(withOpt({ runs: "x" })).toThrow(/runs must be an array of up to 100/);
    expect(withOpt({ runs: [null] })).toThrow(/runs\[0\] must be an object/);
    expect(() => evaluateMpiVerification({ ...valid(), runs: [baseRun, baseRun] })).toThrow(/Duplicate MPI run id "r2"/);
    expect(withRun({ id: "" })).toThrow(/runs\[0\]\.id/);
    expect(withRun({ tutorialsCaseId: "x" })).not.toThrow();
    expect(withRun({ tutorialCaseId: "" })).toThrow(/runs\[0\]\.tutorialCaseId/);
    expect(withRun({ ranks: 1 })).toThrow(/runs\[0\]\.ranks must be an integer >= 2/);
    expect(withRun({ runnerKind: "bad" })).toThrow(/runnerKind must be native, stand-in or mocked/);
    expect(withRun({ live: "yes" })).toThrow(/runs\[0\]\.live must be a boolean/);
    expect(withRun({ host: "" })).toThrow(/runs\[0\]\.host/);
    expect(withRun({ launcher: "ssh" })).toThrow(/launcher must be mpirun, mpiexec or srun/);
    expect(withRun({ problemDataParallelType: "" })).toThrow(/problemDataParallelType/);
    expect(withRun({ receipt: null })).toThrow(/runs\[0\]\.receipt must be an object/);
    expect(withRun({ receipt: { status: "ok", effectiveRanks: 2 } })).toThrow(/receipt\.status must be succeeded, failed or cancelled/);
    expect(withRun({ receipt: { status: "succeeded", effectiveRanks: -1 } })).toThrow(/effectiveRanks must be a non-negative integer/);
    expect(withRun({ comparison: null })).toThrow(/runs\[0\]\.comparison must be an object/);
    expect(withRun({ comparison: { ...baseRun.comparison, threadedBaseline: null } })).toThrow(/threadedBaseline must be an object/);
    expect(withRun({ comparison: { ...baseRun.comparison, mpi: null } })).toThrow(/comparison\.mpi must be an object/);
    expect(withRun({ comparison: { ...baseRun.comparison, tolerance: {} } })).toThrow(/requires absolute and\/or relativePercent/);
    expect(withRun({ comparison: { ...baseRun.comparison, tolerance: { absolute: -1 } } })).toThrow(/must be non-negative/);
    expect(withRun({ partition: null })).toThrow(/runs\[0\]\.partition must be an object/);
    expect(withRun({ partition: { cellsPerRank: "x" } })).toThrow(/cellsPerRank must be an array of 2 to 100000/);
    expect(withRun({ partition: { cellsPerRank: [1] } })).toThrow(/cellsPerRank must be an array of 2 to 100000/);
    expect(withRun({ partition: { cellsPerRank: [1, -1] } })).toThrow(/cellsPerRank\[1\] must be a non-negative integer/);
    expect(withRun({ partition: { cellsPerRank: [1, 2], weightedRepartition: "x" } })).toThrow(/weightedRepartition must be an object or null/);
    expect(withRun({ partition: { cellsPerRank: [1, 2], weightedRepartition: { attempts: 0, cellsPerRank: [1, 2] } } })).toThrow(/attempts must be an integer >= 1/);
    expect(withOpt({ partialRank: null })).toThrow(/partialRank must be an object/);
    expect(withPartial({ id: "" })).toThrow(/partialRank\.id/);
    expect(withPartial({ ranks: 1 })).toThrow(/partialRank\.ranks must be an integer >= 2/);
    expect(withPartial({ runnerKind: "bad" })).toThrow(/partialRank\.runnerKind must be native, stand-in or mocked/);
    expect(withPartial({ live: "yes" })).toThrow(/partialRank\.live must be a boolean/);
    expect(withPartial({ host: "" })).toThrow(/partialRank\.host/);
    expect(withPartial({ launcher: "ssh" })).toThrow(/partialRank\.launcher must be mpirun, mpiexec or srun/);
    expect(withPartial({ killedRank: 0 })).toThrow(/killedRank must be an integer >= 1/);
    expect(withPartial({ killedRank: 5 })).toThrow(/killedRank must be between 1 and partialRank.ranks/);
    expect(withPartial({ receipt: null })).toThrow(/partialRank\.receipt must be an object/);
    expect(withPartial({ receipt: { status: "ok", effectiveRanks: 1 } })).toThrow(/receipt\.status must be succeeded, failed, cancelled or uncertain/);
    expect(withPartial({ receipt: { status: "uncertain", effectiveRanks: -1 } })).toThrow(/effectiveRanks must be a non-negative integer/);
    expect(withOpt({ multiNode: null })).toThrow(/multiNode must be an object/);
    expect(withOpt({ multiNode: { scope: "multi-node", singleNodeVerified: true, reason: "x" } })).toThrow(/multiNode\.scope must be "single-node-only"/);
    expect(withOpt({ multiNode: { scope: "single-node-only", singleNodeVerified: "yes", reason: "x" } })).toThrow(/multiNode\.singleNodeVerified must be a boolean/);
    expect(withOpt({ multiNode: { scope: "single-node-only", singleNodeVerified: true, reason: "" } })).toThrow(/multiNode\.reason/);

    const tool = mpiVerificationTool();
    expect(tool.name).toBe("app__run_mpi_verification_audit");
    expect(tool.description).toMatch(/Never runs MPI, solves, kills ranks or starts a multi-node job/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { runs: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.runs).toBe(2);
  });
});
