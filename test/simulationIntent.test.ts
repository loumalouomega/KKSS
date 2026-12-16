import { describe, expect, it } from "vitest";
import {
  diffIntent, materialDivergenceFindings, parseIntentManifest, pendingIntentParts, suggestIntentFamily,
} from "../app/main/services/workflows/simulationIntent";
import { buildProjectTree, isMaterialPresetPath } from "../app/main/services/projectTreeCore";
import { withMaterialWorkspaceDirs } from "../app/main/services/chat/mcpManager";

describe("parseIntentManifest", () => {
  it("reads parts from the pure and augmented manifest shapes, dropping invalid fields", () => {
    const pure = {
      version: 1, kind: "cad-preview-handoff",
      parts: [
        { name: "Inlet", material: { name: "Water", density: 1 }, role: "inlet", axes: "cs-1" },
        { name: "Wall", material: { name: "Steel", density: "heavy" }, role: "bogus-role" },
        { material: { name: "NoName" } },
        "nonsense",
      ],
    };
    expect(parseIntentManifest(pure)).toEqual([
      { name: "Inlet", material: { name: "Water", density: 1 }, role: "inlet", axes: "cs-1" },
      { name: "Wall", material: { name: "Steel" } },
    ]);
    const augmented = { ...pure, exportId: "x", parts: [{ name: "FixedEnd", role: "fixed" }] };
    expect(parseIntentManifest(augmented)).toEqual([{ name: "FixedEnd", role: "fixed" }]);
    expect(parseIntentManifest({ version: 1 })).toBeUndefined();
    expect(parseIntentManifest(null)).toBeUndefined();
  });
});

describe("diffIntent", () => {
  it("names role, material and density changes plus removals and additions", () => {
    const stored = [
      { name: "A", role: "inlet" },
      { name: "B", material: { name: "Steel", density: 7.85 } },
      { name: "C", role: "fixed" },
    ];
    const current = [
      { name: "A", role: "outlet" },
      { name: "B", material: { name: "Aluminium", density: 2.7 } },
      { name: "D", role: "wall" },
    ];
    expect(diffIntent(stored, current)).toEqual([
      "Part A: role changed (inlet → outlet)",
      "Part B: material changed (Steel → Aluminium)",
      "Part C was removed or renamed",
      "Part D is new (role wall)",
    ]);
    expect(diffIntent(stored, stored)).toEqual([]);
  });
});

describe("pendingIntentParts", () => {
  const intent = {
    parts: [
      { name: "Body", material: { name: "Steel" }, role: "free" },
      { name: "Inlet", role: "inlet" },
      { name: "Plain" },
    ],
  };
  it("is everything with intent while the case is unset, and clears per applied half", () => {
    expect(pendingIntentParts(intent, null).map(p => p.name)).toEqual(["Body", "Inlet"]);
    const withMaterial = { materials: [{ smpPath: "Body", lawId: "elastic", values: {} }] };
    expect(pendingIntentParts(intent, withMaterial).map(p => p.name)).toEqual(["Body", "Inlet"]); // role still pending
    const fullyApplied = {
      materials: [{ smpPath: "Model/Body", lawId: "elastic", values: {} }],
      assignments: [
        { smpPath: "Model/Body", conditionId: "c1", values: {} },
        { smpPath: "Inlet", conditionId: "c2", values: {} },
      ],
    };
    expect(pendingIntentParts(intent, fullyApplied)).toEqual([]);
  });
});

describe("suggestIntentFamily", () => {
  it("proposes only on a unanimous non-neutral vote, with basis", () => {
    expect(suggestIntentFamily([{ name: "Inlet", role: "inlet" }, { name: "Wall", role: "wall" }, { name: "Sym", role: "symmetry" }]))
      .toEqual({ family: "fluid", basis: [{ part: "Inlet", role: "inlet" }, { part: "Wall", role: "wall" }] });
    expect(suggestIntentFamily([{ name: "FixedEnd", role: "fixed" }])?.family).toBe("structural");
    expect(suggestIntentFamily([{ name: "Inlet", role: "inlet" }, { name: "FixedEnd", role: "fixed" }])).toBeUndefined();
    expect(suggestIntentFamily([{ name: "Sym", role: "symmetry" }])).toBeUndefined();
    expect(suggestIntentFamily([])).toBeUndefined();
  });
});

describe("materialDivergenceFindings", () => {
  const intent = { parts: [{ name: "Body", material: { name: "Steel", density: 7.85 } }] };
  const settings = (preset: { name: string; values: Record<string, number> } | undefined) => ({
    materials: [{ smpPath: "Body", lawId: "elastic", values: {}, ...(preset ? { preset } : {}) }],
  });
  it("flags a different preset and a density mismatch, and passes a match", () => {
    const wrong = materialDivergenceFindings(intent, settings({ name: "Aluminium", values: { DENSITY: 2700 } }));
    expect(wrong).toHaveLength(1);
    expect(wrong[0].message).toContain('Case material for Part Body is "Aluminium"');
    expect(wrong[0].target).toBe("case");
    const density = materialDivergenceFindings(intent, settings({ name: "Steel", values: { DENSITY: 785 } }));
    expect(density).toHaveLength(1);
    expect(density[0].message).toContain("7850 kg/m³");
    expect(materialDivergenceFindings(intent, settings({ name: "steel", values: { DENSITY: 7850 } }))).toEqual([]);
    expect(materialDivergenceFindings(intent, settings(undefined))).toEqual([]);
    expect(materialDivergenceFindings(undefined, settings({ name: "X", values: {} }))).toEqual([]);
  });
});

describe("project tree material rows", () => {
  it("admits .kratos/materials/*.json as material entries under their folders", () => {
    expect(isMaterialPresetPath(".kratos/materials/steel.json")).toBe(true);
    expect(isMaterialPresetPath(".kratos/materials.json")).toBe(false);
    expect(isMaterialPresetPath("materials/steel.json")).toBe(false);
    const tree = buildProjectTree([
      { path: "model.step", isDirectory: false },
      { path: ".kratos", isDirectory: true },
      { path: ".kratos/materials", isDirectory: true },
      { path: ".kratos/materials/steel.json", isDirectory: false },
      { path: ".kratos/notes.txt", isDirectory: false },
    ], [], (p) => p.endsWith(".step") ? "cad" : undefined);
    const flat: [string, string][] = [];
    interface EntryLike { kind: string; path: string; children?: EntryLike[] }
    const visit = (e: EntryLike): void => { flat.push([e.kind, e.path]); e.children?.forEach(visit); };
    tree.root.forEach(e => visit(e as EntryLike));
    expect(flat).toContainEqual(["material", ".kratos/materials/steel.json"]);
    expect(JSON.stringify(tree.root)).not.toContain("notes.txt");
  });
});

describe("withMaterialWorkspaceDirs", () => {
  it("injects the explicit root only for material tools and never overrides the caller", () => {
    expect(withMaterialWorkspaceDirs("mesh__material_preset_list", {}, "/proj")).toEqual({ workspaceDirs: ["/proj"] });
    expect(withMaterialWorkspaceDirs("mesh__material_preset_list", { workspaceDirs: ["/x"] }, "/proj")).toEqual({ workspaceDirs: ["/x"] });
    expect(withMaterialWorkspaceDirs("mesh__material_preset_list", { workspaceDirs: [] }, "/proj")).toEqual({ workspaceDirs: ["/proj"] });
    expect(withMaterialWorkspaceDirs("mesh__mesh_info", {}, "/proj")).toEqual({});
    expect(withMaterialWorkspaceDirs("mesh__material_preset_list", {}, undefined)).toEqual({});
  });
});
