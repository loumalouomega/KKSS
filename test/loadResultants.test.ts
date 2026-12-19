import { describe, expect, it } from "vitest";
import {
  computeLoadResultants,
  loadResultantsTool,
  type LoadResultantsOptions,
  type ResultantFacet,
  type ResultantNode,
  type Vec3,
} from "../app/main/services/workflows/loadResultants";

const cos30 = Math.cos(Math.PI / 6);
const sin30 = 0.5;

function tiltedPlate(): LoadResultantsOptions {
  const nodes: ResultantNode[] = [
    { id: 1, x: 0, y: 0, z: 0 },
    { id: 2, x: 1, y: 0, z: 0 },
    { id: 3, x: 1, y: cos30, z: sin30 },
    { id: 4, x: 0, y: cos30, z: sin30 },
  ];
  const u: Vec3 = [1, 0, 0];
  const v: Vec3 = [0, cos30, sin30];
  const n: Vec3 = [0, -sin30, cos30];
  return {
    nodes,
    facets: [{ nodes: [1, 2, 3, 4], region: "plate", side: "positive" }],
    loads: [{ region: "plate", kind: "pressure", pressure: 1000 }],
    origin: [0, 0, 0],
    localFrame: { axes: [u, v, n] },
    forceUnit: "N",
    lengthUnit: "m",
  };
}

function cube(): { nodes: ResultantNode[]; facets: ResultantFacet[]; regions: string[] } {
  const nodes: ResultantNode[] = [
    { id: 1, x: 0, y: 0, z: 0 }, { id: 2, x: 1, y: 0, z: 0 }, { id: 3, x: 1, y: 1, z: 0 }, { id: 4, x: 0, y: 1, z: 0 },
    { id: 5, x: 0, y: 0, z: 1 }, { id: 6, x: 1, y: 0, z: 1 }, { id: 7, x: 1, y: 1, z: 1 }, { id: 8, x: 0, y: 1, z: 1 },
  ];
  const faces: Array<{ region: string; nodes: number[] }> = [
    { region: "z-", nodes: [1, 4, 3, 2] },
    { region: "z+", nodes: [5, 6, 7, 8] },
    { region: "y-", nodes: [1, 2, 6, 5] },
    { region: "y+", nodes: [4, 8, 7, 3] },
    { region: "x-", nodes: [1, 5, 8, 4] },
    { region: "x+", nodes: [2, 3, 7, 6] },
  ];
  return {
    nodes,
    facets: faces.map(face => ({ nodes: face.nodes, region: face.region, side: "positive" })),
    regions: faces.map(face => face.region),
  };
}

describe("load resultants", () => {
  it("integrates a tilted pressure patch and reports global and local resultants", () => {
    const report = computeLoadResultants(tiltedPlate());
    expect(report.regions).toHaveLength(1);
    const region = report.regions[0];
    expect(region).toMatchObject({ region: "plate", facetCount: 1, totalArea: 1, loadedFraction: 1 });
    const force = region.forceGlobal;
    expect(force[0]).toBeCloseTo(0, 10);
    expect(force[1]).toBeCloseTo(500, 9);
    expect(force[2]).toBeCloseTo(-1000 * cos30, 9);
    const moment = region.momentGlobal;
    expect(moment[0]).toBeCloseTo(-500, 9);
    expect(moment[1]).toBeCloseTo(1000 * cos30 * 0.5, 9);
    expect(moment[2]).toBeCloseTo(250, 9);
    expect(region.forceLocal).toEqual([0, 0, -1000]);
    expect(region.momentLocal![0]).toBeCloseTo(-500, 8);
    expect(region.momentLocal![1]).toBeCloseTo(500, 8);
    expect(region.momentLocal![2]).toBeCloseTo(0, 8);
    expect(report.total.forceGlobal).toEqual(force);
    expect(report.total.momentGlobal).toEqual(moment);
    expect(report.units).toEqual({ force: "N", length: "m" });
    expect(report.localFrame?.axes).toEqual([[1, 0, 0], [0, cos30, sin30], [0, -sin30, cos30]]);
    expect(report.formula).toMatch(/p n_out/);
    expect(report.assumptions.join(" ")).toMatch(/side: "positive"/);
    expect(report.exclusions.join(" ")).toMatch(/never re-oriented/);
  });

  it("gives zero net force and moment for a closed cube under uniform pressure", () => {
    const { nodes, facets, regions } = cube();
    const report = computeLoadResultants({
      nodes,
      facets,
      loads: regions.map(region => ({ region, kind: "pressure" as const, pressure: 5 })),
    });
    expect(report.total.totalArea).toBeCloseTo(6, 12);
    expect(report.total.forceGlobal[0]).toBeCloseTo(0, 10);
    expect(report.total.forceGlobal[1]).toBeCloseTo(0, 10);
    expect(report.total.forceGlobal[2]).toBeCloseTo(0, 10);
    expect(report.total.momentGlobal[0]).toBeCloseTo(0, 10);
    expect(report.total.momentGlobal[1]).toBeCloseTo(0, 10);
    expect(report.total.momentGlobal[2]).toBeCloseTo(0, 10);
    expect(report.regions.find(region => region.region === "z+")!.forceGlobal).toEqual([0, 0, -5]);
    expect(report.regions.find(region => region.region === "z-")!.forceGlobal).toEqual([0, 0, 5]);
    expect(report.closedSurface).toMatchObject({
      closed: true, edgeCount: 12, unpairedEdgeCount: 0, windingMismatchEdgeCount: 0,
      consistentOrientation: true, outwardOrientation: true,
    });
    expect(report.closedSurface.signedVolume).toBeCloseTo(1, 12);
    expect(report.invertedFaces).toEqual([]);
    expect(report.findings).toEqual([]);
  });

  it("flags a globally inward closed surface without flipping it", () => {
    const { nodes, facets, regions } = cube();
    const reversed = facets.map(facet => ({ ...facet, nodes: [...facet.nodes].reverse() }));
    const report = computeLoadResultants({
      nodes,
      facets: reversed,
      loads: regions.map(region => ({ region, kind: "pressure" as const, pressure: 5 })),
    });
    expect(report.closedSurface.closed).toBe(true);
    expect(report.closedSurface.consistentOrientation).toBe(true);
    expect(report.closedSurface.signedVolume).toBeCloseTo(-1, 12);
    expect(report.closedSurface.outwardOrientation).toBe(false);
    expect(report.closedSurface.reason).toMatch(/oriented inward/);
    expect(report.findings.join(" ")).toMatch(/oriented inward/);
    expect(report.total.forceGlobal.map(value => Math.abs(value))).toEqual([0, 0, 0]);
  });

  it("flips pressure with the shell side and flags facets opposing a normalReference", () => {
    const base: LoadResultantsOptions = {
      nodes: [
        { id: 1, x: 0, y: 0, z: 0 }, { id: 2, x: 1, y: 0, z: 0 },
        { id: 3, x: 1, y: 1, z: 0 }, { id: 4, x: 0, y: 1, z: 0 },
      ],
      facets: [{ nodes: [1, 2, 3, 4], region: "top", side: "positive" }],
      loads: [{ region: "top", kind: "pressure", pressure: 10, normalReference: [0, 0, 1] }],
    };
    const positive = computeLoadResultants(base);
    expect(positive.total.forceGlobal).toEqual([0, 0, -10]);
    expect(positive.invertedFaces).toEqual([]);

    const negativeSide = computeLoadResultants({
      ...base,
      facets: [{ ...base.facets[0], side: "negative" }],
    });
    expect(negativeSide.total.forceGlobal).toEqual([0, 0, 10]);
    expect(negativeSide.invertedFaces).toHaveLength(1);
    expect(negativeSide.invertedFaces[0]).toMatchObject({ facetIndex: 0, dot: -1, referenceNormal: [0, 0, 1] });
    expect(negativeSide.findings.join(" ")).toMatch(/flagged, not flipped/);

    const reversed = computeLoadResultants({
      ...base,
      facets: [{ nodes: [1, 4, 3, 2], region: "top", side: "positive" }],
    });
    expect(reversed.total.forceGlobal).toEqual([0, 0, 10]);
    expect(reversed.invertedFaces).toHaveLength(1);
    expect(reversed.findings.join(" ")).toMatch(/opposes the declared reference normal/);
  });

  it("transforms local traction components and reports moments about the chosen origin", () => {
    const axes: [Vec3, Vec3, Vec3] = [[0, 1, 0], [-1, 0, 0], [0, 0, 1]];
    const report = computeLoadResultants({
      nodes: [
        { id: "a", x: 0, y: 0, z: 0 }, { id: "b", x: 1, y: 0, z: 0 }, { id: "c", x: 0, y: 1, z: 0 },
      ],
      facets: [{ nodes: ["a", "b", "c"], region: "patch" }],
      loads: [{ region: "patch", kind: "traction", traction: [10, 0, 0], tractionFrame: "local" }],
      localFrame: { axes },
      origin: [1 / 3, 1 / 3, 0],
    });
    const region = report.regions[0];
    expect(region.totalArea).toBeCloseTo(0.5, 12);
    expect(region.forceGlobal[0]).toBeCloseTo(0, 12);
    expect(region.forceGlobal[1]).toBeCloseTo(5, 12);
    expect(region.forceGlobal[2]).toBeCloseTo(0, 12);
    expect(region.forceLocal).toEqual([5, 0, 0]);
    expect(region.momentGlobal.map(value => Math.abs(value))).toEqual([0, 0, 0]);
    expect(region.momentLocal).toEqual([0, 0, 0]);

    const shifted = computeLoadResultants({
      ...{
        nodes: [
          { id: "a", x: 0, y: 0, z: 0 }, { id: "b", x: 1, y: 0, z: 0 }, { id: "c", x: 0, y: 1, z: 0 },
        ],
        facets: [{ nodes: ["a", "b", "c"], region: "patch" }],
        loads: [{ region: "patch", kind: "traction", traction: [10, 0, 0] }],
      },
    });
    expect(shifted.total.momentGlobal[2]).toBeCloseTo(-5 / 3, 10);
  });

  it("flags partial or mismatched coverage, missing load regions and degenerate facets", () => {
    const plate = tiltedPlate();
    const report = computeLoadResultants({
      nodes: [...plate.nodes, { id: 5, x: 2, y: 0, z: 0 }],
      facets: [...plate.facets, { nodes: [1, 2, 5], region: "degenerate" }],
      loads: [{ region: "plate", kind: "pressure", pressure: 100 }],
      coverage: [
        { region: "plate", expectedArea: 2, tolerancePercent: 1 },
        { region: "other", expectedArea: 1 },
      ],
    });
    expect(report.coverage[0]).toMatchObject({ region: "plate", actualArea: 1, expectedArea: 2, areaOk: false, loadApplied: true, ok: false });
    expect(report.coverage[0].relativeErrorPercent).toBeCloseTo(-50, 8);
    expect(report.coverage[0].reason).toMatch(/differs from expected/);
    expect(report.coverage[1]).toMatchObject({ region: "other", actualArea: 0, areaOk: false, loadApplied: false, ok: false });
    expect(report.coverage[1].reason).toMatch(/no facets/);
    expect(report.findings.join(" ")).toMatch(/Coverage check for region "plate" failed/);
    expect(report.findings.join(" ")).toMatch(/Facet 1 in region "degenerate" has zero area and was skipped/);
    expect(report.regions.find(region => region.region === "degenerate")).toBeUndefined();

    const noLoad = computeLoadResultants({
      ...plate,
      loads: [{ region: "plate", kind: "pressure", pressure: 100 }],
      coverage: [{ region: "plate", expectedArea: 1 }],
    });
    expect(noLoad.coverage[0]).toMatchObject({ ok: true, areaOk: true, loadApplied: true });

    const unloaded = computeLoadResultants({
      ...plate,
      loads: [{ region: "missing-region", kind: "pressure", pressure: 100 }],
      coverage: [{ region: "plate", expectedArea: 1 }],
    });
    expect(unloaded.coverage[0]).toMatchObject({ areaOk: true, loadApplied: false, ok: false });
    expect(unloaded.coverage[0].reason).toMatch(/no load is assigned/);
    expect(unloaded.findings.join(" ")).toMatch(/Load region "missing-region" matched no facets/);
    expect(unloaded.total.forceGlobal).toEqual([0, 0, 0]);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const plate = tiltedPlate();
    expect(() => computeLoadResultants({ ...plate, nodes: [...plate.nodes, { id: 1, x: 0, y: 0, z: 0 }] })).toThrow(/Duplicate node/);
    expect(() => computeLoadResultants({ ...plate, facets: [{ nodes: [1, 2, 99], region: "plate" }] })).toThrow(/unknown node/);
    expect(() => computeLoadResultants({
      ...plate,
      localFrame: { axes: [[1, 0, 0], [0, 1, 0], [0, 0, -1]] },
    })).toThrow(/right-handed/);
    expect(() => computeLoadResultants({
      ...plate,
      localFrame: { axes: [[2, 0, 0], [0, 1, 0], [0, 0, 1]] },
    })).toThrow(/unit vector/);
    expect(() => computeLoadResultants({
      ...plate,
      loads: [{ region: "plate", kind: "traction", traction: [1, 0, 0], tractionFrame: "local" }],
      localFrame: undefined,
    })).toThrow(/localFrame/);
    expect(() => computeLoadResultants({
      ...plate,
      loads: [{ region: "plate", kind: "pressure", pressure: 1, normalReference: [0, 0, 0] }],
    })).toThrow(/non-zero/);
    expect(() => computeLoadResultants({
      ...plate,
      coverage: [{ region: "plate", expectedArea: 0 }],
    })).toThrow(/expectedArea/);
    expect(() => computeLoadResultants({
      ...plate,
      facets: [{ nodes: [1, 2, 2], region: "bad" }],
    })).toThrow(/repeats a node id/);

    const tool = loadResultantsTool();
    expect(tool.name).toBe("app__run_load_resultants");
    const result = await tool.invoke(tiltedPlate() as unknown as Record<string, unknown>) as { total: { forceGlobal: Vec3 } };
    expect(result.total.forceGlobal[1]).toBeCloseTo(500, 9);
  });
});
