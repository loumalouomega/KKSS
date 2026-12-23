import { describe, expect, it } from "vitest";
import {
  evaluateQuantityInterest,
  quantityInterestTool,
  type QuantityInterestOptions,
} from "../app/main/services/workflows/quantityInterest";

const coarse = {
  id: "coarse", dimensions: 3 as const,
  regions: [{ name: "outlet", entityId: 7 }, { name: "wall", entityId: 9 }],
  frames: [
    { time: 0, fields: [{ name: "pressure", unit: "Pa", frame: "reference" as const, regions: [{ region: "outlet", samples: [{ value: 100000 }, { value: 100000 }] }] }] },
    { time: 1, fields: [{ name: "pressure", unit: "Pa", frame: "reference" as const, regions: [{ region: "outlet", samples: [{ value: 102000 }, { value: 102000 }] }] }] },
    { time: 2, fields: [{ name: "pressure", unit: "Pa", frame: "reference" as const, regions: [{ region: "outlet", samples: [{ value: 999000 }, { value: 999000 }] }] }] },
  ],
};
const fine = {
  id: "fine", dimensions: 3 as const,
  regions: [{ name: "outlet", entityId: 12 }],
  frames: [
    { time: 0, fields: [{ name: "pressure", unit: "kPa", frame: "reference" as const, regions: [{ region: "outlet", samples: [{ value: 100 }, { value: 100 }] }] }] },
    { time: 1, fields: [{ name: "pressure", unit: "kPa", frame: "reference" as const, regions: [{ region: "outlet", samples: [{ value: 102 }, { value: 102 }] }] }] },
  ],
};
const missing = {
  id: "missing", dimensions: 3 as const,
  regions: [{ name: "inlet", entityId: 1 }],
  frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "inlet", samples: [{ value: 100000 }] }] }] }],
};
const flat2d = {
  id: "flat2d", dimensions: 2 as const,
  regions: [{ name: "outlet", entityId: 3 }],
  frames: [{ time: 0, fields: [{ name: "pressure", unit: "kPa", regions: [{ region: "outlet", samples: [{ value: 100 }] }] }] }],
};
const outletDefinition = {
  id: "outlet-mean-pressure", name: "Mean outlet pressure", region: "outlet",
  frame: "reference" as const, dimensions: 3 as const, field: "pressure",
  unit: "kPa", reduction: "mean" as const,
  timeWindow: { start: 0, end: 1 }, interpolation: "linear" as const,
};

const baseOptions: QuantityInterestOptions = {
  definitions: [
    outletDefinition,
    { ...outletDefinition, id: "outlet-mean-pressure-pa", unit: "Pa" },
  ],
  datasets: [coarse, fine, missing, flat2d],
  comparisons: [
    { definitionId: "outlet-mean-pressure", datasets: ["coarse", "fine"] },
    { definitionId: "outlet-mean-pressure", datasets: ["coarse", "missing"] },
    { definitionId: "outlet-mean-pressure", datasets: ["coarse", "flat2d"] },
  ],
};

describe("reusable quantities of interest", () => {
  it("replays mean outlet pressure across meshes with different entity ids/units and blocks missing or conflicting datasets", () => {
    const report = evaluateQuantityInterest(baseOptions);
    expect(report.version).toBe(1);
    expect(report.definitions).toEqual([
      {
        id: "outlet-mean-pressure", name: "Mean outlet pressure", region: "outlet", frame: "reference",
        dimensions: 3, field: "pressure", component: null, unit: "kPa", reduction: "mean",
        timeWindow: { start: 0, end: 1, includeStart: true, includeEnd: true }, interpolation: "linear",
      },
      {
        id: "outlet-mean-pressure-pa", name: "Mean outlet pressure", region: "outlet", frame: "reference",
        dimensions: 3, field: "pressure", component: null, unit: "Pa", reduction: "mean",
        timeWindow: { start: 0, end: 1, includeStart: true, includeEnd: true }, interpolation: "linear",
      },
    ]);
    const evalOf = (definitionId: string, datasetId: string) => report.evaluations.find(row => row.definitionId === definitionId && row.datasetId === datasetId);
    expect(report.evaluations).toHaveLength(8);

    const coarseEval = evalOf("outlet-mean-pressure", "coarse");
    expect(coarseEval).toMatchObject({
      available: true, region: { name: "outlet", entityId: 7 }, dimensions: 3, frame: "reference",
      field: { name: "pressure", component: null, frame: "reference" },
      reduction: "mean", interpolation: "linear", result: 101, unit: "kPa", siValue: 101000,
      unitConversion: { from: "Pa", to: "kPa", factor: 0.001, dimension: "pressure" },
      sourceUnits: ["Pa"], framesSelected: 2, framesExcluded: 1,
      selectedTimes: [0, 1], usedTimes: [0, 1], actualTimeRange: { start: 0, end: 1 },
      inputs: {
        region: "outlet", entityId: 7, frame: "reference", dimensions: 3, field: "pressure",
        component: null, sourceUnits: ["Pa"], targetUnit: "kPa", reduction: "mean",
        timeWindow: { start: 0, end: 1, includeStart: true, includeEnd: true }, interpolation: "linear",
      },
      exclusions: ["1 frame(s) outside timeWindow [0, 1] excluded."],
    });
    expect(coarseEval?.regionReductionByFrame).toEqual([
      { time: 0, sampleCount: 2, weightSum: null, sourceValue: 100000, convertedValue: 100, sourceUnit: "Pa", convertedUnit: "kPa" },
      { time: 1, sampleCount: 2, weightSum: null, sourceValue: 102000, convertedValue: 102, sourceUnit: "Pa", convertedUnit: "kPa" },
    ]);
    expect(coarseEval?.formula).toMatch(/Spatial reduction "mean" over region "outlet"/);
    expect(coarseEval?.formula).toMatch(/Result = trapezoidal time average/);
    expect(coarseEval?.formula).toMatch(/SI value = result × targetUnitFactor/);

    const fineEval = evalOf("outlet-mean-pressure", "fine");
    expect(fineEval).toMatchObject({
      available: true, region: { name: "outlet", entityId: 12 }, result: 101, unit: "kPa", siValue: 101000,
      unitConversion: { from: "kPa", to: "kPa", factor: 1, dimension: "pressure" },
      sourceUnits: ["kPa"], framesSelected: 2, framesExcluded: 0,
      selectedTimes: [0, 1], usedTimes: [0, 1], actualTimeRange: { start: 0, end: 1 }, exclusions: [],
      inputs: { entityId: 12, sourceUnits: ["kPa"], targetUnit: "kPa" },
    });
    expect(evalOf("outlet-mean-pressure-pa", "coarse")).toMatchObject({
      available: true, result: 101000, unit: "Pa", siValue: 101000,
      unitConversion: { from: "Pa", to: "Pa", factor: 1, dimension: "pressure" },
    });
    expect(evalOf("outlet-mean-pressure-pa", "fine")).toMatchObject({
      available: true, result: 101000, unit: "Pa", siValue: 101000,
      unitConversion: { from: "kPa", to: "Pa", factor: 1000, dimension: "pressure" },
    });

    expect(evalOf("outlet-mean-pressure", "missing")).toMatchObject({
      available: false, reason: 'Region "outlet" is missing from dataset "missing".',
      region: null, dimensions: 3, result: null, unit: "kPa", siValue: null, unitConversion: null,
      sourceUnits: [], framesSelected: 0, framesExcluded: 0, selectedTimes: [], usedTimes: [], actualTimeRange: null,
      regionReductionByFrame: [],
    });
    expect(evalOf("outlet-mean-pressure", "missing")?.exclusions).toEqual(['Region "outlet" is missing from dataset "missing".']);
    expect(evalOf("outlet-mean-pressure", "flat2d")).toMatchObject({
      available: false, reason: "Dataset dimensions 2 do not match definition dimensions 3.",
      region: null, dimensions: 2, result: null,
    });

    expect(report.comparisons).toHaveLength(3);
    const good = report.comparisons[0];
    expect(good).toEqual({
      definitionId: "outlet-mean-pressure", datasetIds: ["coarse", "fine"], available: true, comparable: true,
      blockedReasons: [], tolerancePercent: 1e-5,
      values: [
        { datasetId: "coarse", available: true, result: 101, unit: "kPa", siValue: 101000, entityId: 7, dimensions: 3 },
        { datasetId: "fine", available: true, result: 101, unit: "kPa", siValue: 101000, entityId: 12, dimensions: 3 },
      ],
      difference: 0, absoluteDifference: 0, relativeDifferencePercent: 0, withinTolerance: true,
    });
    const blockedMissing = report.comparisons[1];
    expect(blockedMissing).toMatchObject({
      comparable: false, available: true,
      blockedReasons: ['Dataset "missing" unavailable: Region "outlet" is missing from dataset "missing".'],
      difference: null, absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
      reason: 'Comparison blocked: Dataset "missing" unavailable: Region "outlet" is missing from dataset "missing".',
    });
    expect(blockedMissing.values[1]).toEqual({ datasetId: "missing", available: false, result: null, unit: "kPa", siValue: null, entityId: null, dimensions: 3 });
    const blockedDimension = report.comparisons[2];
    expect(blockedDimension).toMatchObject({
      comparable: false,
      blockedReasons: ['Dataset "flat2d" unavailable: Dataset dimensions 2 do not match definition dimensions 3.'],
      reason: 'Comparison blocked: Dataset "flat2d" unavailable: Dataset dimensions 2 do not match definition dimensions 3.',
    });
    expect(blockedDimension.values[1]).toEqual({ datasetId: "flat2d", available: false, result: null, unit: "kPa", siValue: null, entityId: null, dimensions: 2 });

    expect(report.findings).toContain('Definition "outlet-mean-pressure" on dataset "coarse" (region "outlet" (entityId 7), dimensions 3, reference frame): reduction mean over 2 selected frame(s), interpolation linear -> 101 kPa (SI 101000); used times [0, 1], unit conversion Pa -> kPa factor 0.001; exclusions: 1 frame(s) outside timeWindow [0, 1] excluded.');
    expect(report.findings).toContain('Definition "outlet-mean-pressure" on dataset "missing" unavailable: Region "outlet" is missing from dataset "missing".');
    expect(report.findings).toContain('Comparison "outlet-mean-pressure" coarse vs fine comparable and within tolerance 0.00001%: coarse: 101 kPa (SI 101000, entityId 7) vs fine: 101 kPa (SI 101000, entityId 12); difference 0 kPa (0%).');
    expect(report.findings).toContain('Comparison "outlet-mean-pressure" coarse vs missing blocked: Dataset "missing" unavailable: Region "outlet" is missing from dataset "missing".');
    expect(report.formula).toMatch(/Comparison difference = result_B − result_A/);
    expect(report.assumptions.join(" ")).toMatch(/datasets resolve the logical region to each mesh's own entityId/);
    expect(report.exclusions.join(" ")).toMatch(/No finite-element or mesh integration is performed/);
  });

  it("supports weighted/unweighted/min/max/integral reductions, nearest/exact interpolation and error paths", () => {
    const sampleDataset = {
      id: "samples", dimensions: 2 as const, regions: [{ name: "outlet", entityId: "face-3" }],
      frames: [{
        time: 0,
        fields: [{
          name: "pressure", unit: "Pa", regions: [{
            region: "outlet", samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }],
          }],
        }],
      }],
    };
    const reductions = ["mean", "weightedMean", "integral", "min", "max"] as const;
    const report = evaluateQuantityInterest({
      definitions: reductions.map(reduction => ({
        id: `q-${reduction}`, region: "outlet", frame: "reference" as const, dimensions: 2 as const,
        field: "pressure", unit: "Pa", reduction,
        timeWindow: { start: 0, end: 0 }, interpolation: "exact" as const,
      })),
      datasets: [sampleDataset],
    });
    const values = Object.fromEntries(report.evaluations.map(row => [row.definitionId, row]));
    expect(values["q-mean"]).toMatchObject({ available: true, result: 15, unit: "Pa", siValue: 15, framesSelected: 1, framesExcluded: 0, usedTimes: [0], actualTimeRange: { start: 0, end: 0 } });
    expect(values["q-weightedMean"]).toMatchObject({ result: 17.5, siValue: 17.5, regionReductionByFrame: [{ time: 0, sampleCount: 2, weightSum: 4, sourceValue: 17.5, convertedValue: 17.5, sourceUnit: "Pa", convertedUnit: "Pa" }] });
    expect(values["q-integral"]).toMatchObject({ result: 70, siValue: 70 });
    expect(values["q-min"]).toMatchObject({ result: 10 });
    expect(values["q-max"]).toMatchObject({ result: 20 });
    expect(values["q-mean"].region).toEqual({ name: "outlet", entityId: "face-3" });
    expect(values["q-mean"].unitConversion).toEqual({ from: "Pa", to: "Pa", factor: 1, dimension: "pressure" });
    expect(values["q-mean"].exclusions).toEqual([]);

    const frames = {
      id: "frames", dimensions: 3 as const, regions: [{ name: "outlet", entityId: "f-1" }],
      frames: [0, 1, 2].map(time => ({
        time,
        fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 10 + 10 * time }] }] }],
      })),
    };
    const temporal = evaluateQuantityInterest({
      definitions: [
        { id: "nearest", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "Pa", reduction: "mean", timeWindow: { start: 0, end: 2 }, interpolation: "nearest" },
        { id: "exact", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "Pa", reduction: "mean", timeWindow: { start: 0, end: 2 }, interpolation: "exact" },
        { id: "exact-miss", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "Pa", reduction: "mean", timeWindow: { start: 0, end: 1.5 }, interpolation: "exact" },
        { id: "weighted-missing", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "Pa", reduction: "weightedMean", timeWindow: { start: 0, end: 2 }, interpolation: "linear" },
        { id: "incompatible", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "m", reduction: "mean", timeWindow: { start: 0, end: 2 }, interpolation: "linear" },
      ],
      datasets: [frames],
    });
    expect(() => evaluateQuantityInterest({ definitions: [], datasets: [frames] })).toThrow(/at least one definition/);
    expect(temporal.evaluations.find(row => row.definitionId === "nearest")).toMatchObject({
      available: true, result: 20, framesSelected: 3, framesExcluded: 0, selectedTimes: [0, 1, 2], usedTimes: [1],
      actualTimeRange: { start: 1, end: 1 },
      exclusions: ["Nearest interpolation selected frame t=1 closest to window midpoint 1; 2 other selected frame(s) not used."],
    });
    expect(temporal.evaluations.find(row => row.definitionId === "exact")).toMatchObject({
      available: true, result: 20, usedTimes: [0, 2], actualTimeRange: { start: 0, end: 2 },
    });
    expect(temporal.evaluations.find(row => row.definitionId === "exact-miss")).toMatchObject({
      available: false,
      reason: 'Interpolation "exact" requires frames at both timeWindow boundaries; missing end 1.5 frame(s) in dataset "frames" (tolerance 1e-9).',
    });
    expect(temporal.evaluations.find(row => row.definitionId === "weighted-missing")).toMatchObject({
      available: false,
      reason: 'Reduction "weightedMean" requires a weight on every sample in frame t=0 region "outlet".',
    });
    expect(temporal.evaluations.find(row => row.definitionId === "incompatible")).toMatchObject({
      available: false,
      reason: 'Field unit "Pa" (pressure) is incompatible with definition unit "m" (length).',
    });

    const mismatchedUnit = evaluateQuantityInterest({
      definitions: [{ id: "q", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "kPa", reduction: "mean", timeWindow: { start: 0, end: 2 }, interpolation: "linear" }],
      datasets: [{
        id: "wrong-unit", dimensions: 3, regions: [{ name: "outlet", entityId: 1 }],
        frames: [{ time: 0, fields: [{ name: "pressure", unit: "m", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }] }],
      }],
    });
    expect(mismatchedUnit.evaluations[0]).toMatchObject({
      available: false,
      reason: 'Field unit "m" (length) is incompatible with definition unit "kPa" (pressure).',
    });

    const frameMismatch = evaluateQuantityInterest({
      definitions: [{ id: "q", region: "outlet", frame: "reference", dimensions: 3, field: "pressure", unit: "Pa", reduction: "mean", timeWindow: { start: 0, end: 0 }, interpolation: "linear" }],
      datasets: [{
        id: "deformed", dimensions: 3, regions: [{ name: "outlet", entityId: 5 }],
        frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", frame: "deformed", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }] }],
      }],
    });
    expect(frameMismatch.evaluations[0]).toMatchObject({
      available: false,
      reason: 'No frame inside timeWindow [0, 0] contains usable field "pressure" in reference frame and region "outlet".',
    });
    expect(frameMismatch.evaluations[0].exclusions).toContain('Frame t=0 has no field "pressure" in reference frame.');
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = baseOptions;
    expect(() => evaluateQuantityInterest(null as never)).toThrow(/must be an object/);
    expect(() => evaluateQuantityInterest({ ...valid, timeTolerance: -1 })).toThrow(/timeTolerance/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [] })).toThrow(/definitions needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [outletDefinition, outletDefinition] })).toThrow(/Duplicate definition id/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, name: "" }] })).toThrow(/name/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, region: "" }] })).toThrow(/region/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, frame: "material" as never }] })).toThrow(/frame must be reference or deformed/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, dimensions: 1 as never }] })).toThrow(/dimensions must be 2 or 3/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, field: "" }] })).toThrow(/field/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, component: "" }] })).toThrow(/component/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, unit: "furlong" }] })).toThrow(/unsupported unit "furlong"/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, reduction: "median" as never }] })).toThrow(/reduction must be/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, timeWindow: null as never }] })).toThrow(/timeWindow must be an object/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, timeWindow: { start: 2, end: 1 } }] })).toThrow(/start <= end/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, timeWindow: { start: 0, end: 1, includeStart: "yes" as never } }] })).toThrow(/includeStart must be a boolean/);
    expect(() => evaluateQuantityInterest({ ...valid, definitions: [{ ...outletDefinition, interpolation: "cubic" as never }] })).toThrow(/interpolation must be/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [] })).toThrow(/datasets needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [coarse, coarse] })).toThrow(/Duplicate dataset id/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, dimensions: 4 as never }] })).toThrow(/dimensions must be 2 or 3/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, regions: [] }] })).toThrow(/regions needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, regions: [{ name: "outlet", entityId: 1 }, { name: "outlet", entityId: 2 }] }] })).toThrow(/repeats region name/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, regions: [{ name: "outlet", entityId: null as never }] }] })).toThrow(/entityId must be/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [] }] })).toThrow(/frames needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [] }] }] })).toThrow(/fields needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }] }, { time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }] }] }] })).toThrow(/times must be strictly increasing/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [] }] }] }] })).toThrow(/regions needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [] }] }] }] }] })).toThrow(/samples needs at least one/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: Number.NaN }] }] }] }] }] })).toThrow(/value must be a finite number/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 1, weight: -1 }] }] }] }] }] })).toThrow(/weight must be a non-negative/);
    expect(() => evaluateQuantityInterest({ ...valid, datasets: [{ ...coarse, frames: [{ time: 0, fields: [{ name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }, { name: "pressure", unit: "Pa", regions: [{ region: "outlet", samples: [{ value: 1 }] }] }] }] }] })).toThrow(/repeats field/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: {} as never })).toThrow(/comparisons must be an array/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "missing", datasets: ["coarse", "fine"] }] })).toThrow(/unknown definition/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "outlet-mean-pressure", datasets: ["coarse"] as never }] })).toThrow(/exactly two dataset ids/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "outlet-mean-pressure", datasets: ["coarse", "missing-ds"] }] })).toThrow(/unknown dataset/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "outlet-mean-pressure", datasets: ["coarse", "coarse"] }] })).toThrow(/two distinct datasets/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "outlet-mean-pressure", datasets: ["coarse", "fine"] }, { definitionId: "outlet-mean-pressure", datasets: ["coarse", "fine"] }] })).toThrow(/repeats definition/);
    expect(() => evaluateQuantityInterest({ ...valid, comparisons: [{ definitionId: "outlet-mean-pressure", datasets: ["coarse", "fine"], tolerancePercent: -1 }] })).toThrow(/tolerancePercent/);

    const tool = quantityInterestTool();
    expect(tool.name).toBe("app__run_quantity_interest");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { comparisons: Array<{ comparable: boolean }> };
    expect(output.comparisons[0].comparable).toBe(true);
  });
});
