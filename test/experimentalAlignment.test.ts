import { describe, expect, it } from "vitest";
import {
  assessExperimentalAlignment,
  convertValueUnit,
  experimentalAlignmentTool,
  parseSensorCsv,
  transformProbe,
} from "../app/main/services/workflows/experimentalAlignment";

describe("sensor CSV, units and probe transforms", () => {
  it("parses a quoted CSV with optional uncertainty and rejects malformed rows", () => {
    expect(parseSensorCsv('time,value,uncertainty\n0,"1.5",0.1\n1,2.5,0.2\n')).toEqual([
      { time: 0, value: 1.5, uncertainty: 0.1 },
      { time: 1, value: 2.5, uncertainty: 0.2 },
    ]);
    expect(() => parseSensorCsv("time,other\n0,1\n")).toThrow(/time and value/);
    expect(() => parseSensorCsv("time,value,uncertainty\n0,1,\n")).toThrow(/missing uncertainty/);
    expect(() => parseSensorCsv("time,value\n1,2\n1,3\n")).toThrow(/distinct/);
  });

  it("converts compatible units and rejects incompatible or unknown pairs", () => {
    expect(convertValueUnit(1, "kN", "N")).toMatchObject({ value: 1000, factor: 1000, dimension: "force" });
    expect(convertValueUnit(2, "MPa", "Pa")).toMatchObject({ value: 2_000_000, factor: 1_000_000, dimension: "stress" });
    expect(convertValueUnit(3, "bananas", "bananas")).toMatchObject({ value: 3, factor: 1, dimension: "unspecified" });
    expect(() => convertValueUnit(1, "kN", "mm")).toThrow(/not compatible/);
    expect(() => convertValueUnit(1, "kN", "bananas")).toThrow(/Unsupported unit/);
  });

  it("applies an active Z-Y-X rotation in degrees and translation with unit conversion", () => {
    expect(transformProbe([1, 0, 0], "m", { rotationDeg: [0, 0, 90], translation: [10, 0, 0], translationUnit: "m" }, "mm")).toMatchObject({
      sensorPositionM: [1, 0, 0],
      transformedM: [10, 1, 0],
      transformed: [10000, 1000, 0],
    });
    expect(transformProbe([100, 0, 0], "cm", { translation: [1, 2, 3], translationUnit: "m" }, "m").transformedM).toEqual([2, 2, 3]);
    expect(() => transformProbe([1, 0] as unknown as [number, number, number], "m", undefined, "m")).toThrow(/three finite/);
  });
});

describe("experimental alignment against a simulation series", () => {
  const rampCsv = () => {
    const rows = ["time,value,uncertainty"];
    for (let i = 0; i <= 8; i++) {
      const t = i * 0.5;
      const raw = ((200 * t) / 1000 + 0.5 - 1) / 2; // calibrated kN = sim N / 1000 + 0.5 kN offset
      rows.push(`${t * 1000 + 500},${raw},0.01`); // raw milliseconds with 500 ms clock origin
    }
    return rows.join("\n");
  };

  it("recovers a known load offset with calibration, unit/time conversion, interpolation, exclusions and probe alignment", () => {
    const result = assessExperimentalAlignment({
      sensor: {
        csv: rampCsv(),
        unit: "kN",
        timeUnit: "ms",
        timeOrigin: 500,
        calibration: { gain: 2, offset: 1 },
        uncertainty: 1,
        probe: [1000, 0, 0],
        probeUnit: "mm",
        coordinateTransform: { rotationDeg: [0, 0, 90], translation: [0.5, 0, 0], translationUnit: "m" },
      },
      simulation: {
        samples: [0.25, 1.25, 2.25, 3.25].map(t => ({ time: t, value: 200 * t })),
        unit: "N",
        probe: [500, 1000, 0],
        probeUnit: "mm",
      },
      exclusions: [{ from: 2.2, to: 2.6, reason: "operator paused the load" }],
    });
    expect(result.available).toBe(true);
    expect(result.sharedSupport).toEqual({ from: 0.25, to: 3.25, duration: 3, unit: "s" });
    expect(result.excluded).toMatchObject({ sensorSamples: 1, simulationSamples: 1, targetSamples: 1 });
    expect(result.resampling).toMatchObject({ sensorSamples: 9, simulationSamples: 4, aligned: 3, exact: 0, interpolated: 3, skippedExcluded: 1 });
    // Sensor times 0, 0.5, ... are linearly interpolated at simulation times 0.25, 1.25 and 3.25 after excluding 2.25 and sensor sample 2.5.
    expect(result.residual.count).toBe(3);
    expect(result.residual.unit).toBe("N");
    expect(result.residual.meanOffset).toBeCloseTo(500, 8);
    expect(result.residual.rmse).toBeCloseTo(500, 8);
    expect(result.residual.maxAbsResidual).toBeCloseTo(500, 8);
    expect(result.residual.standardErrorOffset).toBeCloseTo(0, 8);
    expect(result.residual.meanUncertainty).toBeCloseTo(Math.sqrt(1 ** 2 + 0.02 ** 2) * 1000 / Math.sqrt(2), 8);
    expect(result.residual.withinOneSigmaFraction).toBe(1);
    expect(result.residual.points[0]).toMatchObject({ time: 0.25, simulation: 50, interpolated: true });
    expect(result.probe).toMatchObject({ outputUnit: "mm" });
    result.probe!.transformedM.forEach((value, index) => expect(value).toBeCloseTo([0.5, 1, 0][index], 12));
    result.probe!.transformed.forEach((value, index) => expect(value).toBeCloseTo([500, 1000, 0][index], 9));
    expect(result.probe!.distance).toBeCloseTo(0, 9);
    expect(result.findings.join(" ")).toMatch(/Mean offset/);
    expect(result.inputs.valueConversion).toBe(1000);
  });

  it("reports missing intervals longer than maxGap and skips bridging interpolation", () => {
    const sensorCsv = "time,value\n0,0\n1,10\n2,20\n10,100\n";
    const result = assessExperimentalAlignment({
      sensor: { csv: sensorCsv, unit: "N" },
      simulation: {
        samples: [0, 1, 2, 5, 10].map(t => ({ time: t, value: t <= 2 ? 10 * t : t === 10 ? 100 : 50 })),
        unit: "N",
      },
      maxGap: 3,
    });
    expect(result.resampling.skippedGap).toBe(1);
    expect(result.resampling.missingIntervals.map(gap => [gap.source, gap.from, gap.to])).toEqual([
      ["sensor", 2, 10],
      ["simulation", 5, 10],
    ]);
    expect(result.residual.count).toBe(4);
    expect(result.residual.meanOffset).toBeCloseTo(0, 12);
    expect(result.suggestedExclusions.map(interval => [interval.from, interval.to])).toEqual([[2, 10], [5, 10]]);
    expect(result.findings.join(" ")).toMatch(/missing interval/);
  });

  it("returns an unavailable result when gaps remove every aligned point, and rejects no overlap", () => {
    const result = assessExperimentalAlignment({
      sensor: { csv: "time,value\n0,0\n10,10\n", unit: "N" },
      simulation: { samples: [{ time: 1, value: 1 }, { time: 2, value: 2 }], unit: "N" },
      maxGap: 1,
    });
    expect(result.available).toBe(false);
    expect(result.residual.count).toBe(0);
    expect(result.residual.meanOffset).toBeNull();
    expect(result.findings.join(" ")).toMatch(/No aligned points/);
    expect(() => assessExperimentalAlignment({
      sensor: { csv: "time,value\n0,0\n1,1\n", unit: "N" },
      simulation: { samples: [{ time: 5, value: 0 }, { time: 6, value: 1 }], unit: "N" },
    })).toThrow(/do not overlap/);
    expect(() => assessExperimentalAlignment({
      sensor: { csv: "time,value\n0,0\n1,1\n", unit: "N" },
      simulation: { samples: [{ time: 0, value: 0 }, { time: 1, value: 1 }], unit: "N" },
      exclusions: [{ from: 0, to: 1 }],
    })).toThrow(/No sensor samples remain/);
  });

  it("exposes the tool schema and delegates to the core", async () => {
    const tool = experimentalAlignmentTool();
    expect(tool.name).toBe("app__run_experimental_alignment");
    const result = await tool.invoke({
      sensor: { csv: "time,value\n0,0\n1,1\n", unit: "N" },
      simulation: { samples: [{ time: 0, value: 0 }, { time: 1, value: 2 }], unit: "N" },
    }) as { residual: { meanOffset: number } };
    expect(result.residual.meanOffset).toBeCloseTo(-0.5, 12);
  });
});
