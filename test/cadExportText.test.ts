import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { baseStemOf, deviationMaxOf, fixupGeoUnrolledXao, h5CompanionName, meshingResultMessage, overwriteExistingMessage, partitionStatusText, partitionStemOf, rewriteCompanionReference, xaoCompanionName } from "../app/main/services/cadExportText";
import type { PartitionReport } from "../cad/src/mdpaPartition";
import type { MeshResult } from "../cad/src/gmshService";

const join = (...parts: string[]) => path.join(...parts);

describe("companion fix-ups", () => {
  it("names the .xao beside the chosen geo path and repoints the Merge stub", () => {
    expect(xaoCompanionName(join("out", "case.geo_unrolled"))).toBe("case.geo_unrolled.xao");
    const text = 'Merge "case.xao";\nCall "case.geo_unrolled";';
    expect(fixupGeoUnrolledXao(text, "case.geo_unrolled.xao")).toBe('Merge "case.geo_unrolled.xao";\nCall "case.geo_unrolled";');
    expect(fixupGeoUnrolledXao("no merge here", "x.xao")).toBe("no merge here");
  });

  it("names the .h5 beside the chosen xdmf path (same stem) and rewrites every reference", () => {
    expect(h5CompanionName(join("out", "case.xdmf"))).toBe("case.h5");
    expect(h5CompanionName(join("out", "case.post.xdmf"))).toBe("case.post.h5");
    const text = '<DataItem Name="mesh" File="mesh_h5.h5"/><DataItem File="mesh_h5.h5"/>';
    expect(rewriteCompanionReference(text, "mesh_h5.h5", "case.h5")).toBe('<DataItem Name="mesh" File="case.h5"/><DataItem File="case.h5"/>');
    expect(rewriteCompanionReference(text, "absent.h5", "case.h5")).toBe(text);
  });
});

describe("meshingResultMessage / deviationMaxOf", () => {
  const base = (): MeshResult => ({
    positions: new Float32Array([1, 2, 3]),
    indices: new Uint32Array([0, 1, 2]),
    edges: new Uint32Array([0, 1]),
    elementGroups: [],
    nodeCount: 1,
    elementCount: 1,
    mshText: "",
    engineUsed: "gmsh",
    warnings: [],
    conformalApplied: false,
  }) as MeshResult;

  const decode = (b64: string): number[] => [...Buffer.from(b64, "base64")];

  it("encodes buffers and omits absent optional blocks", () => {
    const msg = meshingResultMessage(base(), "req-1", 42);
    expect(msg.type).toBe("meshingResult");
    expect(msg.requestId).toBe("req-1");
    expect(msg.elapsedMs).toBe(42);
    expect(decode(msg.positions)).toEqual([...Buffer.from(new Float32Array([1, 2, 3]).buffer)]);
    expect(msg).not.toHaveProperty("boundaryLayers");
    expect(msg).not.toHaveProperty("tetIndices");
    expect(msg).not.toHaveProperty("octree");
    expect(msg.constraintLinks).toBeUndefined();
    expect(msg.worstElements).toBeUndefined();
  });

  it("forwards present engine blocks and re-encodes worst elements", () => {
    const result = base();
    result.tetIndices = new Uint32Array([1, 2, 3, 4]);
    result.octree = { level: 3 } as unknown as MeshResult["octree"];
    result.worstElements = { indices: new Uint32Array([9]), threshold: 0.2, shownCount: 1, belowThresholdCount: 5 };
    const msg = meshingResultMessage(result, "req-2", 7);
    expect(decode(msg.tetIndices!)).toEqual([...Buffer.from(new Uint32Array([1, 2, 3, 4]).buffer)]);
    expect(msg.octree).toEqual({ level: 3 });
    expect(msg.worstElements?.threshold).toBe(0.2);
    expect(msg.worstElements?.belowThresholdCount).toBe(5);
    expect(decode(msg.worstElements!.indices)).toEqual([...Buffer.from(new Uint32Array([9]).buffer)]);
  });

  it("deviationMaxOf floors at the tolerance and ignores non-finite distances", () => {
    expect(deviationMaxOf([0.1, 0.3, 0.2], 0.25)).toBe(0.3);
    expect(deviationMaxOf([0.1], 0.25)).toBe(0.25);
    expect(deviationMaxOf([Number.NaN, Number.POSITIVE_INFINITY, 0.4], 0)).toBe(0.4);
    expect(deviationMaxOf([], 0.5)).toBe(0.5);
  });
});

describe("partitioned MDPA text", () => {
  it("derives stems (last extension only; .mdpa case-insensitively)", () => {
    expect(baseStemOf(join("models", "case.post.msh"))).toBe("case.post");
    expect(baseStemOf(join("models", "block.stp"))).toBe("block");
    expect(partitionStemOf(join("out", "case.mdpa"))).toBe("case");
    expect(partitionStemOf(join("out", "case.MDPA"))).toBe("case");
    expect(partitionStemOf(join("out", "case.post.mdpa"))).toBe("case.post");
  });

  it("formats the status line from the partition report", () => {
    const report = {
      ranks: 4, method: "sfc", methodUsed: "sfc", seed: 1, volumeCells: 100,
      balanceMaxOverMean: 1.042, emptyRanks: [], interfaceNodes: 37, interfaceFraction: 0.125,
    } as unknown as PartitionReport;
    expect(partitionStatusText(report, "case")).toBe(
      "Exported 4 rank files (case_0.mdpa … case_3.mdpa) and case.partition.json — SFC, balance 1.042, 37 interface nodes (12.5 %).",
    );
  });

  it("pluralizes the overwrite prompt", () => {
    expect(overwriteExistingMessage(["case_0.mdpa"])).toBe("1 existing file would be replaced: case_0.mdpa");
    expect(overwriteExistingMessage(["a.mdpa", "b.mdpa"])).toBe("2 existing files would be replaced: a.mdpa, b.mdpa");
  });
});
