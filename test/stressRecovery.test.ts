import { describe, expect, it } from "vitest";
import {
  auditStressRecovery,
  stressRecoveryTool,
  type StressRecoveryOptions,
} from "../app/main/services/workflows/stressRecovery";

describe("stress recovery and singularity checks", () => {
  it("compares recovery methods, stratifies by material and excludes mixed-material nodal averages", () => {
    const report = auditStressRecovery({
      quantity: "von Mises", unit: "MPa",
      recovery: {
        recoveryTolerancePercent: 1,
        points: [
          { id: "p1", location: [0, 0, 0], region: "root", material: "steel", integrationPoint: 100, extrapolated: 104, nodalAverage: 102 },
          { id: "p2", location: [0, 1, 0], region: "root", material: "steel", integrationPoint: 200, extrapolated: 204, nodalAverage: 202 },
          { id: "p3", location: [1, 0, 0], region: "fillet", material: "aluminum", integrationPoint: 50, extrapolated: 51, nodalAverage: 50.5 },
          { id: "p4", location: [0, 0, 1], region: "interface", material: "steel", integrationPoint: 80, extrapolated: 82, nodalAverage: 81, nodalAverageMaterials: ["steel", "aluminum"] },
        ],
      },
    });
    expect(report.recovery).toBeDefined();
    const recovery = report.recovery!;
    expect(recovery.pointCount).toBe(4);
    expect(recovery.mixedMaterials).toBe(true);
    expect(recovery.tolerancePercent).toBe(1);
    expect(recovery.points.find(point => point.id === "p1")).toMatchObject({
      material: "steel", methods: { integrationPoint: 100, extrapolated: 104, nodalAverage: 102 },
      spread: 4, maxDifference: 4, discontinuityMixed: false, toleranceExceeded: true,
    });
    expect(recovery.points.find(point => point.id === "p4")).toMatchObject({
      discontinuityMixed: true, nodalAverageMaterials: ["steel", "aluminum"], toleranceExceeded: true,
      reason: expect.stringMatching(/mixes materials/),
    });
    // p2: max difference 4 / max abs 204 = 1.9608% > 1%, p3: 1/51 = 1.9608% > 1%.
    expect(recovery.points.find(point => point.id === "p2")!.maxRelativeDifferencePercent).toBeCloseTo((4 / 204) * 100, 10);
    expect(recovery.points.find(point => point.id === "p3")!.maxRelativeDifferencePercent).toBeCloseTo((1 / 51) * 100, 10);
    expect(recovery.toleranceExceededCount).toBe(4);
    expect(recovery.findings.join(" ")).toMatch(/Multiple materials are present \(aluminum, steel\)/);
    expect(recovery.findings.join(" ")).toMatch(/Discontinuity violation at point "p4"/);
    expect(recovery.findings.join(" ")).toMatch(/4 point\(s\) exceed the recovery tolerance 1%/);

    const steel = recovery.groups.find(group => group.material === "steel")!;
    const aluminum = recovery.groups.find(group => group.material === "aluminum")!;
    expect(steel.pointCount).toBe(3);
    expect(aluminum.pointCount).toBe(1);
    // Nodal average excludes p4's mixed value, so steel nodalAverage stats come only from p1/p2.
    expect(steel.methods.find(method => method.method === "nodalAverage")).toMatchObject({
      count: 2, min: 102, max: 202, mean: 152,
      maxPoint: { value: 202, pointId: "p2", convention: "nodalAverage", region: "root", material: "steel" },
    });
    expect(steel.methods.find(method => method.method === "integrationPoint")).toMatchObject({ count: 3, min: 80, max: 200 });
    expect(aluminum.methods.find(method => method.method === "nodalAverage")).toMatchObject({ count: 1, min: 50.5, max: 50.5, mean: 50.5 });
    expect(steel.comparisons.find(pair => pair.pair === "extrapolated - integrationPoint")).toMatchObject({
      count: 3, meanDifference: expect.closeTo((4 + 4 + 2) / 3, 10), maxAbsoluteDifference: 4,
      maxRelativeDifferencePercent: expect.closeTo((4 / 104) * 100, 10), maxRelativePointId: "p1",
    });
    expect(steel.comparisons.find(pair => pair.pair === "nodalAverage - integrationPoint")).toMatchObject({
      count: 2, meanDifference: 2, maxAbsoluteDifference: 2,
    });

    expect(recovery.maximumByMethod.find(record => record.method === "integrationPoint")).toMatchObject({ value: 200, pointId: "p2", convention: "integrationPoint" });
    expect(recovery.maximumByMethod.find(record => record.method === "extrapolated")).toMatchObject({ value: 204, pointId: "p2", convention: "extrapolated" });
    expect(recovery.maximumByMethod.find(record => record.method === "nodalAverage")).toMatchObject({ value: 202, pointId: "p2", convention: "nodalAverage" });
    expect(recovery.globalMaximum).toMatchObject({ method: "extrapolated", convention: "extrapolated", value: 204, pointId: "p2" });
    expect(recovery.discontinuityViolations).toHaveLength(1);
    expect(recovery.discontinuityViolations[0]).toMatchObject({ pointId: "p4", materials: ["steel", "aluminum"], nodalAverage: 81 });
    expect(report.formula).toMatch(/mixed-material nodal average is excluded/);
    expect(report.assumptions.join(" ")).toMatch(/nodalAverageMaterials/);
  });

  it("flags a growing re-entrant-corner peak when remote stress is stable while path stress converges", () => {
    const report = auditStressRecovery({
      quantity: "von Mises", unit: "MPa",
      pathStudy: {
        geometry: { kind: "reentrant-corner", note: "sharp notch" },
        distanceFromConcentration: 0.5,
        levels: [
          { id: "coarse", meshSize: 4, peakStress: 200, remoteStress: 100, pathStress: 149, peakConvention: "nodalAverage", pathConvention: "extrapolated" },
          { id: "fine", meshSize: 1, peakStress: 800, remoteStress: 100, pathStress: 150.5, peakConvention: "nodalAverage", pathConvention: "extrapolated" },
          { id: "medium", meshSize: 2, peakStress: 400, remoteStress: 100, pathStress: 150, peakConvention: "nodalAverage", pathConvention: "extrapolated" },
        ],
      },
    });
    const study = report.pathStudy!;
    expect(study.levels.map(level => level.id)).toEqual(["fine", "medium", "coarse"]);
    expect(study.levels.map(level => level.stressConcentrationFactor)).toEqual([8, 4, 2]);
    expect(study.reportedMaximum).toEqual({ levelId: "fine", value: 800, meshSize: 1, convention: "nodalAverage" });
    expect(study.remoteStress).toMatchObject({ valuesCoarseToFine: [100, 100, 100], relativeVariationPercent: 0, stabilized: true, tolerancePercent: 1 });
    expect(study.peakStress).toMatchObject({
      valuesCoarseToFine: [200, 400, 800], monotonicIncreasing: true,
      finestRelativeGrowthPercent: 100, overallGrowthPercent: 300,
      growthExceedsTolerance: true, peakGrowing: true, growingPeakFlagged: true, tolerancePercent: 5,
    });
    expect(study.pathStress).toMatchObject({
      available: true, valuesCoarseToFine: [149, 150, 150.5], mean: 149.833333333,
      relativeSpreadPercent: expect.closeTo((1.5 / 149.833333333) * 100, 6),
      finestRelativeChangePercent: expect.closeTo((0.5 / 150) * 100, 8),
      converged: true, tolerancePercent: 2,
    });
    expect(study.singularityAssessment).toBe("consistent-with-singularity");
    expect(study.singularityLikely).toBe(true);
    expect(study.findings.join(" ")).toMatch(/Peak stress grows by 100% on the finest refinement/);
    expect(study.findings.join(" ")).toMatch(/consistent with a stress singularity/);
    expect(report.findings.join(" ")).toMatch(/mesh-sensitive/);
  });

  it("treats a converging circular-hole peak with a reference Kt as finite concentration", () => {
    const report = auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" },
        distanceFromConcentration: 1.5,
        referenceStressConcentrationFactor: 3,
        referenceKtTolerancePercent: 10,
        levels: [
          { id: "m1", meshSize: 4, peakStress: 250, remoteStress: 100, pathStress: 160, peakConvention: "nodalAverage" },
          { id: "m2", meshSize: 2, peakStress: 280, remoteStress: 100, pathStress: 155, peakConvention: "nodalAverage" },
          { id: "m3", meshSize: 1, peakStress: 290, remoteStress: 100, pathStress: 152, peakConvention: "extrapolated" },
        ],
      },
    });
    const study = report.pathStudy!;
    expect(study.peakStress).toMatchObject({
      monotonicIncreasing: true, finestRelativeGrowthPercent: expect.closeTo((10 / 280) * 100, 8),
      growthExceedsTolerance: false, peakGrowing: false, growingPeakFlagged: false,
    });
    expect(study.singularityAssessment).toBe("consistent-with-finite-concentration");
    expect(study.singularityLikely).toBe(false);
    expect(study.pathStress).toMatchObject({ available: true, converged: true, finestRelativeChangePercent: expect.closeTo((-3 / 155) * 100, 8) });
    expect(study.referenceComparison).toMatchObject({
      referenceKt: 3, finestKt: 2.9,
      relativeErrorPercent: expect.closeTo((0.1 / 3) * 100, 8),
      tolerancePercent: 10, consistent: true,
    });
    expect(study.findings.join(" ")).toMatch(/Peak recovery conventions differ across refinement levels \((nodalAverage, extrapolated|extrapolated, nodalAverage)\)/);
    expect(study.findings.join(" ")).not.toMatch(/Peak stress grows/);
  });

  it("flags unexpected growth for a circular hole and withholds the flag when remote stress is not stabilized", () => {
    const growingHole = auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        referenceStressConcentrationFactor: 3,
        levels: [
          { id: "a", meshSize: 4, peakStress: 200, remoteStress: 100, pathStress: 150 },
          { id: "b", meshSize: 2, peakStress: 300, remoteStress: 100, pathStress: 150 },
          { id: "c", meshSize: 1, peakStress: 500, remoteStress: 100, pathStress: 150 },
        ],
      },
    });
    expect(growingHole.pathStudy!.peakStress).toMatchObject({ peakGrowing: true, growingPeakFlagged: true });
    expect(growingHole.pathStudy!.singularityAssessment).toBe("unexpected-growth-for-smooth-geometry");
    expect(growingHole.pathStudy!.singularityLikely).toBe(false);
    expect(growingHole.pathStudy!.findings.join(" ")).toMatch(/smooth circular hole should converge/);
    expect(growingHole.pathStudy!.findings.join(" ")).toMatch(/differs from reference 3 by 66\.6666666667%/);

    const unstableRemote = auditStressRecovery({
      pathStudy: {
        geometry: { kind: "reentrant-corner" }, distanceFromConcentration: 0.5,
        levels: [
          { id: "a", meshSize: 4, peakStress: 200, remoteStress: 100, pathStress: 150 },
          { id: "b", meshSize: 2, peakStress: 400, remoteStress: 110, pathStress: 150 },
          { id: "c", meshSize: 1, peakStress: 800, remoteStress: 130, pathStress: 150 },
        ],
      },
    });
    const study = unstableRemote.pathStudy!;
    expect(study.remoteStress.stabilized).toBe(false);
    expect(study.remoteStress.relativeVariationPercent).toBeGreaterThan(1);
    expect(study.peakStress).toMatchObject({ peakGrowing: true, growingPeakFlagged: false });
    expect(study.peakStress.reason).toMatch(/Remote stress varies/);
    expect(study.singularityAssessment).toBe("inconclusive");
    expect(study.singularityLikely).toBeNull();
    expect(study.findings.join(" ")).toMatch(/remote stress has not stabilized/);
  });

  it("withholds path convergence for missing values and flags a non-converged fixed-distance path", () => {
    const missing = auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [
          { id: "a", meshSize: 2, peakStress: 250, remoteStress: 100, pathStress: 150 },
          { id: "b", meshSize: 1, peakStress: 290, remoteStress: 100, pathStress: null },
        ],
      },
    });
    expect(missing.pathStudy!.pathStress).toMatchObject({
      available: false, valuesCoarseToFine: null, missingLevelIds: ["b"], converged: null,
      reason: expect.stringMatching(/Path stress is missing at level\(s\) b/),
    });
    expect(missing.pathStudy!.findings.join(" ")).toMatch(/Path stress is missing/);

    const nonConverged = auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [
          { id: "a", meshSize: 4, peakStress: 250, remoteStress: 100, pathStress: 150 },
          { id: "b", meshSize: 2, peakStress: 280, remoteStress: 100, pathStress: 151 },
          { id: "c", meshSize: 1, peakStress: 290, remoteStress: 100, pathStress: 160 },
        ],
      },
    });
    expect(nonConverged.pathStudy!.pathStress).toMatchObject({
      available: true, converged: false,
      finestRelativeChangePercent: expect.closeTo((9 / 151) * 100, 8),
    });
    expect(nonConverged.pathStudy!.findings.join(" ")).toMatch(/Path stress at 1 units from the concentration changes by/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: StressRecoveryOptions = {
      recovery: { points: [{ material: "steel", integrationPoint: 10, extrapolated: 11 }] },
    };
    expect(() => auditStressRecovery({})).toThrow(/recovery points and\/or a pathStudy/);
    expect(() => auditStressRecovery({ recovery: { points: [] } })).toThrow(/at least one point/);
    expect(() => auditStressRecovery({ recovery: { points: [{ id: "x" }] } })).toThrow(/at least one of integrationPoint/);
    expect(() => auditStressRecovery({
      recovery: { points: [{ id: "x", integrationPoint: 1 }, { id: "x", extrapolated: 2 }] },
    })).toThrow(/Duplicate recovery point id/);
    expect(() => auditStressRecovery({
      recovery: { points: [{ integrationPoint: 1 }], recoveryTolerancePercent: -1 },
    })).toThrow(/recoveryTolerancePercent/);
    expect(() => auditStressRecovery({
      recovery: { points: [{ integrationPoint: 1, nodalAverageMaterials: [""] }] },
    })).toThrow(/nodalAverageMaterials/);
    expect(() => auditStressRecovery({
      pathStudy: { geometry: { kind: "circle" as never }, distanceFromConcentration: 1, levels: [] },
    })).toThrow(/geometry\.kind/);
    expect(() => auditStressRecovery({
      pathStudy: { geometry: { kind: "circular-hole" }, distanceFromConcentration: 0, levels: [] },
    })).toThrow(/distanceFromConcentration/);
    expect(() => auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [{ id: "a", meshSize: 1, peakStress: 1, remoteStress: 1 }],
      },
    })).toThrow(/at least two refinement levels/);
    expect(() => auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [
          { id: "a", meshSize: 1, peakStress: 1, remoteStress: 0 },
          { id: "b", meshSize: 2, peakStress: 1, remoteStress: 1 },
        ],
      },
    })).toThrow(/remoteStress/);
    expect(() => auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [
          { id: "a", meshSize: 1, peakStress: 1, remoteStress: 1, peakConvention: "bad" as never },
          { id: "b", meshSize: 2, peakStress: 1, remoteStress: 1 },
        ],
      },
    })).toThrow(/peakConvention/);
    expect(() => auditStressRecovery({
      pathStudy: {
        geometry: { kind: "circular-hole" }, distanceFromConcentration: 1,
        levels: [
          { id: "a", meshSize: 1, peakStress: 1, remoteStress: 1 },
          { id: "b", meshSize: 2, peakStress: 1, remoteStress: 1 },
        ],
        remoteStabilizationTolerancePercent: -1,
      },
    })).toThrow(/remoteStabilizationTolerancePercent/);

    const tool = stressRecoveryTool();
    expect(tool.name).toBe("app__run_stress_recovery");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { recovery: { globalMaximum: { convention: string } } };
    expect(result.recovery.globalMaximum.convention).toBe("extrapolated");
  });
});
