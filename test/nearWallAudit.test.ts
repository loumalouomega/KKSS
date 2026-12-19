import { describe, expect, it } from "vitest";
import {
  auditNearWall,
  nearWallAuditTool,
  type NearWallAuditOptions,
} from "../app/main/services/workflows/nearWallAudit";

const water = { density: 1000, dynamicViscosity: 0.001 }; // nu = 1e-6 m^2/s

describe("near-wall resolution and turbulence audit", () => {
  it("classifies a channel with two first-layer heights and compares successive meshes", () => {
    const report = auditNearWall({
      fluid: water,
      treatment: "low-re",
      meshes: [
        { id: "fine-wall", name: "fine wall", samples: [{ patch: "wall", area: 1, wallDistance: 0.00005, wallShearPa: 0.1 }] },
        { id: "coarse-wall", name: "coarse wall", samples: [{ patch: "wall", area: 1, wallDistance: 0.001, wallShearPa: 0.1 }] },
      ],
    });
    expect(report.fluid).toMatchObject({ densityKgPerM3: 1000, dynamicViscosityPaS: 0.001, kinematicViscosityM2PerS: 1e-6 });
    expect(report.treatmentRange).toEqual({ min: 0, max: 1 });
    const fine = report.meshes[0];
    const coarse = report.meshes[1];
    expect(fine.samples[0]).toMatchObject({
      yPlus: 0.5, yPlusSource: "wallShear", frictionVelocityMPerS: 0.01, frictionVelocitySource: "wallShear",
      nearSeparation: false, classification: "in", treatmentClassification: "in",
    });
    expect(coarse.samples[0]).toMatchObject({ yPlus: 10, classification: "above", treatmentClassification: "above" });
    expect(fine.patches[0]).toMatchObject({
      patch: "wall", totalArea: 1, classifiedArea: 1, unresolvedArea: 0,
      inRangeFraction: 1, belowFraction: 0, aboveFraction: 0, outsideFraction: 0,
      areaWeightedMeanYPlus: 0.5, areaWeightedMedianYPlus: 0.5, minYPlus: 0.5, maxYPlus: 0.5,
      treatmentInRangeFraction: 1, treatmentOutsideFraction: 0,
      range: { min: 0, max: 1, source: "treatment" },
    });
    expect(fine.patches[0].sizing).toMatchObject({
      targetYPlus: 0.5, suggestedWallDistanceM: 0.00005, basisAreaFraction: 1,
    });
    expect(fine.patches[0].sizing!.basis).toMatch(/not a pre-solve prediction/);
    expect(fine.patches[0].findings).toEqual([]);
    expect(coarse.patches[0]).toMatchObject({
      outsideFraction: 1, aboveFraction: 1, inRangeFraction: 0, treatmentInRangeFraction: 0,
      areaWeightedMeanYPlus: 10,
    });
    expect(coarse.findings.join(" ")).toMatch(/out-of-range y\+ area is 100%/);
    expect(report.comparisons).toHaveLength(1);
    const comparison = report.comparisons[0];
    expect(comparison).toMatchObject({
      from: "fine-wall", to: "coarse-wall", status: "worsened", patchSetChanged: false,
      outsideFractionDelta: 1, meanYPlusRatio: 20, unresolvedFractionDelta: 0,
      treatmentInRangeFractionDelta: -1,
    });
    expect(comparison.patches[0]).toMatchObject({ patch: "wall", status: "worsened", fromOutsideFraction: 0, toOutsideFraction: 1, outsideFractionDelta: 1 });
    expect(comparison.findings.join(" ")).toMatch(/worsens outside-range area fraction by 100%/);
    expect(report.formula).toMatch(/u_tau/);
    expect(report.assumptions.join(" ")).toMatch(/not pre-solve predictions/);
  });

  it("handles treatment ranges, user ranges, patch ranges and inclusive bounds", () => {
    const samples = [
      { patch: "p1", area: 1, wallDistance: 0.001, frictionVelocity: 0.01 }, // y+ = 10
      { patch: "p1", area: 1, wallDistance: 0.001, yPlus: 400 }, // y+ = 400
      { patch: "p2", area: 2, wallDistance: 0.001, yPlus: 100 }, // y+ = 100
    ];
    const wallFunction = auditNearWall({ fluid: water, treatment: "wall-function", meshes: [{ samples }] });
    const mesh = wallFunction.meshes[0];
    expect(mesh.treatmentRange).toEqual({ min: 30, max: 300 });
    const p1 = mesh.patches.find(patch => patch.patch === "p1")!;
    expect(p1).toMatchObject({
      totalArea: 2, belowArea: 1, aboveArea: 1, inRangeArea: 0,
      belowFraction: 0.5, aboveFraction: 0.5, outsideFraction: 1,
      treatmentInRangeFraction: 0,
    });
    // Both p1 samples are out of 30–300: y+=10 below, y+=400 above; p2 y+=100 in.
    expect(mesh.treatmentInRangeFraction).toBeCloseTo(2 / 4, 12);
    const p2 = mesh.patches.find(patch => patch.patch === "p2")!;
    expect(p2).toMatchObject({ inRangeFraction: 1, treatmentInRangeFraction: 1, areaWeightedMeanYPlus: 100 });
    expect(mesh.samples.find(sample => sample.yPlus === 10)).toMatchObject({ yPlusSource: "frictionVelocity", frictionVelocitySource: "supplied", classification: "below" });
    expect(mesh.samples.find(sample => sample.yPlus === 400)).toMatchObject({ yPlusSource: "supplied", frictionVelocitySource: "derivedFromYPlus", classification: "above" });

    const custom = auditNearWall({
      fluid: water, treatment: "wall-function",
      yPlusRange: { min: 5, max: 15 },
      patchRanges: [{ patch: "p2", min: 90, max: 110 }],
      targetYPlus: 10,
      meshes: [{ samples }],
    });
    const customMesh = custom.meshes[0];
    const customP1 = customMesh.patches.find(patch => patch.patch === "p1")!;
    expect(customP1.range).toEqual({ min: 5, max: 15, source: "user" });
    expect(customP1).toMatchObject({ belowArea: 0, inRangeArea: 1, aboveArea: 1, belowFraction: 0, inRangeFraction: 0.5, aboveFraction: 0.5, outsideFraction: 0.5 });
    const customP2 = customMesh.patches.find(patch => patch.patch === "p2")!;
    expect(customP2.range).toEqual({ min: 90, max: 110, source: "patch" });
    expect(customP2).toMatchObject({ inRangeFraction: 1, outsideFraction: 0 });
    expect(customP2.sizing!.targetYPlus).toBe(10);
    expect(customMesh.treatmentInRangeFraction).toBeCloseTo(2 / 4, 12);
  });

  it("reports missing wall shear as unresolved and near-separation regions conditionally", () => {
    const report = auditNearWall({
      fluid: water, treatment: "wall-function",
      meshes: [{
        id: "mixed",
        samples: [
          { patch: "wall", area: 2, wallDistance: 0.001 }, // missing wall shear
          { patch: "wall", area: 1, wallDistance: 0.001, wallShearPa: 0.1 }, // y+ = 10, sizing basis
          { patch: "wall", area: 1, wallDistance: 0.001, wallShearPa: 0 }, // y+ = 0, zero shear -> near separation
          { patch: "other", area: 1, wallShearPa: 0.1 }, // missing wallDistance
          { patch: "nose", area: 1, wallDistance: 0.001 }, // missing shear and no wall-distance basis
        ],
      }],
    });
    const mesh = report.meshes[0];
    expect(mesh.totalArea).toBe(6);
    expect(mesh.unresolvedArea).toBe(4);
    expect(mesh.unresolvedFraction).toBeCloseTo(4 / 6, 12);
    expect(mesh.missingShearArea).toBe(4);
    expect(mesh.missingShearPatches).toEqual(["nose", "other", "wall"]);
    expect(mesh.samples[0]).toMatchObject({
      classification: "unresolved", yPlus: null, yPlusSource: "unavailable",
      unavailableReason: expect.stringMatching(/missing wall shear/),
    });
    expect(mesh.samples[1]).toMatchObject({ yPlus: 10, nearSeparation: false, classification: "below" });
    expect(mesh.samples[2]).toMatchObject({ yPlus: 0, nearSeparation: true, classification: "below" });
    expect(mesh.samples[3]).toMatchObject({
      classification: "unresolved", yPlus: null, nearSeparation: false,
      unavailableReason: expect.stringMatching(/wallDistance is missing/),
    });
    expect(mesh.nearSeparationArea).toBe(1);
    expect(mesh.nearSeparationFraction).toBeCloseTo(1 / 6, 12);
    expect(mesh.patches.find(patch => patch.patch === "wall")!.sizingUnavailableReason).toBeUndefined();
    expect(mesh.patches.find(patch => patch.patch === "wall")!.sizing!.basisAreaFraction).toBeCloseTo(1 / 4, 12);
    expect(mesh.patches.find(patch => patch.patch === "other")!.sizing).not.toBeNull();
    expect(mesh.patches.find(patch => patch.patch === "nose")!.sizingUnavailableReason).toMatch(/No positive measured friction velocity/);
    expect(mesh.findings.join(" ")).toMatch(/unresolved wall area/);
    expect(mesh.findings.join(" ")).toMatch(/near-separation regions cover 16\.6666666667% of wall area/);
    expect(mesh.findings.join(" ")).toMatch(/log-law wall-function assumptions may be unreliable/);
    expect(mesh.findings.join(" ")).toMatch(/sizing suggestion uses measured friction velocity on 25% of patch area/);
  });

  it("compares patch sets, unchanged results and incomparable meshes", () => {
    const base = { fluid: water, treatment: "wall-function" as const };
    const unchanged = auditNearWall({
      ...base,
      meshes: [
        { id: "m1", samples: [{ patch: "wall", area: 1, wallDistance: 0.001, yPlus: 100 }] },
        { id: "m2", samples: [{ patch: "wall", area: 1, wallDistance: 0.001, yPlus: 100 }] },
      ],
    });
    expect(unchanged.comparisons[0]).toMatchObject({ status: "unchanged", outsideFractionDelta: 0, meanYPlusRatio: 1 });
    expect(unchanged.comparisons[0].patches[0]).toMatchObject({ status: "unchanged", outsideFractionDelta: 0 });

    const changed = auditNearWall({
      ...base,
      meshes: [
        { id: "m1", samples: [{ patch: "wall-a", area: 1, wallDistance: 0.001, yPlus: 100 }] },
        { id: "m2", samples: [{ patch: "wall-b", area: 1, wallDistance: 0.001, yPlus: 100 }] },
      ],
    });
    expect(changed.comparisons[0]).toMatchObject({
      status: "incomparable", patchSetChanged: true, addedPatches: ["wall-b"], removedPatches: ["wall-a"],
      reason: expect.stringMatching(/no patch names in common/),
    });
    expect(changed.comparisons[0].findings.join(" ")).toMatch(/added wall-b; removed wall-a/);

    const unresolvedOnly = auditNearWall({
      ...base,
      meshes: [
        { id: "m1", samples: [{ patch: "wall", area: 1, wallDistance: 0.001, yPlus: 100 }] },
        { id: "m2", samples: [{ patch: "wall", area: 1, wallDistance: 0.001 }] },
      ],
    });
    expect(unresolvedOnly.comparisons[0].status).toBe("incomparable");
    expect(unresolvedOnly.comparisons[0].reason).toMatch(/no classified y\+ area/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: NearWallAuditOptions = {
      fluid: water, treatment: "wall-function",
      meshes: [{ id: "m", samples: [{ patch: "wall", area: 1, wallDistance: 0.001, yPlus: 100 }] }],
    };
    expect(() => auditNearWall({ ...valid, fluid: { density: 0, dynamicViscosity: 0.001 } })).toThrow(/density/);
    expect(() => auditNearWall({ ...valid, fluid: { density: 1000, dynamicViscosity: 0 } })).toThrow(/dynamicViscosity/);
    expect(() => auditNearWall({ ...valid, treatment: "automatic" as never })).toThrow(/treatment/);
    expect(() => auditNearWall({ ...valid, meshes: [] })).toThrow(/at least one mesh/);
    expect(() => auditNearWall({
      ...valid,
      meshes: [
        { id: "m", samples: [{ patch: "w", area: 1, yPlus: 1 }] },
        { id: "m", samples: [{ patch: "w", area: 1, yPlus: 1 }] },
      ],
    })).toThrow(/Duplicate mesh id/);
    expect(() => auditNearWall({ ...valid, meshes: [{ id: "m", samples: [] }] })).toThrow(/samples/);
    expect(() => auditNearWall({
      ...valid, meshes: [{ samples: [{ patch: "w", area: 0, yPlus: 1 }] }],
    })).toThrow(/area/);
    expect(() => auditNearWall({
      ...valid, meshes: [{ samples: [{ patch: "w", area: 1, wallDistance: -1 }] }],
    })).toThrow(/wallDistance/);
    expect(() => auditNearWall({
      ...valid, meshes: [{ samples: [{ patch: "w", area: 1, wallShearPa: -1 }] }],
    })).toThrow(/wallShearPa/);
    expect(() => auditNearWall({
      ...valid, meshes: [{ samples: [{ patch: "w", area: 1, yPlus: -1 }] }],
    })).toThrow(/yPlus/);
    expect(() => auditNearWall({ ...valid, yPlusRange: {} })).toThrow(/at least min or max/);
    expect(() => auditNearWall({ ...valid, yPlusRange: { min: 5, max: 1 } })).toThrow(/less than max/);
    expect(() => auditNearWall({
      ...valid, patchRanges: [{ patch: "a", min: 1, max: 2 }, { patch: "a", min: 1, max: 2 }],
    })).toThrow(/Duplicate patchRanges/);
    expect(() => auditNearWall({ ...valid, targetYPlus: 0 })).toThrow(/targetYPlus/);

    const tool = nearWallAuditTool();
    expect(tool.name).toBe("app__run_near_wall_audit");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { meshes: Array<{ patches: Array<{ inRangeFraction: number }> }> };
    expect(result.meshes[0].patches[0].inRangeFraction).toBe(1);
  });
});
