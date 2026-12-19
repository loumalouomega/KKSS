import { describe, expect, it } from "vitest";
import {
  nonmatchingInterfaceTool,
  verifyNonmatchingInterface,
  type InterfaceFacetInput,
  type NonmatchingInterfaceOptions,
} from "../app/main/services/workflows/nonmatchingInterface";

function gridQuads(): InterfaceFacetInput[] {
  const cells = [
    { id: "s1", x0: 0, y0: 0 },
    { id: "s2", x0: 0.5, y0: 0 },
    { id: "s3", x0: 0, y0: 0.5 },
    { id: "s4", x0: 0.5, y0: 0.5 },
  ];
  return cells.map(cell => ({
    id: cell.id,
    nodes: [
      [cell.x0, cell.y0, 0], [cell.x0 + 0.5, cell.y0, 0],
      [cell.x0 + 0.5, cell.y0 + 0.5, 0], [cell.x0, cell.y0 + 0.5, 0],
    ],
    traction: [0, 0, 10],
    velocity: [0.001, 0.001, 0.002],
  }));
}

describe("nonmatching interface verification", () => {
  it("passes a conservative coarsening mapping with complete coverage, matching units/normals and conserved resultants/work", () => {
    const options: NonmatchingInterfaceOptions = {
      source: {
        units: { length: "m", traction: "Pa" },
        facets: gridQuads(),
      },
      target: {
        units: { length: "m", traction: "Pa" },
        facets: [{
          id: "t1",
          nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
          traction: [0, 0, 10], velocity: [0.001, 0.001, 0.002],
        }],
      },
      mapping: {
        method: "conservative",
        transfers: [{ target: "t1", weights: [{ source: "s1", weight: 0.25 }, { source: "s2", weight: 0.25 }, { source: "s3", weight: 0.25 }, { source: "s4", weight: 0.25 }] }],
      },
    };
    const report = verifyNonmatchingInterface(options);
    expect(report.settings).toEqual({ tolerance: 1e-6, normalTolerance: 0.9, origin: [0, 0, 0], method: "conservative" });
    expect(report.source).toMatchObject({ id: "source", facetCount: 4, totalArea: 1 });
    expect(report.source.units).toEqual({ length: "m", traction: "Pa" });
    expect(report.source.flippedFacetIds).toEqual([]);
    expect(report.source.facets.map(facet => facet.mapped)).toEqual([true, true, true, true]);
    expect(report.target).toMatchObject({ id: "target", facetCount: 1, totalArea: 1, flippedFacetIds: [] });
    expect(report.target.facets[0]).toMatchObject({ id: "t1", area: 1, centroid: [0.5, 0.5, 0], unitNormal: [0, 0, 1], mapped: true });
    expect(report.units).toEqual({ status: "match", compatible: true, mismatches: [], findings: [] });
    expect(report.normals).toEqual({
      sourcePatchNormal: [0, 0, 1], targetPatchNormal: [0, 0, 1],
      alignment: 1, aligned: true, flippedFacetIds: { source: [], target: [] },
    });
    expect(report.coverage).toMatchObject({
      sourceArea: 1, targetArea: 1, overlapArea: 1,
      uncoveredSourceArea: 0, uncoveredTargetArea: 0,
      sourceCoveredFraction: 1, targetCoveredFraction: 1,
      unmappedSourceFacets: [], unmappedTargetFacets: [], planeSeparation: 0, complete: true,
    });
    expect(report.mapping).toMatchObject({
      method: "conservative", targetRows: 1, referencedSourceCount: 4,
      unmappedTargets: [], unmappedSources: [], complete: true,
    });
    expect(report.mapping.rowSums).toEqual([{ target: "t1", rowSum: 1 }]);
    expect(report.constantReproduction).toEqual({
      passed: true, tolerance: 1e-6, maxError: 0, worstTarget: null, failedTargets: [],
    });
    expect(report.linearReproduction).toMatchObject({
      passed: true, tolerance: 1e-6, maxError: 0, worstTarget: null, failedTargets: [],
      absoluteTolerance: 5e-7, characteristicLength: 0.5, maxAbsoluteError: 0, maxRelativeError: 0,
      axisMaxError: [0, 0, 0],
    });
    expect(report.conservation.force).toEqual({
      available: true, source: [0, 0, 10], target: [0, 0, 10], residual: [0, 0, 0],
      residualMagnitude: 0, sourceMagnitude: 10, targetMagnitude: 10, relativeResidual: 0, passed: true,
    });
    expect(report.conservation.moment).toEqual({
      available: true, source: [5, -5, 0], target: [5, -5, 0], residual: [0, 0, 0],
      residualMagnitude: 0, sourceMagnitude: expect.closeTo(Math.sqrt(50), 8),
      targetMagnitude: expect.closeTo(Math.sqrt(50), 8), relativeResidual: 0, passed: true,
    });
    expect(report.conservation.work).toEqual({
      available: true, source: 0.02, target: 0.02, residual: 0, relativeResidual: 0, passed: true,
    });
    expect(report.conservation).toMatchObject({ passed: true, reasons: [] });
    expect(report.allChecksPassed).toBe(true);
    expect(report.findings.join(" ")).toMatch(/Interface coverage complete: overlap area 1/);
    expect(report.findings.join(" ")).toMatch(/Conservation passed: force, moment about origin, and interface work/);
    expect(report.findings.join(" ")).toMatch(/Conservative mapping comparison: constant reproduction passed, linear reproduction passed, conservation passed\./);
    expect(report.formula).toMatch(/Σ_s W_ts ≈ 1/);
    expect(report.assumptions.join(" ")).toMatch(/convex planar polygons/);
    expect(report.exclusions.join(" ")).toMatch(/No solver, mesh projector/);
  });

  it("reports an in-plane offset patch's uncovered area, unit mismatch, flipped target normal, failed mapping reproduction and unavailable conservation", () => {
    const report = verifyNonmatchingInterface({
      source: {
        units: { length: "m", traction: "Pa" },
        referenceNormal: [0, 0, 1],
        facets: [{ id: "s1", nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }],
      },
      target: {
        units: { length: "mm", traction: "Pa" },
        referenceNormal: [0, 0, 1],
        facets: [{ id: "t1", nodes: [[0.25, 0, 0], [0.25, 1, 0], [1.25, 1, 0], [1.25, 0, 0]] }],
      },
      mapping: {
        method: "consistent",
        transfers: [{ target: "t1", weights: [{ source: "s1", weight: 0.8 }] }],
      },
    });
    expect(report.units).toMatchObject({
      status: "mismatch", compatible: false,
      mismatches: ['length: source "m" vs target "mm".'],
    });
    expect(report.units.findings).toEqual([]);
    expect(report.normals).toMatchObject({
      sourcePatchNormal: [0, 0, 1], targetPatchNormal: [0, 0, -1],
      alignment: -1, aligned: false, flippedFacetIds: { source: [], target: ["t1"] },
    });
    expect(report.coverage).toMatchObject({
      sourceArea: 1, targetArea: 1, overlapArea: 0.75,
      uncoveredSourceArea: 0.25, uncoveredTargetArea: 0.25,
      sourceCoveredFraction: 0.75, targetCoveredFraction: 0.75,
      unmappedSourceFacets: [], unmappedTargetFacets: [], planeSeparation: 0, complete: false,
    });
    expect(report.mapping.complete).toBe(true);
    expect(report.mapping.rowSums).toEqual([{ target: "t1", rowSum: 0.8 }]);
    expect(report.constantReproduction).toMatchObject({
      passed: false, maxError: 0.2, worstTarget: "t1",
      failedTargets: [{ target: "t1", error: 0.2, expected: 1, actual: 0.8 }],
    });
    expect(report.linearReproduction).toMatchObject({
      passed: false, worstTarget: "t1", maxAbsoluteError: 0.35, maxRelativeError: 1.4,
    });
    expect(report.linearReproduction.failedTargets).toHaveLength(2);
    expect(report.conservation.force).toMatchObject({
      available: false, passed: null, reason: "Source facets have no traction vectors; force/moment conservation is unavailable.",
      source: null, target: null,
    });
    expect(report.conservation.work).toMatchObject({ available: false, passed: null, reason: "Source facets have no velocity vectors; interface work conservation is unavailable." });
    expect(report.conservation).toMatchObject({ passed: null });
    expect(report.allChecksPassed).toBe(false);
    expect(report.findings.join(" ")).toMatch(/Unit mismatch \(length: source "m" vs target "mm"\.\)/);
    expect(report.findings.join(" ")).toMatch(/Target patch has 1 facet\(s\) whose normal opposes its reference normal: t1\./);
    expect(report.findings.join(" ")).toMatch(/Source and target patch normals are misaligned \(alignment -1 < normalTolerance 0\.9\)\./);
    expect(report.findings.join(" ")).toMatch(/Interface coverage incomplete: source covered 0\.75 \(uncovered area 0\.25\), target covered 0\.75 \(uncovered area 0\.25\)\./);
    expect(report.findings.join(" ")).toMatch(/Constant field reproduction failed: max \|rowSum − 1\| = 0\.2 \(tolerance 0\.000001\) at target t1\./);
    expect(report.findings.join(" ")).toMatch(/Linear field reproduction failed: max coordinate residual 0\.35 \(relative 1\.4, tolerance 0\.000001\) at target t1\./);
    expect(report.findings.join(" ")).toMatch(/Consistent mapping comparison: constant reproduction failed, linear reproduction failed, conservation unavailable\./);
  });

  it("flags completely unmapped facets, missing mapping rows, non-aligned normals and partial units", () => {
    const unmapped = verifyNonmatchingInterface({
      source: {
        units: { length: "m" },
        facets: [{ id: "s1", nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }],
      },
      target: {
        units: { length: "m" },
        facets: [{ id: "t1", nodes: [[3, 0, 0], [4, 0, 0], [4, 1, 0], [3, 1, 0]] }],
      },
      mapping: { method: "consistent", transfers: [{ target: "t1", weights: [{ source: "s1", weight: 1 }] }] },
    });
    expect(unmapped.coverage).toMatchObject({
      overlapArea: 0, uncoveredSourceArea: 1, uncoveredTargetArea: 1,
      sourceCoveredFraction: 0, targetCoveredFraction: 0,
      unmappedSourceFacets: [{ id: "s1", area: 1, overlapArea: 0, coveredFraction: 0 }],
      unmappedTargetFacets: [{ id: "t1", area: 1, overlapArea: 0, coveredFraction: 0 }],
      complete: false,
    });
    expect(unmapped.units.status).toBe("match");
    expect(unmapped.findings.join(" ")).toMatch(/Source facets with no target overlap: s1\./);
    expect(unmapped.findings.join(" ")).toMatch(/Target facets with no source overlap: t1\./);
    expect(unmapped.conservation.force.available).toBe(false);

    const missingRow = verifyNonmatchingInterface({
      source: {
        units: { length: "m", traction: "Pa" },
        facets: [{ id: "s1", nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], traction: [0, 0, 1], velocity: [0, 0, 1] }],
      },
      target: {
        facets: [
          { id: "t1", nodes: [[0, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [0, 1, 0]] },
          { id: "t2", nodes: [[0.5, 0, 0], [1, 0, 0], [1, 1, 0], [0.5, 1, 0]] },
        ],
      },
      mapping: { method: "conservative", transfers: [{ target: "t1", weights: [{ source: "s1", weight: 1 }] }] },
    });
    expect(missingRow.units).toMatchObject({ status: "partial", compatible: false });
    expect(missingRow.units.findings).toEqual([
      "length unit is declared on only one patch (m vs target undeclared).",
      "traction unit is declared on only one patch (Pa vs target undeclared).",
    ]);
    expect(missingRow.mapping).toMatchObject({
      targetRows: 1, referencedSourceCount: 1, unmappedTargets: ["t2"], unmappedSources: [], complete: false,
    });
    expect(missingRow.target.facets.map(facet => ({ id: facet.id, mapped: facet.mapped }))).toEqual([
      { id: "t1", mapped: true }, { id: "t2", mapped: false },
    ]);
    expect(missingRow.coverage.complete).toBe(true);
    expect(missingRow.findings.join(" ")).toMatch(/Mapping leaves target facets without a transfer row: t2\./);
    expect(missingRow.conservation.force.available).toBe(true);
    expect(missingRow.conservation.force.target).toEqual([0, 0, 0.5]);
    expect(missingRow.conservation.force.source).toEqual([0, 0, 1]);
    expect(missingRow.conservation.force.passed).toBe(false);
    expect(missingRow.conservation.passed).toBe(false);

    const tractionPartial = verifyNonmatchingInterface({
      source: {
        facets: [
          { id: "s1", nodes: [[0, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [0, 1, 0]], traction: [0, 0, 1], velocity: [0, 0, 1] },
          { id: "s2", nodes: [[0.5, 0, 0], [1, 0, 0], [1, 1, 0], [0.5, 1, 0]] },
        ],
      },
      target: { facets: [{ id: "t1", nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }] },
      mapping: { method: "consistent", transfers: [{ target: "t1", weights: [{ source: "s1", weight: 0.5 }, { source: "s2", weight: 0.5 }] }] },
    });
    expect(tractionPartial.conservation.force).toMatchObject({
      available: false, reason: "Source traction vectors are provided on only some facets; force/moment conservation is unavailable.",
    });
    expect(tractionPartial.conservation.work).toMatchObject({
      available: false, reason: "Source velocity vectors are provided on only some facets; interface work conservation is unavailable.",
    });
    expect(tractionPartial.units.status).toBe("undeclared");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: NonmatchingInterfaceOptions = {
      source: { facets: [{ nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }] },
      target: { facets: [{ nodes: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }] },
      mapping: { method: "consistent", transfers: [{ target: "facet-1", weights: [{ source: "facet-1", weight: 1 }] }] },
    };
    expect(() => verifyNonmatchingInterface(null as never)).toThrow(/must be an object/);
    expect(() => verifyNonmatchingInterface({ ...valid, tolerance: -1 })).toThrow(/tolerance/);
    expect(() => verifyNonmatchingInterface({ ...valid, normalTolerance: 2 })).toThrow(/normalTolerance/);
    expect(() => verifyNonmatchingInterface({ ...valid, origin: [1, 2] as never })).toThrow(/origin/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { facets: [] } })).toThrow(/at least one facet/);
    expect(() => verifyNonmatchingInterface({
      ...valid,
      source: { facets: [{ id: "a", nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }, { id: "a", nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }] },
    })).toThrow(/duplicate id/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { facets: [{ nodes: [[0, 0, 0], [1, 0, 0]] as never }] } })).toThrow(/3 to 8 points/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { facets: [{ nodes: [[0, 0, 0], [1, 0, 0], [2, 0, 0]] }] } })).toThrow(/zero area/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { facets: [{ nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], traction: [1, 0] as never }] } })).toThrow(/traction/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { units: { length: "" }, facets: valid.source.facets } })).toThrow(/units.length/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { units: { temperature: "K" } as never, facets: valid.source.facets } })).toThrow(/supports length and traction only/);
    expect(() => verifyNonmatchingInterface({ ...valid, source: { referenceNormal: [0, 0, 0], facets: valid.source.facets } })).toThrow(/non-zero vector/);
    expect(() => verifyNonmatchingInterface({ ...valid, mapping: { method: "other" as never, transfers: valid.mapping.transfers } })).toThrow(/mapping.method/);
    expect(() => verifyNonmatchingInterface({ ...valid, mapping: { method: "consistent", transfers: [] } })).toThrow(/at least one target row/);
    expect(() => verifyNonmatchingInterface({ ...valid, mapping: { method: "consistent", transfers: [{ target: "missing", weights: [{ source: "facet-1", weight: 1 }] }] } })).toThrow(/unknown target/);
    expect(() => verifyNonmatchingInterface({ ...valid, mapping: { method: "consistent", transfers: [{ target: "facet-1", weights: [{ source: "missing", weight: 1 }] }] } })).toThrow(/unknown source/);
    expect(() => verifyNonmatchingInterface({ ...valid, mapping: { method: "consistent", transfers: [{ target: "facet-1", weights: [{ source: "facet-1", weight: Number.NaN }] }] } })).toThrow(/weight/);
    expect(() => verifyNonmatchingInterface({
      ...valid,
      mapping: { method: "consistent", transfers: [{ target: "facet-1", weights: [{ source: "facet-1", weight: 1 }] }, { target: "facet-1", weights: [{ source: "facet-1", weight: 1 }] }] },
    })).toThrow(/repeats target/);

    const tool = nonmatchingInterfaceTool();
    expect(tool.name).toBe("app__run_nonmatching_interface");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { allChecksPassed: boolean; mapping: { complete: boolean }; coverage: { complete: boolean } };
    expect(output.coverage.complete).toBe(true);
    expect(output.mapping.complete).toBe(true);
    expect(output.allChecksPassed).toBe(true);
  });
});
