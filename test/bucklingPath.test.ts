import { describe, expect, it } from "vitest";
import {
  bucklingPathTool,
  evaluateBucklingPaths,
  type BucklingPathOptions,
} from "../app/main/services/workflows/bucklingPath";

const eulerLoad = (Math.PI * Math.PI * 1000 * 2) / (2 * 2);

describe("buckling and post-buckling paths", () => {
  it("recovers the Euler pinned-column load across refinements and separates it from linearized factors", () => {
    const referenceLoad = 1000;
    const base = eulerLoad / referenceLoad;
    const report = evaluateBucklingPaths({
      referenceLoad,
      eulerTolerancePercent: 5,
      linearized: {
        euler: { elasticModulus: 1000, secondMomentArea: 2, length: 2 },
        levels: [
          { meshSize: 0.1, criticalLoadFactors: [base * 1.04, base * 2.3], label: "fine" },
          { meshSize: 0.4, criticalLoadFactors: [base * 1.16, base * 4.1], label: "coarse" },
          { meshSize: 0.2, criticalLoadFactors: [base * 1.08, base * 3.2], label: "medium" },
        ],
      },
    });
    expect(report.referenceLoad).toBe(1000);
    expect(report.settings).toEqual({ eulerTolerancePercent: 5 });
    expect(report.linearized).not.toBeNull();
    const linearized = report.linearized!;
    expect(linearized.euler).toMatchObject({
      elasticModulus: 1000, secondMomentArea: 2, length: 2,
      criticalLoad: expect.closeTo(eulerLoad, 8),
      formula: "P_E = π² E I / L² (pinned-pinned Euler column)",
    });
    expect(linearized.levels.map(level => level.meshSize)).toEqual([0.4, 0.2, 0.1]);
    expect(linearized.levels.map(level => level.label)).toEqual(["coarse", "medium", "fine"]);
    expect(linearized.levels.map(level => level.levelIndex)).toEqual([1, 2, 0]);
    expect(linearized.levels[0].lowestCriticalLoadFactor).toBeCloseTo(base * 1.16, 12);
    expect(linearized.levels[0].criticalLoadFactors).toHaveLength(2);
    expect(linearized.levels[0].errorPercent).toBeCloseTo(16, 6);
    expect(linearized.levels[1].errorPercent).toBeCloseTo(8, 6);
    expect(linearized.levels[2].errorPercent).toBeCloseTo(4, 6);
    expect(linearized.levels[0].observedErrorRate).toBeNull();
    expect(linearized.levels[1].observedErrorRate).toBeCloseTo(1, 6);
    expect(linearized.levels[2].observedErrorRate).toBeCloseTo(1, 6);
    expect(linearized.finestErrorPercent).toBeCloseTo(4, 6);
    expect(linearized.eulerRecovered).toBe(true);
    expect(report.findings.join(" ")).toMatch(/Linearized Euler reference: pinned-column load π²EI\/L² =/);
    expect(report.findings.join(" ")).toMatch(/Linearized critical load at the finest level \(h = 0\.1\): factor .* × reference load 1000 = .*; error .*% vs Euler \(tolerance 5%\) \(recovered\)\./);
    expect(report.formula).toMatch(/P_E = π² E I \/ L²/);
    expect(report.assumptions.join(" ")).toMatch(/caller-supplied measurements/);

    const missed = evaluateBucklingPaths({
      referenceLoad,
      eulerTolerancePercent: 1,
      linearized: {
        euler: { elasticModulus: 1000, secondMomentArea: 2, length: 2 },
        levels: [{ meshSize: 0.2, criticalLoadFactors: [base] }, { meshSize: 0.1, criticalLoadFactors: [base * 1.02] }],
      },
    });
    expect(missed.linearized!.eulerRecovered).toBe(false);
    expect(missed.findings.join(" ")).toMatch(/Euler load was not recovered within 1% at the finest supplied level/);
  });

  it("scales the imperfection in physical units, compares both signs and detects limit-point traversal", () => {
    const report = evaluateBucklingPaths({
      referenceLoad: 100,
      imperfection: {
        selectedMode: "first-bending", amplitude: 0.5, unit: "mm",
        shape: [{ location: "mid", value: 2 }, { location: "quarter", value: -1 }],
      },
      paths: [
        {
          id: "pos", branch: "positive-bending", imperfectionSign: 1,
          continuation: { method: "arc-length", stepSize: 0.5, maxIterations: 50 },
          points: [
            { step: 1, displacement: 0, load: 0 },
            { step: 2, displacement: 0.2, load: 4 },
            { step: 3, displacement: 0.4, load: 8 },
            { step: 4, displacement: 0.8, load: 12 },
            { step: 5, displacement: 1.2, load: 9 },
            { step: 6, displacement: 1.5, load: 6, converged: false },
          ],
        },
        {
          id: "neg", branch: "negative-bending", imperfectionSign: -1,
          continuation: { method: "arc-length", stepSize: 0.5 },
          points: [
            { step: 1, displacement: 0, load: 0 },
            { step: 2, displacement: 0.3, load: 5 },
            { step: 3, displacement: 0.9, load: 9.8 },
            { step: 4, displacement: 1.3, load: 7 },
          ],
        },
        {
          id: "perfect", branch: "perfect", imperfectionSign: 0,
          continuation: { method: "load-control", stepSize: 0.25 },
          points: [
            { step: 1, displacement: 0, load: 0 },
            { step: 2, displacement: 0.4, load: 6 },
            { step: 3, displacement: 0.8, load: 10 },
            { step: 4, displacement: 0.9, load: 10.5 },
            { step: 5, displacement: 1.1, load: 8 },
          ],
        },
      ],
    });
    expect(report.imperfection).toEqual({
      selectedMode: "first-bending", amplitude: 0.5, unit: "mm",
      shapeMaxAbs: 2, scaleFactor: 0.25,
      scaledValues: [{ location: "mid", value: 0.5 }, { location: "quarter", value: -0.25 }],
      positiveAmplitude: 0.5, negativeAmplitude: -0.5,
    });
    expect(report.findings.join(" ")).toMatch(/Imperfection "first-bending": shape max \|value\| 2 scaled by 0.25 to physical amplitude 0\.5 mm; positive\/negative signs 0\.5 \/ -0\.5/);

    const [positive, negative, perfect] = report.branches;
    expect(positive).toMatchObject({
      id: "pos", branch: "positive-bending", imperfectionSign: 1,
      appliedImperfectionAmplitude: 0.5,
      continuation: { method: "arc-length", supported: true, stepSize: 0.5, maxIterations: 50 },
      pointCount: 6, convergedCount: 5, nonConvergedCount: 1,
      maxLoadPoint: { convergedIndex: 3, pointIndex: 3, step: 4, displacement: 0.8, load: 12 },
      limitPoint: { convergedIndex: 3, pointIndex: 3, step: 4, displacement: 0.8, load: 12, type: "maximum" },
      limitPointPassed: true,
      postLimitPoint: { pointCount: 1, minLoad: 9, maxLoad: 9, lastLoad: 9, lastDisplacement: 1.2 },
      branchStatus: "passed-limit-point",
      maxDisplacement: 1.2, minDisplacement: 0, lastLoad: 9,
    });
    expect(positive.limitPoints).toHaveLength(1);
    expect(positive.findings.join(" ")).toMatch(/reached a load maximum limit point of 12 at displacement 0\.8 \(step 4\) and continued through it/);
    expect(positive.findings.join(" ")).toMatch(/1 non-converged point\(s\) excluded/);
    expect(positive.findings.join(" ")).toMatch(/continuation method "arc-length" is a supported arc-length method/);
    expect(positive.findings.join(" ")).toMatch(/applied imperfection sign 1 gives scaled physical amplitude 0\.5 mm/);

    expect(negative).toMatchObject({
      id: "neg", imperfectionSign: -1, appliedImperfectionAmplitude: -0.5,
      continuation: { method: "arc-length", supported: true, stepSize: 0.5, maxIterations: null },
      maxLoadPoint: { convergedIndex: 2, pointIndex: 2, step: 3, displacement: 0.9, load: 9.8 },
      limitPoint: { load: 9.8, displacement: 0.9, type: "maximum", step: 3 },
      limitPointPassed: true, branchStatus: "passed-limit-point",
      lastLoad: 7, maxDisplacement: 1.3, minDisplacement: 0,
    });
    expect(negative.findings.join(" ")).toMatch(/applied imperfection sign -1 gives scaled physical amplitude -0\.5 mm/);

    expect(perfect).toMatchObject({
      id: "perfect", imperfectionSign: 0, appliedImperfectionAmplitude: 0,
      continuation: { method: "load-control", supported: false, stepSize: 0.25, maxIterations: null },
      limitPoint: { step: 4, displacement: 0.9, load: 10.5, type: "maximum" },
      limitPointPassed: true, branchStatus: "passed-limit-point",
    });
    expect(perfect.findings.join(" ")).toMatch(/load-control continuation cannot pass a load limit point; points reported beyond it are not a supported traversal/);
    expect(perfect.findings.join(" ")).toMatch(/perfect \(zero-imperfection\) branch/);

    expect(report.imperfectionComparison).toEqual({
      positiveBranchId: "pos", negativeBranchId: "neg",
      positivePeakLoad: 12, negativePeakLoad: 9.8,
      peakLoadDifference: 2.2, peakLoadAbsoluteDifference: 2.2,
      peakLoadAsymmetryPercent: expect.closeTo((2.2 / 12) * 100, 8),
      positiveLimitPointLoad: 12, negativeLimitPointLoad: 9.8,
      limitPointLoadDifference: 2.2,
      governingSign: "positive", governingBranchId: "pos", governingPeakLoad: 12,
    });
    expect(report.findings.join(" ")).toMatch(/Imperfection sign comparison: positive branch "pos" peak load 12 vs negative branch "neg" peak load 9\.8/);
    expect(report.findings.join(" ")).toMatch(/Limit point comparison: positive 12 at displacement 0\.8 \(passed\) vs negative 9\.8 at displacement 0\.9 \(passed\)/);
    expect(report.formula).toMatch(/load tolerance 1e-12/);
    expect(report.exclusions.join(" ")).toMatch(/No structural solver/);
  });

  it("reports a stopped limit point, insufficient converged points and missing opposite-sign branches", () => {
    const report = evaluateBucklingPaths({
      referenceLoad: 10,
      imperfection: { selectedMode: "mode-1", amplitude: 1, shape: [{ location: "tip", value: 1 }] },
      paths: [
        {
          id: "stopped", imperfectionSign: 1,
          continuation: { method: "load-control" },
          points: [
            { step: 1, displacement: 0, load: 0 },
            { step: 2, displacement: 0.2, load: 3 },
            { step: 3, displacement: 0.5, load: 5 },
            { step: 4, displacement: 0.8, load: 4, converged: false },
          ],
        },
        {
          id: "short", imperfectionSign: -1,
          continuation: { method: "none" },
          points: [
            { step: 1, displacement: 0, load: 0 },
            { step: 2, displacement: 0.1, load: 1, converged: false },
          ],
        },
      ],
    });
    const stopped = report.branches[0];
    expect(stopped).toMatchObject({
      branchStatus: "stopped-at-limit-point", limitPointPassed: false,
      limitPoint: { load: 5, displacement: 0.5, type: "maximum", step: 3 },
      postLimitPoint: null,
    });
    expect(stopped.findings.join(" ")).toMatch(/converged points stop at the load maximum limit point of 5/);
    const short = report.branches[1];
    expect(short).toMatchObject({
      branchStatus: "insufficient-converged-points", convergedCount: 1, nonConvergedCount: 1,
      limitPoint: null, limitPointPassed: null, maxLoadPoint: null, appliedImperfectionAmplitude: -1,
    });
    expect(short.findings.join(" ")).toMatch(/fewer than two converged points/);
    expect(report.imperfectionComparison).toMatchObject({
      positiveBranchId: "stopped", negativeBranchId: "short",
      positivePeakLoad: 5, negativePeakLoad: null, peakLoadDifference: null,
      governingSign: "tie", governingBranchId: "stopped", governingPeakLoad: 5,
    });

    const onlyPositive = evaluateBucklingPaths({
      referenceLoad: 10,
      imperfection: { selectedMode: "mode-1", amplitude: 1, shape: [{ location: "tip", value: 1 }] },
      paths: [{
        imperfectionSign: 1, continuation: { method: "arc-length" },
        points: [{ displacement: 0, load: 0 }, { displacement: 1, load: 2 }, { displacement: 2, load: 4 }],
      }],
    });
    expect(onlyPositive.imperfectionComparison).toBeNull();
    expect(onlyPositive.branches[0].branchStatus).toBe("no-limit-point-found");
    expect(onlyPositive.branches[0].limitPointPassed).toBeNull();
    expect(onlyPositive.findings.join(" ")).toMatch(/only the positive-sign branch was supplied/);
    expect(onlyPositive.findings.join(" ")).toMatch(/no load local maximum limit point was found/);

    const noImperfection = evaluateBucklingPaths({
      referenceLoad: 10,
      paths: [{
        imperfectionSign: 1, continuation: { method: "arc-length" },
        points: [{ displacement: 0, load: 0 }, { displacement: 1, load: 2 }],
      }],
    });
    expect(noImperfection.branches[0].appliedImperfectionAmplitude).toBeNull();
    expect(noImperfection.findings.join(" ")).toMatch(/imperfection sign 1 supplied but no top-level imperfection block/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: BucklingPathOptions = {
      referenceLoad: 100,
      linearized: { levels: [{ meshSize: 0.2, criticalLoadFactors: [1] }] },
    };
    expect(() => evaluateBucklingPaths(null as never)).toThrow(/must be an object/);
    expect(() => evaluateBucklingPaths({ ...valid, referenceLoad: 0 })).toThrow(/referenceLoad/);
    expect(() => evaluateBucklingPaths({ referenceLoad: 100 })).toThrow(/Supply linearized or paths/);
    expect(() => evaluateBucklingPaths({ ...valid, eulerTolerancePercent: -1 })).toThrow(/eulerTolerancePercent/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [] } })).toThrow(/at least one level/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 0, criticalLoadFactors: [1] }] } })).toThrow(/meshSize/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [1] }, { meshSize: 1, criticalLoadFactors: [2] }] } })).toThrow(/repeats meshSize/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [] }] } })).toThrow(/1 to 100 positive factors/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [0] }] } })).toThrow(/positive finite/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [1] }], euler: { elasticModulus: 0, secondMomentArea: 1, length: 1 } } })).toThrow(/elasticModulus/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [1] }], euler: { elasticModulus: 1, secondMomentArea: 0, length: 1 } } })).toThrow(/secondMomentArea/);
    expect(() => evaluateBucklingPaths({ ...valid, linearized: { levels: [{ meshSize: 1, criticalLoadFactors: [1] }], euler: { elasticModulus: 1, secondMomentArea: 1, length: 0 } } })).toThrow(/length/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 0, shape: [{ location: "a", value: 1 }] } })).toThrow(/amplitude/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 1, shape: [] } })).toThrow(/1 to 1000/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 1, shape: [{ location: "a", value: 1 }, { location: "a", value: 2 }] } })).toThrow(/repeats location/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 1, shape: [{ location: "a", value: 0 }] } })).toThrow(/non-zero value/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 1, shape: [{ location: "a", value: Number.NaN }] } })).toThrow(/value/);
    expect(() => evaluateBucklingPaths({ ...valid, imperfection: { selectedMode: "m", amplitude: 1, unit: "", shape: [{ location: "a", value: 1 }] } })).toThrow(/unit/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [] })).toThrow(/non-empty array/);
    const validPath = {
      continuation: { method: "arc-length" as const },
      points: [{ displacement: 0, load: 0 }, { displacement: 1, load: 2 }],
    };
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, id: "same" }, { ...validPath, id: "same" }] })).toThrow(/Duplicate path id/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, imperfectionSign: 2 as never }] })).toThrow(/imperfectionSign/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, continuation: { method: "weird" as never } }] })).toThrow(/method/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, continuation: { method: "arc-length", stepSize: 0 } }] })).toThrow(/stepSize/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, continuation: { method: "arc-length", maxIterations: 1.5 } }] })).toThrow(/maxIterations/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, continuation: undefined as never }] })).toThrow(/continuation/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, points: [{ displacement: 0, load: 0 }] }] })).toThrow(/at least two points/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, points: [{ displacement: Number.NaN, load: 0 }, { displacement: 1, load: 2 }] }] })).toThrow(/displacement/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, points: [{ displacement: 0, load: 0, step: 2 }, { displacement: 1, load: 2, step: 1 }] }] })).toThrow(/steps must be strictly increasing/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, points: [{ displacement: 0, load: 0, converged: "yes" as never }, { displacement: 1, load: 2 }] }] })).toThrow(/converged/);
    expect(() => evaluateBucklingPaths({ ...valid, paths: [{ ...validPath, points: [{ displacement: 0, load: 0, arcLength: -1 }, { displacement: 1, load: 2 }] }] })).toThrow(/arcLength/);

    const tool = bucklingPathTool();
    expect(tool.name).toBe("app__run_buckling_path");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { linearized: { levels: Array<{ criticalLoad: number }> }; branches: unknown[] };
    expect(output.linearized.levels[0].criticalLoad).toBe(100);
    expect(output.branches).toEqual([]);
  });
});
