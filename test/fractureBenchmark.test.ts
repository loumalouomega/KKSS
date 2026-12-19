import { describe, expect, it } from "vitest";
import {
  evaluateFractureBenchmark,
  fractureBenchmarkTool,
  type FractureBenchmarkOptions,
} from "../app/main/services/workflows/fractureBenchmark";

const A = 0.01;
const W = 0.1;
const E = 210e9;
const NU = 0.3;
const STRESS = 100e6;
const ALPHA = A / W;
const Y = 1.12 - 0.231 * ALPHA + 10.55 * ALPHA ** 2 - 21.72 * ALPHA ** 3 + 30.39 * ALPHA ** 4;
const REF_KI = Y * STRESS * Math.sqrt(Math.PI * A);
const REF_G_STRESS = REF_KI ** 2 / E;
const REF_G_STRAIN = REF_KI ** 2 / (E / (1 - NU ** 2));
const r = (value: number): number => Number(value.toPrecision(12));

const baseGeometry = {
  crackLength: A, plateWidth: W, thickness: 0.005, elasticModulus: E,
  poissonRatio: NU, condition: "planeStress" as const, remoteStress: STRESS,
};

describe("fracture mechanics benchmark", () => {
  it("computes the cracked-plate reference, recovers plane-stress KI across contours/refinements and rejects boundary/material contours", () => {
    const options: FractureBenchmarkOptions = {
      spreadTolerancePercent: 2,
      referenceTolerancePercent: 2,
      geometry: baseGeometry,
      refinements: [
        {
          id: "coarse",
          meshSize: 0.004,
          contours: [
            { id: "c1", energyReleaseRate: REF_G_STRESS },
            { id: "c2", energyReleaseRate: REF_G_STRESS * 1.02 },
            { id: "c3", energyReleaseRate: REF_G_STRESS * 5, touchesBoundary: true, boundaries: ["top-boundary", "right-boundary"] },
            { id: "c4", energyReleaseRate: null, touchesMaterialDiscontinuity: true, materialInterfaces: ["steel-aluminium"] },
          ],
        },
        {
          id: "fine",
          meshSize: 0.002,
          contours: [
            { id: "f1", energyReleaseRate: REF_G_STRESS },
            { id: "f2", energyReleaseRate: REF_G_STRESS * 1.005 },
          ],
        },
      ],
    };
    const report = evaluateFractureBenchmark(options);
    expect(report.version).toBe(1);
    expect(report.geometry.alpha).toBeCloseTo(0.1, 12);
    expect(report.geometry.geometryFactor).toBeCloseTo(1.183719, 9);
    expect(report.geometry.referenceStressIntensityFactor).toBeCloseTo(20980872.9994, 3);
    expect(report.geometry.referenceSource).toBe("single-edge-tension");
    expect(report.geometry.effectiveModulus).toBe(210e9);
    expect(report.geometry.referenceEnergyReleaseRate).toBeCloseTo(2096.1763419855, 6);
    expect(report.geometry.thickness).toBe(0.005);
    expect(report.geometry.condition).toBe("planeStress");

    expect(report.totalContourCount).toBe(6);
    expect(report.rejectedContourCount).toBe(2);
    expect(report.rejectedContours).toEqual([
      { refinementId: "coarse", contourId: "c3", reasons: ["Contour intersects other boundary/boundaries: top-boundary, right-boundary."] },
      { refinementId: "coarse", contourId: "c4", reasons: ["Contour energy-release-rate output is missing.", "Contour intersects material discontinuity/interfaces: steel-aluminium."] },
    ]);

    const coarse = report.refinements[0];
    expect(coarse.id).toBe("coarse");
    expect(coarse.meshSize).toBe(0.004);
    expect(coarse.validContourCount).toBe(2);
    expect(coarse.rejectedContourCount).toBe(2);
    expect(coarse.meanEnergyReleaseRate).toBeCloseTo(REF_G_STRESS * 1.01, 6);
    expect(coarse.meanStressIntensityFactor).toBeCloseTo(REF_KI * ((1 + Math.sqrt(1.02)) / 2), 3);
    expect(coarse.minEnergyReleaseRate).toBeCloseTo(REF_G_STRESS, 6);
    expect(coarse.maxEnergyReleaseRate).toBeCloseTo(REF_G_STRESS * 1.02, 6);
    expect(coarse.rangeEnergyReleaseRate).toBeCloseTo(REF_G_STRESS * 0.02, 6);
    expect(coarse.rangePercent).toBeCloseTo((0.02 / 1.01) * 100, 6);
    expect(coarse.meanRelativeErrorPercent).toBeCloseTo(((1 + Math.sqrt(1.02)) / 2 - 1) * 100, 6);
    expect(coarse.spreadAssessable).toBe(true);
    expect(coarse.spreadWithinTolerance).toBe(true);
    expect(coarse.referenceRecovered).toBe(true);
    expect(coarse.contours).toHaveLength(4);
    expect(coarse.contours[0]).toMatchObject({
      id: "c1", index: 0, rawEnergyReleaseRate: REF_G_STRESS, valid: true, rejected: false, reasons: [],
      withinReferenceTolerance: true,
    });
    expect(coarse.contours[0].energyReleaseRate).toBeCloseTo(REF_G_STRESS, 6);
    expect(coarse.contours[0].energyReleaseRatePerCrackAdvance).toBeCloseTo(REF_G_STRESS * 0.005, 6);
    expect(coarse.contours[0].stressIntensityFactor).toBeCloseTo(REF_KI, 3);
    expect(coarse.contours[0].relativeErrorPercent).toBeCloseTo(0, 6);
    expect(coarse.contours[1]).toMatchObject({ id: "c2", valid: true, rejected: false, reasons: [], withinReferenceTolerance: true });
    expect(coarse.contours[1].relativeErrorPercent).toBeCloseTo((Math.sqrt(1.02) - 1) * 100, 6);
    expect(coarse.contours[2]).toEqual({
      id: "c3", index: 2, rawEnergyReleaseRate: REF_G_STRESS * 5, valid: false, rejected: true,
      reasons: ["Contour intersects other boundary/boundaries: top-boundary, right-boundary."],
      energyReleaseRate: null, energyReleaseRatePerCrackAdvance: null, stressIntensityFactor: null,
      relativeErrorPercent: null, absoluteRelativeErrorPercent: null, withinReferenceTolerance: null,
    });
    expect(coarse.contours[3]).toEqual({
      id: "c4", index: 3, rawEnergyReleaseRate: null, valid: false, rejected: true,
      reasons: ["Contour energy-release-rate output is missing.", "Contour intersects material discontinuity/interfaces: steel-aluminium."],
      energyReleaseRate: null, energyReleaseRatePerCrackAdvance: null, stressIntensityFactor: null,
      relativeErrorPercent: null, absoluteRelativeErrorPercent: null, withinReferenceTolerance: null,
    });
    expect(coarse.successiveContourComparisons).toEqual([
      {
        fromContourId: "c1", toContourId: "c2",
        fromEnergyReleaseRate: report.refinements[0].contours[0].energyReleaseRate,
        toEnergyReleaseRate: report.refinements[0].contours[1].energyReleaseRate,
        difference: Number((REF_G_STRESS * 0.02).toPrecision(12)),
        relativeChangePercent: Number((((REF_G_STRESS * 0.02) / (REF_G_STRESS * 1.02)) * 100).toPrecision(12)),
      },
    ]);
    expect(coarse.findings).toContain("Contour c3 rejected: Contour intersects other boundary/boundaries: top-boundary, right-boundary.");
    expect(coarse.findings).toContain("Contour c4 rejected: Contour energy-release-rate output is missing. Contour intersects material discontinuity/interfaces: steel-aluminium.");
    expect(coarse.findings.join(" ")).toMatch(/coarse \(h = 0.004\): 2 usable contour\(s\), 2 rejected; mean G/);

    const fine = report.refinements[1];
    expect(fine.validContourCount).toBe(2);
    expect(fine.meanEnergyReleaseRate).toBeCloseTo(REF_G_STRESS * 1.0025, 6);
    expect(fine.rangePercent).toBeCloseTo((0.005 / 1.0025) * 100, 6);
    expect(fine.spreadWithinTolerance).toBe(true);
    expect(fine.referenceRecovered).toBe(true);
    expect(fine.meanRelativeErrorPercent).toBeCloseTo(((1 + Math.sqrt(1.005)) / 2 - 1) * 100, 6);

    expect(report.refinementTrend).toEqual([
      {
        refinementId: "coarse", meshSize: 0.004, validContourCount: 2, rejectedContourCount: 2,
        meanEnergyReleaseRate: coarse.meanEnergyReleaseRate, meanStressIntensityFactor: coarse.meanStressIntensityFactor,
        meanRelativeErrorPercent: coarse.meanRelativeErrorPercent, rangePercent: coarse.rangePercent,
        spreadWithinTolerance: true, referenceRecovered: true,
      },
      {
        refinementId: "fine", meshSize: 0.002, validContourCount: 2, rejectedContourCount: 0,
        meanEnergyReleaseRate: fine.meanEnergyReleaseRate, meanStressIntensityFactor: fine.meanStressIntensityFactor,
        meanRelativeErrorPercent: fine.meanRelativeErrorPercent, rangePercent: fine.rangePercent,
        spreadWithinTolerance: true, referenceRecovered: true,
      },
    ]);
    expect(report.refinementChanges).toHaveLength(1);
    expect(report.refinementChanges[0]).toMatchObject({
      fromRefinementId: "coarse", toRefinementId: "fine", fromMeshSize: 0.004, toMeshSize: 0.002,
      fromMeanEnergyReleaseRate: coarse.meanEnergyReleaseRate, toMeanEnergyReleaseRate: fine.meanEnergyReleaseRate,
    });
    expect(report.refinementChanges[0].difference).toBeCloseTo(REF_G_STRESS * (1.0025 - 1.01), 6);
    expect(report.refinementChanges[0].relativeChangePercent).toBeCloseTo(-0.7425742574, 5);

    expect(report.convergence).toEqual({
      assessable: true, allRefinementsReferenceRecovered: true, allContourSpreadsWithinTolerance: true,
      finestRefinementId: "fine", finestMeshSize: 0.002,
      finestMeanEnergyReleaseRate: fine.meanEnergyReleaseRate,
      finestMeanStressIntensityFactor: fine.meanStressIntensityFactor,
    });
    expect(report.findings[0]).toMatch(/Single-edge-cracked plate: a = 0.01 m, W = 0.1 m, alpha = 0.1, geometry factor Y = 1.183719/);
    expect(report.findings[1]).toMatch(/Plane condition planeStress: effective modulus E' = 210000000000 Pa \(E\)/);
    expect(report.findings).toContain("2 of 6 contour(s) rejected: coarse/c3, coarse/c4.");
    expect(report.findings.join(" ")).toMatch(/Refinement convergence: 2 level\(s\); all reference recovered = true, all contour spreads within 2% = true/);
    expect(report.findings.join(" ")).toMatch(/Refinement change coarse → fine \(h 0.004 → 0.002\): mean G changed by -0\.742574/);
    expect(report.plotSvg.startsWith("<svg ")).toBe(true);
    expect(report.plotSvg).toContain('aria-label="Fracture contour energy release rate convergence"');
    expect(report.plotSvg).toContain("coarse");
    expect(report.plotSvg).toContain("fine");
    expect(report.plotSvg).toContain("#dc2626");
    expect(report.plotSvg).not.toContain("<script");
    expect(report.formula).toMatch(/K_I = sqrt\(G E'\)/);
    expect(report.assumptions.join(" ")).toMatch(/single-edge-cracked plate in remote tension/);
    expect(report.exclusions.join(" ")).toMatch(/No finite-element solve/);
  });

  it("uses the plane-strain effective modulus and keeps explicit reference stress intensity factors", () => {
    const wrongModulus = evaluateFractureBenchmark({
      referenceTolerancePercent: 2,
      geometry: { ...baseGeometry, condition: "planeStrain" },
      refinements: [{ id: "r", meshSize: 0.003, contours: [{ id: "c1", energyReleaseRate: REF_G_STRESS }, { id: "c2", energyReleaseRate: REF_G_STRESS }] }],
    });
    expect(wrongModulus.geometry.effectiveModulus).toBe(r(E / (1 - NU ** 2)));
    expect(wrongModulus.geometry.referenceEnergyReleaseRate).toBeCloseTo(REF_G_STRAIN, 6);
    expect(wrongModulus.refinements[0].meanRelativeErrorPercent).toBeCloseTo((1 / Math.sqrt(1 - NU ** 2) - 1) * 100, 6);
    expect(wrongModulus.refinements[0].referenceRecovered).toBe(false);
    expect(wrongModulus.refinements[0].referenceRecoveredReason).toMatch(/Mean recovered K_I differs from reference by 4\.8284/);
    expect(wrongModulus.refinements[0].findings.join(" ")).toMatch(/mean K_I .* \(4\.8284\d*% vs reference\)/);

    const strain = evaluateFractureBenchmark({
      referenceTolerancePercent: 2,
      geometry: { ...baseGeometry, condition: "planeStrain" },
      refinements: [{ id: "r", meshSize: 0.003, contours: [{ id: "c1", energyReleaseRate: REF_G_STRAIN }, { id: "c2", energyReleaseRate: REF_G_STRAIN * 1.001 }] }],
    });
    expect(strain.refinements[0].referenceRecovered).toBe(true);
    expect(strain.refinements[0].contours[0].stressIntensityFactor).toBeCloseTo(REF_KI, 3);

    const explicit = evaluateFractureBenchmark({
      referenceTolerancePercent: 5,
      geometry: { ...baseGeometry, referenceStressIntensity: 1e7 },
      refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: (1e7 ** 2) / E }, { energyReleaseRate: (1e7 ** 2) / E }] }],
    });
    expect(explicit.geometry.referenceSource).toBe("explicit");
    expect(explicit.geometry.referenceStressIntensityFactor).toBe(1e7);
    expect(explicit.geometry.referenceEnergyReleaseRate).toBeCloseTo((1e7 ** 2) / E, 7);
    expect(explicit.refinements[0].referenceRecovered).toBe(true);
    expect(explicit.refinements[0].id).toBe("refinement-1");
    expect(explicit.refinements[0].contours[0].id).toBe("contour-1");
    expect(explicit.refinements[0].meanStressIntensityFactor).toBeCloseTo(1e7, 1);
  });

  it("reports failed spread, single-contour spread reasons, rejected-only refinements and convergence limits", () => {
    const single = evaluateFractureBenchmark({
      spreadTolerancePercent: 0.1,
      referenceTolerancePercent: 2,
      geometry: baseGeometry,
      refinements: [
        {
          id: "one",
          meshSize: 0.01,
          contours: [{ id: "only", energyReleaseRate: REF_G_STRESS }, { id: "jump", energyReleaseRate: REF_G_STRESS * 1.1 }],
        },
      ],
    });
    expect(single.refinements[0].spreadWithinTolerance).toBe(false);
    expect(single.refinements[0].rangePercent).toBeCloseTo((0.1 / 1.05) * 100, 6);
    expect(single.refinements[0].findings.join(" ")).toMatch(/contour spread 9\.5238.*% exceeds tolerance 0\.1%/);
    expect(single.convergence).toMatchObject({
      assessable: false, allRefinementsReferenceRecovered: false, allContourSpreadsWithinTolerance: false,
      finestRefinementId: "one", finestMeshSize: 0.01, finestMeanEnergyReleaseRate: single.refinements[0].meanEnergyReleaseRate,
    });
    expect(single.convergence.reason).toBe("At least two refinement levels are required to assess convergence.");
    expect(single.findings.join(" ")).toMatch(/Convergence not assessable: At least two refinement levels are required/);

    const onlyOne = evaluateFractureBenchmark({
      geometry: baseGeometry,
      refinements: [
        { id: "coarse", meshSize: 0.004, contours: [{ id: "a", energyReleaseRate: REF_G_STRESS }] },
        { id: "fine", meshSize: 0.002, contours: [{ id: "b", energyReleaseRate: 0 }, { id: "c", energyReleaseRate: 0 }] },
      ],
    });
    expect(onlyOne.refinements[0].spreadAssessable).toBe(false);
    expect(onlyOne.refinements[0].spreadWithinTolerance).toBe(false);
    expect(onlyOne.refinements[0].spreadReason).toBe("At least two usable contours are required to assess contour spread.");
    expect(onlyOne.refinements[0].findings.join(" ")).toMatch(/only 1 usable contour; at least two are required to assess contour spread/);
    expect(onlyOne.refinements[1].spreadAssessable).toBe(true);
    expect(onlyOne.refinements[1].rangePercent).toBeNull();
    expect(onlyOne.refinements[1].spreadWithinTolerance).toBe(false);
    expect(onlyOne.refinements[1].successiveContourComparisons[0]).toMatchObject({
      fromContourId: "b", toContourId: "c", difference: 0, relativeChangePercent: null,
      reason: "Both energy release rates are near zero; relative change is undefined.",
    });
    expect(onlyOne.refinements[1].referenceRecovered).toBe(false);
    expect(onlyOne.convergence.assessable).toBe(true);

    const allRejected = evaluateFractureBenchmark({
      geometry: baseGeometry,
      refinements: [
        { id: "r", meshSize: 0.003, contours: [{ id: "a", touchesMaterialDiscontinuity: true }, { id: "b", touchesBoundary: true }] },
      ],
    });
    expect(allRejected.refinements[0].validContourCount).toBe(0);
    expect(allRejected.refinements[0].meanEnergyReleaseRate).toBeNull();
    expect(allRejected.refinements[0].spreadReason).toBe("No usable contours; contour spread and reference recovery are unavailable.");
    expect(allRejected.refinements[0].referenceRecovered).toBe(false);
    expect(allRejected.refinements[0].referenceRecoveredReason).toBe("No usable contour recovery is available; all contours were rejected or missing output.");
    expect(allRejected.refinements[0].findings.join(" ")).toMatch(/Contour a rejected: Contour energy-release-rate output is missing\. Contour intersects a material discontinuity\./);
    expect(allRejected.refinements[0].findings.join(" ")).toMatch(/Contour b rejected: Contour energy-release-rate output is missing\. Contour intersects another boundary\./);
    expect(allRejected.rejectedContours).toEqual([
      { refinementId: "r", contourId: "a", reasons: ["Contour energy-release-rate output is missing.", "Contour intersects a material discontinuity."] },
      { refinementId: "r", contourId: "b", reasons: ["Contour energy-release-rate output is missing.", "Contour intersects another boundary."] },
    ]);
    expect(allRejected.convergence.assessable).toBe(false);
    expect(allRejected.convergence.reason).toBe("No usable contours were supplied; convergence is unavailable.");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: FractureBenchmarkOptions = {
      geometry: baseGeometry,
      refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: REF_G_STRESS }, { energyReleaseRate: REF_G_STRESS }] }],
    };
    expect(() => evaluateFractureBenchmark(null as never)).toThrow(/must be an object/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: null as never })).toThrow(/geometry must be an object/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, crackLength: 0 } })).toThrow(/crackLength must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, plateWidth: -1 } })).toThrow(/plateWidth must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, thickness: 0 } })).toThrow(/thickness must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, elasticModulus: 0 } })).toThrow(/elasticModulus must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, remoteStress: 0 } })).toThrow(/remoteStress must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, poissonRatio: 0.5 } })).toThrow(/poissonRatio must satisfy/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, poissonRatio: -0.1 } })).toThrow(/poissonRatio must satisfy/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, condition: "unknown" as never } })).toThrow(/condition must be/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, referenceStressIntensity: 0 } })).toThrow(/referenceStressIntensity must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, geometry: { ...baseGeometry, crackLength: 0.07 } })).toThrow(/0 < a\/W <= 0.6/);
    expect(() => evaluateFractureBenchmark({ ...valid, spreadTolerancePercent: -1 })).toThrow(/spreadTolerancePercent/);
    expect(() => evaluateFractureBenchmark({ ...valid, referenceTolerancePercent: -1 })).toThrow(/referenceTolerancePercent/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [] })).toThrow(/at least one refinement/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0, contours: [] }] })).toThrow(/meshSize must be a positive/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [] }] })).toThrow(/at least one contour/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ id: "r", meshSize: 0.003, contours: [{ energyReleaseRate: 1 }] }, { id: "r", meshSize: 0.002, contours: [{ energyReleaseRate: 1 }] }] })).toThrow(/Duplicate refinement id/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: 1 }] }, { meshSize: 0.003, contours: [{ energyReleaseRate: 1 }] }] })).toThrow(/repeats meshSize/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ id: "c", energyReleaseRate: 1 }, { id: "c", energyReleaseRate: 1 }] }] })).toThrow(/contours repeats id/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: Number.NaN }] }] })).toThrow(/energyReleaseRate must be a finite number or null/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: -1 }] }] })).toThrow(/energyReleaseRate must be non-negative/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: 1, touchesBoundary: "yes" as never }] }] })).toThrow(/touchesBoundary must be a boolean/);
    expect(() => evaluateFractureBenchmark({ ...valid, refinements: [{ meshSize: 0.003, contours: [{ energyReleaseRate: 1, boundaries: ["a", "a"] }] }] })).toThrow(/boundaries repeats a value/);

    const tool = fractureBenchmarkTool();
    expect(tool.name).toBe("app__run_fracture_benchmark");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { refinements: Array<{ meshSize: number }>; totalContourCount: number };
    expect(output.refinements[0].meshSize).toBe(0.003);
    expect(output.totalContourCount).toBe(2);
  });
});
