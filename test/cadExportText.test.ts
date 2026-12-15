import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { baseStemOf, fixupGeoUnrolledXao, h5CompanionName, overwriteExistingMessage, partitionStatusText, partitionStemOf, rewriteCompanionReference, xaoCompanionName } from "../app/main/services/cadExportText";
import type { PartitionReport } from "../cad/src/mdpaPartition";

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
