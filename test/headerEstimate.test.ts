import { describe, expect, it } from "vitest";
import { parseHeaderCounts, estimateHeaderBytes, headerBudgetBytes } from "../app/main/services/headerEstimate";

describe("parseHeaderCounts", () => {
  it("reads legacy VTK POINTS/CELLS", () => {
    const head = "# vtk DataFile Version 3.0\ntitle\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 1234 float\n0 0 0\nCELLS 987 4935\n4 0 1 2 3\n";
    expect(parseHeaderCounts(head, "vtk")).toEqual({ points: 1234, cells: 987 });
  });

  it("sums XML VTK pieces", () => {
    const head = '<VTKFile><UnstructuredGrid><Piece NumberOfPoints="100" NumberOfCells="40"></Piece><Piece NumberOfPoints="23" NumberOfCells="7"></Piece></UnstructuredGrid></VTKFile>';
    expect(parseHeaderCounts(head, "vtu")).toEqual({ points: 123, cells: 47 });
    expect(parseHeaderCounts(head, "vtp")).toEqual({ points: 123, cells: 47 });
  });

  it("reads Gmsh 2.2 section counts", () => {
    const head = "$MeshFormat\n2.2 0 8\n$EndMeshFormat\n$Nodes\n42\n$EndNodes\n$Elements\n17\n$EndElements\n";
    expect(parseHeaderCounts(head, "msh")).toEqual({ points: 42, cells: 17 });
  });

  it("reads Gmsh 4.1 section counts (second token)", () => {
    const head = "$MeshFormat\n4.1 0 8\n$EndMeshFormat\n$Nodes\n3 12345 1 12345\n$EndNodes\n$Elements\n2 678 1 678\n$EndElements\n";
    expect(parseHeaderCounts(head, "msh")).toEqual({ points: 12345, cells: 678 });
  });

  it("declines formats and heads without declared counts", () => {
    expect(parseHeaderCounts("Begin Nodes\n1 0 0 0\n", "mdpa")).toBeNull();
    expect(parseHeaderCounts("not a mesh at all", "vtk")).toBeNull();
    expect(parseHeaderCounts('<Piece NumberOfPoints="0" NumberOfCells="0">', "vtu")).toBeNull();
    expect(parseHeaderCounts("$Nodes\n", "msh")).toBeNull();
    expect(parseHeaderCounts("{\"mesh\":{}}", "stl")).toBeNull();
  });
});

describe("estimateHeaderBytes / headerBudgetBytes", () => {
  it("applies the stated byte model", () => {
    expect(estimateHeaderBytes({ points: 100, cells: 50 })).toBe(100 * 96 + 50 * 64);
  });

  it("budgets a quarter of memory, capped at 2 GiB", () => {
    expect(headerBudgetBytes(64 * 1024 ** 3)).toBe(2 * 1024 ** 3);
    expect(headerBudgetBytes(8 * 1024 ** 3)).toBe(2 * 1024 ** 3);
    expect(headerBudgetBytes(4 * 1024 ** 3)).toBe(1 * 1024 ** 3);
    expect(headerBudgetBytes(0)).toBe(2 * 1024 ** 3);
    expect(headerBudgetBytes(Number.NaN)).toBe(2 * 1024 ** 3);
  });
});
