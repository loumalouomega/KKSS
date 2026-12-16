import { describe, expect, it } from "vitest";
import { formatSelectionLine, sanitizeSelection } from "../app/main/services/selectionSummary";
import { callAppTool, registerAppTools } from "../app/main/services/chat/appTools";

describe("sanitizeSelection", () => {
  it("normalizes the cad shape (counts, parts, entity sample)", () => {
    const sel = sanitizeSelection({
      type: "selectionChanged",
      counts: { face: 3, edge: 12, solid: 0 },
      parts: ["wall", "base"],
      sample: [{ entityType: "face", entityId: "face-3" }],
    });
    expect(sel).toMatchObject({ total: 15, names: ["wall", "base"], truncated: true });
    expect(sel?.sample).toEqual([{ kind: "face", id: "face-3" }]);
    expect(formatSelectionLine(sel!, "cad")).toContain("3 face, 12 edge");
    expect(formatSelectionLine(sel!, "cad")).toContain("Parts: wall, base");
    expect(formatSelectionLine(sel!, "cad")).toContain("face:face-3 (+14 more)");
  });
  it("normalizes the mesh shape (kinds, subModelParts, sampleIds)", () => {
    const sel = sanitizeSelection({
      type: "selectionChanged", version: 1,
      kinds: { nodes: 42, elements: 7, conditions: 0, geometries: 0 },
      totalCount: 49, subModelParts: ["wall"],
      sampleIds: [{ kind: "node", id: 101 }, { kind: "element", id: 55 }],
      truncated: true,
    });
    expect(sel).toMatchObject({ total: 49, names: ["wall"] });
    expect(sel?.sample).toEqual([{ kind: "node", id: "101" }, { kind: "element", id: "55" }]);
    expect(formatSelectionLine(sel!, "mesh")).toContain("SubModelParts: wall");
  });
  it("treats an empty report as no selection and drops malformed entries", () => {
    expect(sanitizeSelection({ counts: { face: 0 }, parts: [], sample: [] })).toBeUndefined();
    expect(sanitizeSelection("junk")).toBeUndefined();
    const sel = sanitizeSelection({
      counts: { face: "many", edge: 2, neg: -1 },
      parts: ["ok", 42, ""],
      sample: [{ entityType: "edge", entityId: "e-1" }, { bogus: true }, { entityType: "edge", entityId: 9 }],
    });
    expect(sel?.counts).toEqual({ edge: 2 });
    expect(sel?.names).toEqual(["ok"]);
    expect(sel?.sample).toEqual([{ kind: "edge", id: "e-1" }, { kind: "edge", id: "9" }]);
  });
});

describe("app tool content pass-through", () => {
  it("forwards MCP content blocks (image) verbatim, other values as JSON text", async () => {
    registerAppTools([
      { name: "app__view_snapshot", description: "t", inputSchema: { type: "object", properties: {} }, invoke: async () => ({ content: [{ type: "text", text: "{}" }, { type: "image", data: "AAAA", mimeType: "image/png" }] }) },
      { name: "app__plain", description: "t", inputSchema: { type: "object", properties: {} }, invoke: async () => ({ ok: true }) },
    ]);
    const shot = await callAppTool("app__view_snapshot", {});
    expect(shot.content).toHaveLength(2);
    expect((shot.content[1] as { type: string }).type).toBe("image");
    const plain = await callAppTool("app__plain", {});
    expect(plain.content).toEqual([{ type: "text", text: JSON.stringify({ ok: true }) }]);
  });
});
