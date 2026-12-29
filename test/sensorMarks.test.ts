import { describe, expect, it } from "vitest";
import { groupRuns, markedModel } from "../app/main/services/workflows/sensorMarks";
import { parseVtk } from "../mesh-host/src/parser/vtkLegacyParser";
import type { Project } from "../app/main/services/workflows/contracts";

const tet = "# vtk DataFile Version 3.0\nt\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 4 float\n0 0 0\n1 0 0\n0 1 0\n0 0 1\nCELLS 1 5\n4 0 1 2 3\nCELL_TYPES 1\n10\n";

describe("sensor marks", () => {
  it("adds a solid marker of positive volume at each point and ranks it", () => {
    const model = markedModel(parseVtk(tet), [3, 1]);
    const block = model.blocks.at(-1)!;
    expect([model.nodeCount, block.vtkCellType, block.count]).toEqual([4 + 12, 10, 8]);
    const at = new Map(Array.from(model.nodeIds, (id, i) => [id, Array.from(model.coords.subarray(3 * i, 3 * i + 3))]));
    for (let e = 0; e < block.count; e++) {
      const [a, b, c, d] = Array.from(block.connectivity.subarray(4 * e, 4 * e + 4), id => at.get(id)!);
      const u = [0, 1, 2].map(i => b![i]! - a![i]!), v = [0, 1, 2].map(i => c![i]! - a![i]!), w = [0, 1, 2].map(i => d![i]! - a![i]!);
      expect(w[0]! * (u[1]! * v[2]! - u[2]! * v[1]!) + w[1]! * (u[2]! * v[0]! - u[0]! * v[2]!) + w[2]! * (u[0]! * v[1]! - u[1]! * v[0]!)).toBeGreaterThan(0);
    }
    expect(Array.from(model.fields[0]!.values.subarray(0, 5))).toEqual([0, 2, 0, 1, 1]);
  });

  it("takes the succeeded runs of a study and its variants", () => {
    const run = (id: string, state: string) => ({ id, state });
    const project = { studies: [{ id: "a", runs: [run("1", "succeeded"), run("2", "failed")] }, { id: "b", parentId: "a", runs: [run("3", "succeeded")] }, { id: "c", runs: [run("4", "succeeded")] }] } as unknown as Project;
    expect(groupRuns(project, "b")).toEqual([{ studyId: "a", runId: "1" }, { studyId: "b", runId: "3" }]);
  });
});
