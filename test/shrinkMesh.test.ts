import { describe, expect, it } from "vitest";
import { dropPart } from "../app/main/services/workflows/shrinkMesh";
import { shrinkCase, failureSignature } from "../app/main/services/workflows/shrinkCase";
import type { Json } from "../app/main/services/workflows/contracts";

// Two triangles sharing an edge, one Part each, with a support on the second one's free node.
const mesh = `Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 1 1 0
End Nodes
Begin Elements Element2D3N
1 0 1 2 3
2 0 2 4 3
End Elements
Begin Conditions PointCondition2D1N
1 0 4
2 0 1
End Conditions
Begin NodalData TEMPERATURE
1 0 300
4 0 400
End NodalData
Begin SubModelPart A
Begin SubModelPartNodes
1
2
3
End SubModelPartNodes
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
Begin SubModelPart B
Begin SubModelPartElements
2
End SubModelPartElements
End SubModelPart
Begin SubModelPart Tip
Begin SubModelPartNodes
4
End SubModelPartNodes
Begin SubModelPartConditions
1
End SubModelPartConditions
End SubModelPart
`;

describe("cutting a Part out of a mesh", () => {
  it("drops its elements and whatever only they used", () => {
    const { text, emptied } = dropPart(mesh, "B");
    expect(emptied).toEqual(["B", "Tip"]);
    expect(text).not.toMatch(/^4 /m);
    expect(text).toContain("Begin Elements Element2D3N\n1 0 1 2 3\nEnd Elements");
    expect(text).toContain("Begin Conditions PointCondition2D1N\n2 0 1\nEnd Conditions");
    expect(text).toContain("Begin NodalData TEMPERATURE\n1 0 300\nEnd NodalData");
    expect(text).not.toContain("SubModelPart B");
  });

  it("refuses the whole mesh, an unknown part and a block it cannot filter", () => {
    expect(() => dropPart(mesh.replace("Begin SubModelPartElements\n1\n", "Begin SubModelPartElements\n1\n2\n"), "A")).toThrow(/whole mesh/);
    expect(() => dropPart(mesh, "C")).toThrow(/no part named/);
    expect(() => dropPart(`${mesh}Begin Geometries Triangle2D3\n1 1 2 3\nEnd Geometries\n`, "B")).toThrow(/Geometries/);
  });

  it("removes a Part with its material and the loads left on nothing", async () => {
    const settings = {
      assignments: [{ conditionId: "parts", smpPath: "A" }, { conditionId: "parts", smpPath: "B" }, { conditionId: "load", smpPath: "Tip" }],
      materials: [{ smpPath: "A" }, { smpPath: "B" }],
    } as unknown as Json;
    const out = await shrinkCase(settings, async () => ({ failed: true, ...failureSignature("Error: broken") }), { maxRuns: 20, cut: dropped => dropped.length > 1 ? null : dropPart(mesh, dropped[0]!).emptied });
    expect(out.dropped).toEqual(["A"]);
    expect(out.settings).toEqual({ assignments: [{ conditionId: "parts", smpPath: "B" }], materials: [{ smpPath: "B" }] });
  });
});
