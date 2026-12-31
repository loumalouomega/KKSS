import { describe, expect, it } from "vitest";
import {
  compareFieldDifferences,
  fieldDifferencesTool,
  type FieldDifferencesOptions,
  type FieldElementInput,
} from "../app/main/services/workflows/fieldDifferences";

function fineSquareNodes(): [number, number][] {
  const nodes: [number, number][] = [];
  for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) nodes.push([x, y]);
  return nodes;
}
function fineSquareElements(): FieldElementInput[] {
  // Grid index = row*3 + col (row y, col x).
  const elements: FieldElementInput[] = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const n0 = row * 3 + col, n1 = n0 + 1, n2 = (row + 1) * 3 + col, n3 = n2 + 1;
      elements.push({ nodes: [n0, n1, n3] }, { nodes: [n0, n3, n2] });
    }
  }
  return elements;
}

describe("field differences on dissimilar meshes", () => {
  it("recovers zero difference and zero interpolation error for the same linear field on two dissimilar triangulations", () => {
    const fineNodes = fineSquareNodes();
    const options: FieldDifferencesOptions = {
      runA: {
        id: "coarse", time: 0.5,
        nodes: [[0, 0], [1, 0], [1, 1], [0, 1]],
        elements: [{ nodes: [0, 1, 2], region: "body" }, { nodes: [0, 2, 3], region: "body" }],
        field: { name: "temperature", unit: "K", values: [1, 3, 6, 4] },
      },
      runB: {
        id: "fine", time: 0.5,
        nodes: fineNodes,
        elements: fineSquareElements().map(element => ({ ...element, region: "body" })),
        field: { name: "temperature", unit: "K", values: fineNodes.map(([x, y]) => 2 * x + 3 * y + 1) },
      },
    };
    const report = compareFieldDifferences(options);
    expect(report.settings).toEqual({ frame: "reference", timeTolerance: 1e-9, excludeRegions: [] });
    expect(report.runs).toEqual({
      A: { id: "coarse", time: 0.5, fieldName: "temperature", unit: "K", nodeCount: 4, elementCount: 2, coordinateSource: "reference" },
      B: { id: "fine", time: 0.5, fieldName: "temperature", unit: "K", nodeCount: 9, elementCount: 8, coordinateSource: "reference" },
      timesMatched: true,
    });
    expect(report.field).toEqual({ name: "temperature", unit: "K", unitsCompatible: true });
    expect(report.regions).toEqual({ regionsA: ["body"], regionsB: ["body"], onlyInA: [], onlyInB: [], excludedRegions: [] });
    expect(report.overlap).toEqual({
      areaA: 1, areaB: 1, overlapArea: 1, uncoveredAreaA: 0, uncoveredAreaB: 0,
      coveredFractionA: 1, coveredFractionB: 1, maskedElementsA: 0, maskedElementsB: 0,
      maskedAreaA: 0, maskedAreaB: 0,
    });
    expect(report.unmappedSamples).toEqual({
      totalSamples: 30, mappedSamples: 30, unmappedSamples: 0, unmappedFraction: 0,
      unmappedAreaEstimate: 0, mappedAreaEstimate: 2, examples: [],
    });
    expect(report.interpolationError).toEqual({
      method: "gradient-jump P1 estimate", estimateRms: 0, estimateMax: 0,
      A: { estimateRms: 0, estimateMax: 0, mappedSamples: 6 },
      B: { estimateRms: 0, estimateMax: 0, mappedSamples: 24 },
    });
    expect(report.fieldDifference).toMatchObject({
      available: true, mappedSamples: 30,
      rmsDifference: expect.closeTo(0, 12), meanAbsoluteDifference: expect.closeTo(0, 12),
      maxAbsoluteDifference: expect.closeTo(0, 12),
      maxDifferenceAt: {
        direction: "A->B", difference: expect.closeTo(0, 12),
        valueA: expect.closeTo(report.fieldDifference.maxDifferenceAt!.valueB, 10),
      },
    });
    expect(report.fieldDifference.byDirection.aToB).toMatchObject({
      direction: "A->B", samplesTotal: 6, mappedSamples: 6, unmappedSamples: 0,
      mappedWeight: 1, unmappedWeight: 0, rmsDifference: expect.closeTo(0, 12),
      meanAbsoluteDifference: expect.closeTo(0, 12), maxAbsoluteDifference: expect.closeTo(0, 12),
      interpolationErrorRms: 0, interpolationErrorMax: 0,
    });
    expect(report.fieldDifference.byDirection.bToA.mappedSamples).toBe(24);
    expect(report.fieldDifference.byDirection.bToA.mappedWeight).toBe(1);
    expect(report.coverageSummary).toMatch(/^covered A 1, covered B 1, overlap 1, mapped samples 30, unmapped samples 0, RMS difference /);
    expect(report.coverageSummary).toMatch(/interpolation error estimate 0$/);
    expect(report.findings.join(" ")).toMatch(/Field comparison "temperature" \(unit K\) at matched time t=0\.5 in the reference frame; nodes 4\/9, elements 2\/8\./);
    expect(report.findings.join(" ")).toMatch(/Overlap: areaA 1, areaB 1, overlap 1, covered fractions 1 \/ 1/);
    expect(report.findings.join(" ")).toMatch(/Field difference \(A − B\): RMS .*; interpolation error estimate \(gradient-jump P1\) RMS 0, max 0; coverage fractions 1 \/ 1 alongside the error norms\./);
    expect(report.formula).toMatch(/P1 interpolation/);
    expect(report.assumptions.join(" ")).toMatch(/same linear field on different triangulations/);
    expect(report.exclusions.join(" ")).toMatch(/No 3D volume/);
  });

  it("masks a region removed from one model and reports unmapped samples separately", () => {
    const valuesA = [1, 2, 3, 4, 5, 6];
    const nodesA: [number, number][] = [[0, 0], [0.5, 0], [1, 0], [0, 1], [0.5, 1], [1, 1]];
    const elementsA: FieldElementInput[] = [
      { nodes: [0, 1, 4], region: "kept" }, { nodes: [0, 4, 3], region: "kept" },
      { nodes: [1, 2, 5], region: "removed" }, { nodes: [1, 5, 4], region: "removed" },
    ];
    const base: FieldDifferencesOptions = {
      runA: {
        id: "with-removed", nodes: nodesA, elements: elementsA,
        field: { name: "stress", unit: "MPa", values: valuesA },
      },
      runB: {
        id: "kept-only",
        nodes: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]],
        elements: [{ nodes: [0, 1, 2], region: "kept" }, { nodes: [0, 2, 3], region: "kept" }],
        field: { name: "stress", unit: "MPa", values: [1, 2, 5, 4] },
      },
    };
    const unmasked = compareFieldDifferences(base);
    expect(unmasked.overlap).toMatchObject({
      areaA: 1, areaB: 0.5, overlapArea: 0.5, uncoveredAreaA: 0.5, uncoveredAreaB: 0,
      coveredFractionA: 0.5, coveredFractionB: 1,
    });
    expect(unmasked.unmappedSamples).toMatchObject({
      totalSamples: 18, mappedSamples: 12, unmappedSamples: 6, unmappedFraction: 0.333333333333,
      unmappedAreaEstimate: 0.5, mappedAreaEstimate: 1,
    });
    expect(unmasked.unmappedSamples.examples.length).toBe(6);
    expect(unmasked.unmappedSamples.examples.every(example => example.direction === "A->B" && example.region === "removed")).toBe(true);
    expect(unmasked.regions).toEqual({ regionsA: ["kept", "removed"], regionsB: ["kept"], onlyInA: ["removed"], onlyInB: [], excludedRegions: [] });
    expect(unmasked.fieldDifference.available).toBe(true);
    expect(unmasked.fieldDifference.rmsDifference).toBeCloseTo(0, 12);
    expect(unmasked.fieldDifference.maxAbsoluteDifference).toBeCloseTo(0, 12);
    expect(unmasked.interpolationError.estimateRms).toBe(0);
    expect(unmasked.findings.join(" ")).toMatch(/Regions present only in runA: removed\./);
    expect(unmasked.findings.join(" ")).toMatch(/Unmapped samples: 6\/18 \(fraction 0\.333333333333; area estimate 0\.5; mapped area estimate 1\)\./);

    const masked = compareFieldDifferences({ ...base, mask: { excludeRegions: ["removed"] } });
    expect(masked.settings.excludeRegions).toEqual(["removed"]);
    expect(masked.overlap).toEqual({
      areaA: 0.5, areaB: 0.5, overlapArea: 0.5, uncoveredAreaA: 0, uncoveredAreaB: 0,
      coveredFractionA: 1, coveredFractionB: 1, maskedElementsA: 2, maskedElementsB: 0,
      maskedAreaA: 0.5, maskedAreaB: 0,
    });
    expect(masked.unmappedSamples).toMatchObject({
      totalSamples: 12, mappedSamples: 12, unmappedSamples: 0, unmappedFraction: 0,
      unmappedAreaEstimate: 0, mappedAreaEstimate: 1, examples: [],
    });
    expect(masked.regions).toEqual({ regionsA: ["kept"], regionsB: ["kept"], onlyInA: [], onlyInB: [], excludedRegions: ["removed"] });
    expect(masked.fieldDifference.rmsDifference).toBeCloseTo(0, 12);
    expect(masked.fieldDifference.maxAbsoluteDifference).toBeCloseTo(0, 12);
    expect(masked.interpolationError.estimateRms).toBe(0);
    expect(masked.findings.join(" ")).toMatch(/Masked excluded regions \[removed\]: runA 2 element\(s\)\/area 0\.5, runB 0 element\(s\)\/area 0\./);
    expect(masked.findings.join(" ")).toMatch(/Overlap: areaA 0\.5, areaB 0\.5, overlap 0\.5, covered fractions 1 \/ 1/);
  });

  it("separates interpolation error from a physical offset and supports deformed-coordinate mapping", () => {
    const coarseNodes: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const fine = fineSquareNodes();
    const quadraticA = coarseNodes.map(([x, y]) => x * y);
    const quadraticB = fine.map(([x, y]) => x * y + 0.5);
    const report = compareFieldDifferences({
      runA: {
        id: "coarse", nodes: coarseNodes,
        elements: [{ nodes: [0, 1, 2] }, { nodes: [0, 2, 3] }],
        field: { name: "pressure", unit: "Pa", values: quadraticA },
      },
      runB: {
        id: "fine", nodes: fine, elements: fineSquareElements(),
        field: { name: "pressure", unit: "Pa", values: quadraticB },
      },
    });
    expect(report.fieldDifference.available).toBe(true);
    expect(report.fieldDifference.rmsDifference).toBeGreaterThan(0.4);
    expect(report.fieldDifference.rmsDifference).toBeLessThan(0.7);
    expect(report.fieldDifference.meanAbsoluteDifference).toBeGreaterThan(0.3);
    expect(Math.abs(report.fieldDifference.maxDifferenceAt!.difference)).toBeCloseTo(report.fieldDifference.maxAbsoluteDifference!, 10);
    expect(report.fieldDifference.maxDifferenceAt!.difference).toBeLessThan(0);
    expect(report.interpolationError.estimateRms).toBeGreaterThan(0);
    expect(report.interpolationError.estimateMax).toBeGreaterThan(report.interpolationError.estimateRms!);
    expect(report.interpolationError.A.mappedSamples).toBe(6);
    expect(report.interpolationError.B.mappedSamples).toBe(24);
    expect(report.findings.join(" ")).toMatch(/interpolation error estimate \(gradient-jump P1\) RMS/);

    const noOffset = compareFieldDifferences({
      runA: {
        id: "coarse", nodes: coarseNodes,
        elements: [{ nodes: [0, 1, 2] }, { nodes: [0, 2, 3] }],
        field: { name: "pressure", unit: "Pa", values: quadraticA },
      },
      runB: {
        id: "fine", nodes: fine, elements: fineSquareElements(),
        field: { name: "pressure", unit: "Pa", values: fine.map(([x, y]) => x * y) },
      },
    });
    expect(noOffset.interpolationError.estimateRms).toBeCloseTo(report.interpolationError.estimateRms!, 10);
    expect(report.fieldDifference.rmsDifference!).toBeGreaterThan(noOffset.fieldDifference.rmsDifference! + 0.2);

    const constantNodes: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const constantElements: FieldElementInput[] = [{ nodes: [0, 1, 2] }, { nodes: [0, 2, 3] }];
    const constantField = [7, 7, 7, 7];
    const referenceFrame = compareFieldDifferences({
      frame: "reference",
      runA: {
        id: "A", nodes: constantNodes, deformedNodes: [[0.5, 0], [1.5, 0], [1.5, 1], [0.5, 1]],
        elements: constantElements, field: { name: "u", unit: "mm", values: constantField },
      },
      runB: { id: "B", nodes: constantNodes, elements: constantElements, field: { name: "u", unit: "mm", values: constantField } },
    });
    expect(referenceFrame.overlap.overlapArea).toBe(1);
    expect(referenceFrame.unmappedSamples.unmappedSamples).toBe(0);
    expect(referenceFrame.fieldDifference.maxAbsoluteDifference).toBeCloseTo(0, 12);
    expect(referenceFrame.findings.join(" ")).toMatch(/Reference frame selected: reference nodes define geometric mapping/);

    const deformedFrame = compareFieldDifferences({
      frame: "deformed",
      runA: {
        id: "A", nodes: constantNodes, deformedNodes: [[0.5, 0], [1.5, 0], [1.5, 1], [0.5, 1]],
        elements: constantElements, field: { name: "u", unit: "mm", values: constantField },
      },
      runB: { id: "B", nodes: constantNodes, elements: constantElements, field: { name: "u", unit: "mm", values: constantField } },
    });
    expect(deformedFrame.runs.A.coordinateSource).toBe("deformed");
    expect(deformedFrame.runs.B.coordinateSource).toBe("reference");
    expect(deformedFrame.overlap.overlapArea).toBe(0.5);
    expect(deformedFrame.overlap.coveredFractionA).toBe(0.5);
    expect(deformedFrame.overlap.coveredFractionB).toBe(0.5);
    expect(deformedFrame.overlap.uncoveredAreaA).toBe(0.5);
    expect(deformedFrame.overlap.uncoveredAreaB).toBe(0.5);
    expect(deformedFrame.unmappedSamples.unmappedSamples).toBeGreaterThan(0);
    expect(deformedFrame.fieldDifference.maxAbsoluteDifference).toBeCloseTo(0, 12);
    expect(deformedFrame.interpolationError.estimateRms).toBe(0);
    expect(deformedFrame.findings.join(" ")).toMatch(/Deformed-coordinate mapping selected: runA \/ runB has no deformedNodes and uses reference coordinates/);
  });

  it("validates input matching and exposes the read-class tool", async () => {
    const valid: FieldDifferencesOptions = {
      runA: {
        id: "A", nodes: [[0, 0], [1, 0], [0, 1]], elements: [{ nodes: [0, 1, 2] }],
        field: { name: "f", unit: "K", values: [0, 1, 2] },
      },
      runB: {
        id: "B", nodes: [[0, 0], [1, 0], [0, 1]], elements: [{ nodes: [0, 1, 2] }],
        field: { name: "f", unit: "K", values: [0, 1, 2] },
      },
    };
    expect(() => compareFieldDifferences(null as never)).toThrow(/must be an object/);
    expect(() => compareFieldDifferences({ ...valid, frame: "other" as never })).toThrow(/frame/);
    expect(() => compareFieldDifferences({ ...valid, timeTolerance: -1 })).toThrow(/timeTolerance/);
    expect(() => compareFieldDifferences({ ...valid, mask: [] as never })).toThrow(/mask/);
    expect(() => compareFieldDifferences({ ...valid, mask: { excludeRegions: ["a", "a"] } })).toThrow(/repeats a region/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, nodes: [[0, 0], [1, 0]] as never } })).toThrow(/3 to 5000/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, nodes: [[0, 0], [1, Number.NaN], [0, 1]] } })).toThrow(/nodes\[1\]\[1\]/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, deformedNodes: [[0, 0]] } })).toThrow(/deformedNodes must contain/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, elements: [] } })).toThrow(/at least one triangle/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, elements: [{ nodes: [0, 1, 1] }] } })).toThrow(/distinct node indices/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, elements: [{ nodes: [0, 1, 5] }] } })).toThrow(/valid integer node index/);
    expect(() => compareFieldDifferences({
      ...valid,
      runA: { ...valid.runA, nodes: [[0, 0], [1, 0], [2, 0]], elements: [{ nodes: [0, 1, 2] }] },
    })).toThrow(/zero area/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, field: { ...valid.runA.field, values: [0, 1] } } })).toThrow(/values must contain 3/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, field: { ...valid.runA.field, values: [0, 1, Number.NaN] } } })).toThrow(/finite number/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, field: { ...valid.runA.field, name: "" } } })).toThrow(/field.name/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, field: { ...valid.runA.field, unit: "" } } })).toThrow(/field.unit/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, time: Number.NaN } })).toThrow(/time/);
    expect(() => compareFieldDifferences({ ...valid, runB: { ...valid.runB, id: "A" } })).toThrow(/distinct ids/);
    expect(() => compareFieldDifferences({ ...valid, runB: { ...valid.runB, field: { ...valid.runB.field, name: "g" } } })).toThrow(/Field names differ/);
    expect(() => compareFieldDifferences({ ...valid, runB: { ...valid.runB, field: { ...valid.runB.field, unit: "C" } } })).toThrow(/Field units differ/);
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, time: 0 }, runB: { ...valid.runB, time: 1 } })).toThrow(/run times must match/);
    expect(() => compareFieldDifferences({ ...valid, mask: { excludeRegions: [] } })).not.toThrow();
    expect(() => compareFieldDifferences({ ...valid, runA: { ...valid.runA, elements: [{ nodes: [0, 1, 2], region: "all" }] }, mask: { excludeRegions: ["all"] } })).toThrow(/no elements left/);
    expect(() => compareFieldDifferences({ ...valid, runB: { ...valid.runB, elements: [] as never } })).toThrow(/at least one triangle/);
    expect(() => compareFieldDifferences({ ...valid, runB: { ...valid.runB, elements: [{ nodes: [0, 1, 2, 3] as never }] } })).toThrow(/exactly 3/);

    const tool = fieldDifferencesTool();
    expect(tool.name).toBe("app__run_field_differences");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { fieldDifference: { rmsDifference: number }; overlap: { overlapArea: number } };
    expect(output.overlap.overlapArea).toBe(0.5);
    expect(output.fieldDifference.rmsDifference).toBeCloseTo(0, 12);
  });

  it("reconstructs both values and coordinates for a masked peak sampled from B", async () => {
    const options: FieldDifferencesOptions = {
      frame: "deformed", mask: { excludeRegions: ["cut"] },
      runA: {
        id: "original", time: 0.25, modelRevision: "case-A",
        nodes: [[0, 0], [1, 0], [0, 1], [1, 1]],
        elements: [{ nodes: [1, 3, 2], region: "cut" }, { nodes: [0, 1, 2], region: "plate" }],
        field: { name: "T", unit: "K", values: [300, 300, 300, 900] },
      },
      runB: {
        id: "changed", time: 0.25, modelRevision: "case-B",
        nodes: [[2, 0], [3, 0], [2, 1]],
        deformedNodes: [[0, 0], [0.1, 0], [0, 0.1]],
        elements: [{ nodes: [0, 1, 2], region: "patch" }],
        field: { name: "T", unit: "K", values: [300, 300, 330] },
      },
    };
    const tool = fieldDifferencesTool();
    const report = await tool.invoke({ ...options }) as ReturnType<typeof compareFieldDifferences>;
    const peak = report.fieldDifference.maxDifferenceAt!;
    expect(peak).toMatchObject({
      direction: "B->A", valueA: 300, valueB: 320, difference: -20,
      sources: {
        A: { runId: "original", modelRevision: "case-A", elementIndex: 1, region: "plate", coordinateSource: "reference" },
        B: { runId: "changed", modelRevision: "case-B", elementIndex: 0, region: "patch", coordinateSource: "deformed" },
      },
    });
    for (const side of ["A", "B"] as const) {
      const source = peak.sources[side]!;
      expect(source).toMatchObject({ time: 0.25, fieldName: "T", unit: "K", nodeIndices: [0, 1, 2] });
      const interpolate = (data: number[]) => source.weights.reduce((sum, w, i) => sum + w * data[i], 0);
      expect(interpolate(source.nodalValues)).toBeCloseTo(peak[side === "A" ? "valueA" : "valueB"], 10);
      for (const axis of [0, 1]) {
        expect(interpolate(source.nodeCoordinates.map(p => p[axis]))).toBeCloseTo(peak.point[axis], 10);
      }
    }
    const reversed = compareFieldDifferences({ ...options, runA: options.runB, runB: options.runA });
    expect(reversed.fieldDifference.maxDifferenceAt).toMatchObject({
      direction: "A->B", difference: 20, sources: { A: peak.sources.B, B: peak.sources.A },
    });
  });

  it("distinguishes coincident source triangles and leaves undeclared metadata unknown", () => {
    const options: FieldDifferencesOptions = {
      runA: {
        nodes: [[0, 0], [1, 0], [0, 1], [0, 0], [1, 0], [0, 1]],
        elements: [{ nodes: [0, 1, 2] }, { nodes: [3, 4, 5] }],
        field: { name: "T", values: [0, 0, 0, 12, 12, 12] },
      },
      runB: {
        nodes: [[0, 0], [1, 0], [0, 1]], elements: [{ nodes: [0, 1, 2] }],
        field: { name: "T", unit: "K", values: [0, 0, 0] },
      },
    };
    const peak = compareFieldDifferences(options).fieldDifference.maxDifferenceAt!;
    expect(peak.sources.A).toMatchObject({
      elementIndex: 1, nodeIndices: [3, 4, 5], nodalValues: [12, 12, 12],
      runId: null, modelRevision: null, time: null, unit: null,
    });
    expect(peak.sources.B?.unit).toBe("K");
    expect(() => compareFieldDifferences({ ...options, runB: { ...options.runB, modelRevision: " " } }))
      .toThrow(/runB.modelRevision/);
  });
});

describe("field comparison evidence", () => {
  const options: FieldDifferencesOptions = {
    runA: {
      id: "</script><img src=x>", modelRevision: "plate & jig",
      nodes: [[0, 0], [1, 0], [0, 1]], elements: [{ nodes: [0, 1, 2] }],
      field: { name: "T", values: [0, 0, 0] },
    },
    runB: {
      nodes: [[0, 0], [0.6, 0], [0, 0.6]], elements: [{ nodes: [0, 1, 2] }],
      field: { name: "T", values: [0, 6, 0] },
    },
  };

  it("exports escaped, reproducible weighted sums for unequal coverage on request", async () => {
    const plain = compareFieldDifferences(options);
    expect(plain).not.toHaveProperty("html");
    const result = await fieldDifferencesTool().invoke({ ...options, includeHtml: true }) as typeof plain;
    const html = result.html!;
    expect(html).not.toContain("<img");
    expect(html).toContain("plate &amp; jig");
    expect(html).toContain("Original triangles");
    const twin = JSON.parse(html.split('id="report-data">')[1].split("</script>")[0]);
    expect(twin).toEqual(JSON.parse(JSON.stringify(plain)));
    const { aToB: a, bToA: b } = plain.fieldDifference.byDirection;
    expect(a.mappedSamples).toBe(1);
    expect(b.mappedSamples).toBe(3);
    const weight = a.sums.weight + b.sums.weight;
    expect(weight).toBeCloseTo(1 / 6 + 0.18, 14);
    expect(Math.sqrt((a.sums.weightedSquaredDifference + b.sums.weightedSquaredDifference) / weight))
      .toBeCloseTo(plain.fieldDifference.rmsDifference!, 11);
    expect((a.sums.weightedAbsoluteDifference + b.sums.weightedAbsoluteDifference) / weight)
      .toBeCloseTo(plain.fieldDifference.meanAbsoluteDifference!, 11);
    expect(() => compareFieldDifferences({ ...options, includeHtml: 1 as never })).toThrow(/includeHtml/);
  });

  it("retains provenance when a sliver of overlap has no mapped samples", () => {
    const report = compareFieldDifferences({
      ...options, includeHtml: true,
      runB: { ...options.runB, nodes: [[0.99, 0], [1.59, 0], [0.99, 0.6]] },
    });
    expect(report.overlap.overlapArea).toBeGreaterThan(0);
    expect(report.sources.A.modelRevision).toBe("plate & jig");
    expect(report.sources.B).toMatchObject({ runId: null, time: null, modelRevision: null });
    expect(report.fieldDifference.rmsDifference).toBeNull();
    expect(report.html).toContain("No mapped interior sample points");
    expect(report.html).not.toContain("overlap is empty");
    expect(report.html).not.toContain("Original triangles");
  });
});
