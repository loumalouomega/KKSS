import { describe, expect, it } from "vitest";
import {
  evaluateFreeSurfaceBenchmark,
  freeSurfaceBenchmarkTool,
  type FreeSurfaceBenchmarkOptions,
  type FreeSurfaceCaseInput,
} from "../app/main/services/workflows/freeSurfaceBenchmark";

const swCase: FreeSurfaceCaseInput = {
  id: "sw",
  formulation: "shallow-water",
  wettingThreshold: 0.001,
  reconstruction: "height-positivity",
  meshSize: 0.05,
  lakeAtRest: {
    snapshots: [
      { time: 0, level: 1, wetArea: 10, volume: 10 },
      { time: 1, level: 1, wetArea: 10, volume: 10 },
      { time: 2, level: 1.0000000005, wetArea: 10.00000005, volume: 10.00000005 },
    ],
  },
  damBreak: {
    gauges: [
      {
        id: "g1",
        location: 1.0,
        samples: [
          { time: 0, level: 0 },
          { time: 1, level: 0.0004 },
          { time: 2, level: 0.002 },
          { time: 3, level: 0.003 },
          { time: 6, level: 0.01 },
        ],
      },
      {
        id: "g2",
        location: 2.0,
        samples: [
          { time: 0, level: 0 },
          { time: 4, level: 0 },
          { time: 6, level: 0.001 },
        ],
      },
      {
        id: "g3",
        location: 3.0,
        samples: [
          { time: 0, level: 0 },
          { time: 2, level: 0.0002 },
          { time: 4, level: 0.0005 },
        ],
      },
    ],
    analyticalInterval: { min: 1.2, max: 1.5 },
    reflectionTime: 5,
    snapshots: [
      { time: 0, wetArea: 2, volume: 5 },
      { time: 1, wetArea: 6, volume: 5.01 },
      { time: 2, wetArea: 8, volume: 4.99 },
    ],
    thresholdSensitivity: [
      { threshold: 0.0005, wetArea: 9, volume: 4.995, frontArrivalTime: 1.3 },
      { threshold: 0.002, wetArea: 7, volume: 4.98 },
    ],
  },
};

const swCoarse: FreeSurfaceCaseInput = {
  id: "sw-coarse",
  formulation: "shallow-water",
  wettingThreshold: 0.001,
  reconstruction: "height-positivity",
  meshSize: 0.1,
  lakeAtRest: {
    snapshots: [
      { time: 0, level: 1, wetArea: 10, volume: 10 },
      { time: 1, level: 1, wetArea: 10, volume: 10 },
    ],
  },
  damBreak: {
    gauges: [
      {
        id: "g1",
        location: 1.0,
        samples: [
          { time: 0, level: 0 },
          { time: 1, level: 0.0004 },
          { time: 2, level: 0.002 },
        ],
      },
    ],
    analyticalInterval: { min: 1.2, max: 1.5 },
    reflectionTime: 5,
    snapshots: [
      { time: 0, wetArea: 2, volume: 5 },
      { time: 1, wetArea: 5, volume: 5 },
      { time: 2, wetArea: 7, volume: 5 },
    ],
  },
};

const tfCase: FreeSurfaceCaseInput = {
  id: "tf",
  formulation: "two-fluid",
  wettingThreshold: 0.0005,
  reconstruction: "interface-compressive",
  meshSize: 0.025,
  lakeAtRest: {
    snapshots: [
      { time: 0, level: 1, wetArea: 10, volume: 10 },
      { time: 1, level: 1, wetArea: 10, volume: 10 },
    ],
  },
  damBreak: {
    gauges: [
      {
        id: "g1",
        location: 1.0,
        samples: [
          { time: 0, level: 0 },
          { time: 0.5, level: 0.0005 },
        ],
      },
      {
        id: "g2",
        location: 2.0,
        samples: [
          { time: 0, level: 0 },
          { time: 5, level: 0.0005 },
        ],
      },
    ],
    analyticalInterval: { min: 1, max: 2 },
    reflectionTime: 10,
    snapshots: [
      { time: 0, wetArea: 2, volume: 5 },
      { time: 1, wetArea: 7, volume: 5.02 },
    ],
  },
};

describe("free-surface and inundation benchmarks", () => {
  it("validates lake at rest, front arrivals with exclusions, volume drift, threshold sensitivity and formulation comparisons", () => {
    const options: FreeSurfaceBenchmarkOptions = { cases: [swCase, swCoarse, tfCase] };
    const report = evaluateFreeSurfaceBenchmark(options);
    expect(report.version).toBe(1);
    expect(report.tolerances).toEqual({
      timeTolerance: 1e-6, level: 1e-9, lakeAtRestWetAreaPercent: 1e-6,
      lakeAtRestVolumePercent: 1e-6, damBreakVolumePercent: 1,
    });
    expect(report.cases.map(item => item.id)).toEqual(["sw", "sw-coarse", "tf"]);

    const sw = report.cases[0];
    expect(sw).toMatchObject({
      id: "sw", formulation: "shallow-water", wettingThreshold: 0.001,
      reconstruction: "height-positivity", meshSize: 0.05, arrivalThreshold: 0.001,
    });
    expect(sw.lakeAtRest).toMatchObject({
      snapshotCount: 3, initialLevel: 1, initialWetArea: 10, initialVolume: 10,
      levelWithinTolerance: true, wetAreaWithinTolerance: true, volumeWithinTolerance: true,
      preserved: true,
    });
    expect(sw.lakeAtRest.maxLevelDrift).toBeCloseTo(5e-10, 12);
    expect(sw.lakeAtRest.maxWetAreaDriftPercent).toBeCloseTo(5e-7, 11);
    expect(sw.lakeAtRest.maxVolumeDriftPercent).toBeCloseTo(5e-7, 11);
    expect(sw.lakeAtRest.snapshots[0]).toEqual({ time: 0, level: 1, wetArea: 10, volume: 10, levelDrift: 0, wetAreaDriftPercent: 0, volumeDriftPercent: 0 });
    expect(sw.lakeAtRest.snapshots[1]).toEqual({ time: 1, level: 1, wetArea: 10, volume: 10, levelDrift: 0, wetAreaDriftPercent: 0, volumeDriftPercent: 0 });
    expect(sw.lakeAtRest.snapshots[2]).toMatchObject({ time: 2, level: 1.0000000005, wetArea: 10.00000005, volume: 10.00000005 });
    expect(sw.lakeAtRest.snapshots[2].levelDrift).toBeCloseTo(5e-10, 12);
    expect(sw.lakeAtRest.snapshots[2].wetAreaDriftPercent).toBeCloseTo(5e-7, 11);
    expect(sw.lakeAtRest.snapshots[2].volumeDriftPercent).toBeCloseTo(5e-7, 11);
    expect(sw.lakeAtRest.findings).toHaveLength(1);
    expect(sw.lakeAtRest.findings[0]).toMatch(/^Lake at rest preserved for sw: max level drift .*e-10, wet-area drift .*e-7% \(tolerance 0\.000001%\), volume drift .*e-7% \(tolerance 0\.000001%\)\.$/);

    expect(sw.damBreak.gauges).toEqual([
      {
        id: "g1", location: 1, arrivalThreshold: 0.001, arrivalTime: 1.375, rawCrossingTime: 1.375,
        status: "within-window", withinAnalyticalInterval: true,
        excludedSampleCount: 1, excludedTimeRange: { from: 6, to: 6 },
      },
      {
        id: "g2", location: 2, arrivalThreshold: 0.001, arrivalTime: null, rawCrossingTime: 6,
        status: "excluded-after-reflection", withinAnalyticalInterval: null,
        reason: "Front crossing 6 occurs after the reflected-wave cutoff 5 and is excluded. 1 sample(s) after reflection were excluded (6–6).",
        excludedSampleCount: 1, excludedTimeRange: { from: 6, to: 6 },
      },
      {
        id: "g3", location: 3, arrivalThreshold: 0.001, arrivalTime: null, rawCrossingTime: null,
        status: "not-arrived", withinAnalyticalInterval: null,
        reason: "Gauge level did not reach arrival threshold 0.001 before the reflected-wave cutoff 5.",
        excludedSampleCount: 0, excludedTimeRange: null,
      },
    ]);
    expect(sw.damBreak.frontArrival).toEqual({
      gaugeCount: 3, withinWindowCount: 1, allWithinAnalyticalInterval: false,
      earliestArrivalTime: 1.375, latestArrivalTime: 1.375,
      excludedGaugeCount: 1, excludedSampleCount: 2,
      reason: "g2: excluded-after-reflection; g3: not-arrived",
    });
    expect(sw.damBreak.analyticalInterval).toEqual({ min: 1.2, max: 1.5 });
    expect(sw.damBreak.reflectionTime).toBe(5);
    expect(sw.damBreak.snapshots).toEqual([
      { time: 0, wetArea: 2, volume: 5, volumeDriftPercent: 0 },
      { time: 1, wetArea: 6, volume: 5.01, volumeDriftPercent: 0.2 },
      { time: 2, wetArea: 8, volume: 4.99, volumeDriftPercent: 0.2 },
    ]);
    expect(sw.damBreak).toMatchObject({
      volumeDriftPercentMax: 0.2, volumeDriftPercentFinal: 0.2, volumeConserved: true,
      wetAreaInitial: 2, wetAreaFinal: 8, wetAreaMin: 2, wetAreaMax: 8,
      wetAreaChangePercentFinal: 300, wetAreaChangePercentMax: 300,
    });
    expect(sw.damBreak.thresholdSensitivity).toMatchObject({
      available: true, maxAbsoluteWetAreaChangePercent: 12.5,
    });
    expect(sw.damBreak.thresholdSensitivity.maxAbsoluteVolumeChangePercent).toBeCloseTo(0.200400801603, 9);
    expect(sw.damBreak.thresholdSensitivity.rows[0]).toMatchObject({
      threshold: 0.0005, wetArea: 9, volume: 4.995, frontArrivalTime: 1.3,
      wetAreaChangePercent: 12.5, frontArrivalShift: -0.075,
    });
    expect(sw.damBreak.thresholdSensitivity.rows[0].volumeChangePercent).toBeCloseTo(0.10020040080160321, 12);
    expect(sw.damBreak.thresholdSensitivity.rows[1]).toMatchObject({
      threshold: 0.002, wetArea: 7, volume: 4.98, frontArrivalTime: null,
      wetAreaChangePercent: -12.5, frontArrivalShift: null,
      reason: "frontArrivalTime was not supplied for this threshold row.",
    });
    expect(sw.damBreak.thresholdSensitivity.rows[1].volumeChangePercent).toBeCloseTo(-0.2004008016032064, 12);
    expect(sw.findings).toContain("Case sw: formulation shallow-water, wetting threshold 0.001, reconstruction \"height-positivity\", meshSize 0.05; front-arrival threshold 0.001.");
    expect(sw.findings).toContain("Front arrivals for sw not all within analytical interval [1.2, 1.5]: g2(excluded-after-reflection: Front crossing 6 occurs after the reflected-wave cutoff 5 and is excluded. 1 sample(s) after reflection were excluded (6–6).); g3(not-arrived: Gauge level did not reach arrival threshold 0.001 before the reflected-wave cutoff 5.).");
    expect(sw.findings).toContain("Excluded 2 gauge sample(s) at times after reflection cutoff 5 for case sw.");
    expect(sw.findings).toContain("Dam-break volume conserved for sw: max drift 0.2% (tolerance 1%), final drift 0.2%.");
    expect(sw.findings).toContain("Dam-break wet area for sw: initial 2, final 8 (300% vs initial), range 2–8, max change from initial 300%.");
    expect(sw.findings).toContain("Threshold sensitivity for sw: 2 threshold(s) (0.0005, 0.002) vs nominal threshold 0.001; max |wet-area change| 12.5%, max |volume change| 0.200400801603%; reconstruction \"height-positivity\".");

    const swCoarseResult = report.cases[1];
    expect(swCoarseResult.damBreak.frontArrival).toEqual({
      gaugeCount: 1, withinWindowCount: 1, allWithinAnalyticalInterval: true,
      earliestArrivalTime: 1.375, latestArrivalTime: 1.375, excludedGaugeCount: 0, excludedSampleCount: 0,
    });
    expect(swCoarseResult.damBreak.thresholdSensitivity).toMatchObject({
      available: false, rows: [],
      reason: "No thresholdSensitivity rows were supplied for case sw-coarse; threshold sensitivity is unavailable.",
    });
    expect(swCoarseResult.findings).toContain("No thresholdSensitivity rows were supplied for case sw-coarse; threshold sensitivity is unavailable.");

    const tf = report.cases[2];
    expect(tf.formulation).toBe("two-fluid");
    expect(tf.damBreak.gauges.map(gauge => gauge.status)).toEqual(["too-early", "too-late"]);
    expect(tf.damBreak.gauges[0]).toMatchObject({
      arrivalTime: 0.5, status: "too-early", withinAnalyticalInterval: false,
      reason: "Front arrived at 0.5 before analytical interval min 1.",
    });
    expect(tf.damBreak.gauges[1]).toMatchObject({
      arrivalTime: 5, status: "too-late", withinAnalyticalInterval: false,
      reason: "Front arrived at 5 after analytical interval max 2.",
    });
    expect(tf.damBreak.frontArrival).toEqual({
      gaugeCount: 2, withinWindowCount: 0, allWithinAnalyticalInterval: false,
      earliestArrivalTime: 0.5, latestArrivalTime: 5, excludedGaugeCount: 0, excludedSampleCount: 0,
      reason: "g1: too-early; g2: too-late",
    });
    expect(tf.damBreak.volumeDriftPercentMax).toBeCloseTo(0.4, 12);
    expect(tf.damBreak.volumeConserved).toBe(true);
    expect(tf.findings.join(" ")).toMatch(/Front arrivals for tf not all within analytical interval \[1, 2\]: g1\(too-early:/);

    expect(report.comparisons).toHaveLength(2);
    const swCompare = report.comparisons[0];
    expect(swCompare).toMatchObject({
      formulation: "shallow-water", caseIds: ["sw", "sw-coarse"],
      wettingThresholds: [0.001], reconstructions: ["height-positivity"], meshSizes: [0.05, 0.1],
      thresholdsConsistent: true, reconstructionsConsistent: true,
      allLakeAtRestPreserved: true, allDamBreakVolumeConserved: true,
      wetAreaFinalMin: 7, wetAreaFinalMax: 8,
    });
    expect(swCompare.wetAreaFinalSpreadPercent).toBeCloseTo(13.3333333333, 9);
    expect(swCompare.volumeDriftPercentMaxMin).toBe(0);
    expect(swCompare.volumeDriftPercentMaxMax).toBe(0.2);
    expect(swCompare.findings).toContain("Formulation shallow-water: 2 case(s) (sw, sw-coarse); wetting threshold(s) 0.001; reconstruction(s) \"height-positivity\"; final wet-area spread 13.3333333333% (7–8); max volume-drift range 0%–0.2%.");
    expect(swCompare.findings.join(" ")).toMatch(/Cases for shallow-water share one wetting threshold and reconstruction with multiple mesh sizes; final wet-area spread is 13\.3333333333% across meshes\./);
    const tfCompare = report.comparisons[1];
    expect(tfCompare).toMatchObject({
      formulation: "two-fluid", caseIds: ["tf"], wettingThresholds: [0.0005],
      reconstructions: ["interface-compressive"], meshSizes: [0.025],
      wetAreaFinalMin: 7, wetAreaFinalMax: 7, wetAreaFinalSpreadPercent: 0,
    });
    expect(tfCompare.findings.join(" ")).toMatch(/Only one case is supplied for two-fluid; cross-case threshold and mesh comparisons are unavailable beyond its own history\./);
    expect(sw.findings).toContain("Excluded 2 gauge sample(s) at times after reflection cutoff 5 for case sw.");
    expect(report.findings.length).toBeGreaterThanOrEqual(sw.findings.length + tf.findings.length);
    expect(report.formula).toMatch(/Front arrival at a gauge is the first linear-interpolated time/);
    expect(report.assumptions.join(" ")).toMatch(/Shallow-water and two-fluid cases are described by explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No shallow-water, two-fluid, wetting\/drying threshold/);
  });

  it("reports lake-at-rest failure, volume drift failure, empty sensitivity and differing-threshold comparisons", () => {
    const failedCase: FreeSurfaceCaseInput = {
      id: "failed",
      formulation: "two-fluid",
      wettingThreshold: 0.002,
      reconstruction: "geometric-vof",
      lakeAtRest: {
        snapshots: [
          { time: 0, level: 1, wetArea: 10, volume: 10 },
          { time: 1, level: 1.000000002, wetArea: 10.01, volume: 10.01 },
        ],
      },
      damBreak: {
        gauges: [
          {
            id: "g",
            location: 0,
            samples: [{ time: 0, level: 0 }, { time: 1, level: 0.002 }],
          },
        ],
        analyticalInterval: { min: 0.5, max: 2 },
        reflectionTime: 3,
        snapshots: [
          { time: 0, wetArea: 0, volume: 5 },
          { time: 1, wetArea: 2, volume: 5.2 },
        ],
        thresholdSensitivity: [],
      },
    };
    const other: FreeSurfaceCaseInput = {
      ...failedCase,
      id: "other",
      wettingThreshold: 0.004,
      reconstruction: "height-positivity",
      lakeAtRest: {
        snapshots: [
          { time: 0, level: 1, wetArea: 10, volume: 10 },
          { time: 1, level: 1, wetArea: 10, volume: 10 },
        ],
      },
      damBreak: {
        ...failedCase.damBreak,
        snapshots: [
          { time: 0, wetArea: 2, volume: 5 },
          { time: 1, wetArea: 4, volume: 5.05 },
        ],
        thresholdSensitivity: [{ threshold: 0.003, wetArea: 3, volume: 5 }],
      },
    };
    const report = evaluateFreeSurfaceBenchmark({ cases: [failedCase, other] });
    const failed = report.cases[0];
    expect(failed.lakeAtRest).toMatchObject({
      preserved: false,
      levelWithinTolerance: false, wetAreaWithinTolerance: false, volumeWithinTolerance: false,
    });
    expect(failed.lakeAtRest.maxLevelDrift).toBeCloseTo(2e-9, 12);
    expect(failed.lakeAtRest.findings[0]).toMatch(/^Lake at rest not preserved for failed: level drift .*e-9 exceeds 1e-9; wet-area drift 0\.1% exceeds 0\.000001%; volume drift 0\.1% exceeds 0\.000001%\.$/);
    expect(failed.damBreak.volumeConserved).toBe(false);
    expect(failed.findings).toContain("Dam-break volume drift for failed: max 4% exceeds tolerance 1% (final drift 4%).");
    expect(failed.damBreak.wetAreaChangePercentFinal).toBeNull();
    expect(failed.damBreak.wetAreaChangePercentMax).toBeNull();
    expect(failed.findings).toContain("Dam-break wet-area history for failed: initial wet area is zero; relative change from initial is undefined; final 2, range 0–2.");
    expect(failed.damBreak.thresholdSensitivity).toEqual({
      available: false, rows: [], maxAbsoluteWetAreaChangePercent: null, maxAbsoluteVolumeChangePercent: null,
      reason: "thresholdSensitivity for case failed is empty; threshold sensitivity is unavailable.",
    });
    expect(failed.findings).toContain("thresholdSensitivity for case failed is empty; threshold sensitivity is unavailable.");

    const otherResult = report.cases[1];
    expect(otherResult.damBreak.thresholdSensitivity.rows[0]).toMatchObject({
      threshold: 0.003, wetArea: 3, volume: 5, frontArrivalTime: null,
      wetAreaChangePercent: -25, frontArrivalShift: null,
      reason: "frontArrivalTime was not supplied for this threshold row.",
    });
    expect(otherResult.damBreak.thresholdSensitivity.rows[0].volumeChangePercent).toBeCloseTo(-0.9900990099009901, 12);
    expect(
      otherResult.findings.some(finding => /Threshold sensitivity for other: 1 threshold\(s\) \(0\.003\)/.test(finding)),
    ).toBe(true);
    expect(report.comparisons[0]).toMatchObject({
      formulation: "two-fluid", thresholdsConsistent: false, reconstructionsConsistent: false,
      wettingThresholds: [0.002, 0.004], reconstructions: ["geometric-vof", "height-positivity"],
      allLakeAtRestPreserved: false, allDamBreakVolumeConserved: false,
    });
    expect(report.comparisons[0].findings.join(" ")).toMatch(/Cases for two-fluid differ in wetting threshold and\/or reconstruction method; wet-area and volume-drift differences may reflect threshold\/reconstruction sensitivity rather than mesh dependence alone\./);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: FreeSurfaceBenchmarkOptions = { cases: [swCase] };
    expect(() => evaluateFreeSurfaceBenchmark(null as never)).toThrow(/must be an object/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [swCase], timeTolerance: -1 })).toThrow(/timeTolerance/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [swCase], tolerances: [] as never })).toThrow(/tolerances must be an object/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [swCase], tolerances: { level: -1 } })).toThrow(/tolerances.level/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, id: "sw" }, swCase] })).toThrow(/Duplicate case id/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, formulation: "sph" as never }] })).toThrow(/formulation must be/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, wettingThreshold: 0 }] })).toThrow(/wettingThreshold must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, reconstruction: "" }] })).toThrow(/reconstruction/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, meshSize: 0 }] })).toThrow(/meshSize must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, arrivalThreshold: 0 }] })).toThrow(/arrivalThreshold must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, lakeAtRest: null as never }] })).toThrow(/lakeAtRest must be an object/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, lakeAtRest: { snapshots: [swCase.lakeAtRest.snapshots[0]] } }] })).toThrow(/at least two snapshots/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, lakeAtRest: { snapshots: [{ ...swCase.lakeAtRest.snapshots[0], time: 1 }, { ...swCase.lakeAtRest.snapshots[1], time: 1 }] } }] })).toThrow(/strictly increasing/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, lakeAtRest: { snapshots: [{ ...swCase.lakeAtRest.snapshots[0], wetArea: 0 }, swCase.lakeAtRest.snapshots[1]] } }] })).toThrow(/wetArea must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, gauges: [] } }] })).toThrow(/at least one gauge/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, analyticalInterval: { min: 2, max: 1 } } }] })).toThrow(/max must be >= min/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, analyticalInterval: { min: -1, max: 1 } } }] })).toThrow(/min must be a non-negative/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, reflectionTime: 0 } }] })).toThrow(/reflectionTime must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, gauges: [{ ...swCase.damBreak.gauges[0], id: "a", samples: swCase.damBreak.gauges[0].samples }, { ...swCase.damBreak.gauges[1], id: "a" }] } }] })).toThrow(/repeats id/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, gauges: [{ ...swCase.damBreak.gauges[0], samples: [{ time: 0, level: 0 }] }] } }] })).toThrow(/at least two samples/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, gauges: [{ ...swCase.damBreak.gauges[0], samples: [{ time: 1, level: 0 }, { time: 1, level: 1 }] }] } }] })).toThrow(/samples times must be strictly increasing/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, snapshots: [swCase.damBreak.snapshots[0]] } }] })).toThrow(/snapshots needs at least two/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, snapshots: [{ ...swCase.damBreak.snapshots[0], wetArea: -1 }, swCase.damBreak.snapshots[1]] } }] })).toThrow(/wetArea must be a non-negative/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, snapshots: [{ ...swCase.damBreak.snapshots[0], volume: 0 }, swCase.damBreak.snapshots[1]] } }] })).toThrow(/volume must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: {} as never } }] })).toThrow(/thresholdSensitivity must be an array/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: [{ threshold: 0, wetArea: 1, volume: 1 }] } }] })).toThrow(/threshold must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: [{ threshold: 1, wetArea: 1, volume: 1 }, { threshold: 1, wetArea: 2, volume: 2 }] } }] })).toThrow(/repeats threshold/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: [{ threshold: 1, wetArea: -1, volume: 1 }] } }] })).toThrow(/wetArea must be a non-negative/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: [{ threshold: 1, wetArea: 1, volume: 0 }] } }] })).toThrow(/volume must be a positive/);
    expect(() => evaluateFreeSurfaceBenchmark({ cases: [{ ...swCase, damBreak: { ...swCase.damBreak, thresholdSensitivity: [{ threshold: 1, wetArea: 1, volume: 1, frontArrivalTime: -1 }] } }] })).toThrow(/frontArrivalTime must be a non-negative/);

    const tool = freeSurfaceBenchmarkTool();
    expect(tool.name).toBe("app__run_free_surface_benchmark");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { cases: Array<{ id: string }> };
    expect(output.cases.map(item => item.id)).toEqual(["sw"]);
  });
});
