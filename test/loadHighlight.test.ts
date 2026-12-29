import { describe, expect, it } from "vitest";
import { highlightModel } from "../app/main/services/workflows/loadHighlight";
import { parseMdpa } from "../mesh-host/src/parser/mdpaParser";

const part = (name: string, lists: Partial<Record<"Nodes" | "Elements" | "Conditions", number[]>>, inner = "") =>
  `Begin SubModelPart ${name}\n${(["Nodes", "Elements", "Conditions"] as const).map(k => lists[k] ? `Begin SubModelPart${k}\n${lists[k]!.join("\n")}\nEnd SubModelPart${k}\n` : "").join("")}${inner}End SubModelPart\n`;
const mesh = `Begin Nodes\n1 0 0 0\n2 1 0 0\n3 0 1 0\n4 0 0 1\nEnd Nodes\nBegin Elements Element3D4N\n1 0 1 2 3 4\nEnd Elements\nBegin Conditions SurfaceCondition3D3N\n1 0 1 3 2\n2 0 1 2 4\nEnd Conditions\n`
  + part("Parent", { Nodes: [1] }, part("Volume", { Nodes: [1, 2, 3, 4], Elements: [1] }) + part("Skin", { Nodes: [1, 2, 3], Conditions: [1] }))
  + part("Points", { Nodes: [4] });

describe("load highlight", () => {
  it("lights only the conditions of a region and its sub-regions", () => {
    const out = highlightModel(parseMdpa(mesh), "Parent");
    expect([out.conditions, out.lit]).toEqual([1, 1]);
    const values = Array.from(out.model!.fields[0]!.values);
    expect([values.length, values.filter(v => v === 1).length]).toEqual([4, 1]);
  });

  it("highlights nothing for a node-only region and says why", () => {
    const out = highlightModel(parseMdpa(mesh), "Points");
    expect(out.model).toBeUndefined();
    expect(out.note).toContain("only 1 nodes");
    expect(() => highlightModel(parseMdpa(mesh), "Nope")).toThrow("no region");
  });
});
