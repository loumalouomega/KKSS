import { describe, expect, it } from "vitest";
import {
  carryIntentIdentities, diffIntent, intentHistoryEvents, materialDivergenceFindings, parseIntentManifest, pendingIntentParts, suggestIntentFamily,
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

  it("keeps the stable CAD Part id through parse and manifest reads", () => {
    expect(parseIntentManifest({ parts: [{ id: "part-7", name: "Inlet", role: "inlet" }, { id: "  ", name: "NoId" }] })).toEqual([
      { id: "part-7", name: "Inlet", role: "inlet" },
      { name: "NoId" },
    ]);
  });
});

describe("Part identity carry-over", () => {
  it("keeps former names for id-matched renames and records deleted parts", () => {
    const previous = {
      manifest: { kind: "project" as const, path: "old.handoff.json", revision: "r1" },
      parts: [{ id: "p1", name: "Inlet", role: "inlet" }, { id: "p2", name: "Wall", role: "wall" }],
    };
    const fresh = {
      manifest: { kind: "project" as const, path: "new.handoff.json", revision: "r2" },
      parts: [{ id: "p1", name: "Inflow", role: "inlet" }, { id: "p3", name: "Outlet", role: "outlet" }],
    };
    const carried = carryIntentIdentities(previous, fresh);
    expect(carried.basis).toBe("part-id");
    expect(carried.events).toEqual({
      renamed: [{ id: "p1", from: "Inlet", to: "Inflow" }],
      deleted: [{ id: "p2", name: "Wall" }],
      added: [{ id: "p3", name: "Outlet" }],
    });
    expect(carried.intent?.parts).toEqual([
      { id: "p1", name: "Inflow", role: "inlet", formerNames: ["Inlet"] },
      { id: "p3", name: "Outlet", role: "outlet" },
    ]);
    expect(carried.intent?.deletedParts).toEqual([{ id: "p2", name: "Wall" }]);
    let second = carryIntentIdentities(carried.intent, {
      manifest: fresh.manifest,
      parts: [{ id: "p1", name: "Inflow2", role: "inlet" }, { id: "p3", name: "Outlet", role: "outlet" }],
    });
    expect(second.intent?.parts[0].formerNames).toEqual(["Inlet", "Inflow"]);
    expect(second.intent?.deletedParts).toEqual([{ id: "p2", name: "Wall" }]);
    second = { ...second };
    expect(intentHistoryEvents(carried.intent)).toMatchObject({
      basis: "part-id",
      events: { renamed: [{ id: "p1", from: "Inlet", to: "Inflow" }], deleted: [{ id: "p2", name: "Wall" }] },
    });
  });

  it("falls back to name matching for legacy sidecars without ids", () => {
    const carried = carryIntentIdentities(
      { parts: [{ name: "A", role: "inlet" }, { name: "B", role: "wall" }] },
      { parts: [{ name: "A", role: "inlet" }, { name: "C", role: "outlet" }] },
    );
    expect(carried.basis).toBe("name-only");
    expect(carried.events.renamed).toEqual([]);
    expect(carried.events.deleted).toEqual([{ name: "B" }]);
    expect(carried.events.added).toEqual([{ name: "C" }]);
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

describe("conditions a FreeCAD file states", () => {
  const parts = parseIntentManifest({ parts: [
    { name: "Fixed", role: "fixed", stated: { kind: "fixed support", values: [], analysis: "Solid" } },
    { name: "Lift (1)", stated: { kind: "displacement", values: [], analysis: "Solid" } },
    { name: "Edge", role: "loaded", stated: { kind: "force", values: [], analysis: "Shell" } },
    { name: "Odd", stated: "force" },
  ] })!;
  const settings = (...names: string[]) => ({ assignments: names.map(smpPath => ({ smpPath, conditionId: "c", values: {} })) });
  it("stay pending until assigned, for the analysis in use only", () => {
    expect(parts[1]).toEqual({ name: "Lift (1)", condition: { kind: "displacement", analysis: "Solid" } });
    expect(parts[3]).toEqual({ name: "Odd" });
    const pending = (...names: string[]) => pendingIntentParts({ parts }, settings(...names)).map(p => p.name);
    expect(pending()).toEqual(["Fixed", "Lift (1)", "Edge"]);
    expect(pending("Fixed")).toEqual(["Lift (1)"]);
    expect(pending("Fixed", "Main/Lift__1_")).toEqual([]);
    const sheet = { parts: [{ name: "Sheet", condition: { kind: "shell thickness" } }] };
    expect(pendingIntentParts(sheet, {})).toHaveLength(1);
    expect(pendingIntentParts(sheet, { materials: [{ smpPath: "Sheet", lawId: "e", values: {} }] })).toEqual([]);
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
    expect(suggestIntentFamily([{ name: "Hot", condition: { kind: "temperature" } }, { name: "Air", condition: { kind: "heat exchange" } }]))
      .toEqual({ family: "thermal", basis: [{ part: "Hot", role: "temperature" }, { part: "Air", role: "heat exchange" }] });
    expect(suggestIntentFamily([{ name: "Hot", condition: { kind: "temperature" } }, { name: "End", role: "fixed" }])).toBeUndefined();
  });
});

describe("materialDivergenceFindings", () => {
  const intent = { parts: [{ name: "Body", material: { name: "Steel", density: 7.85 } }] };
  const settings = (preset: { name: string; values: Record<string, number> } | undefined) => ({
    materials: [{ smpPath: "Body", lawId: "elastic", values: {}, ...(preset ? { preset } : {}) }],
  });
  it("distinguishes same-name presets and compares densities in a common unit", () => {
    const picked = { parts: [{ name: "Body", material: { projectId: "a", name: "Steel", density: 7.85 } }] };
    const preset = { id: "a", name: "Steel", values: { DENSITY: 7.85 }, units: { DENSITY: "g/cm³" } };
    expect(materialDivergenceFindings(picked, settings(preset))).toEqual([]);
    preset.id = "b";
    expect(materialDivergenceFindings(picked, settings(preset))[0].message).toContain('CAD picked "a"');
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
