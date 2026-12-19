import { describe, expect, it } from "vitest";
import { applyRenames, carryOverReport, collectAuxiliaryReferences, collectReferences, listHandoffManifestRegions, listMdpaRegions, listMeshInfoRegions, parseRenames, renamePath } from "../app/main/services/workflows/regionReferences";

const settings = {
  assignments: [{ conditionId: "fixed", smpPath: "Structure/Fixed", values: {} }, { conditionId: "load", smpPath: "Structure/Load", values: {} }],
  materials: [{ smpPath: "Structure", lawId: "steel", values: {} }],
  collections: { sensors: [{ name: "s1", type: "t", parts: ["Structure/Load", "Probe"], values: {} }] },
};

describe("collectReferences", () => {
  it("finds assignments, materials and collection parts", () => {
    const refs = collectReferences(settings);
    expect(refs.map(r => `${r.owner}:${r.path}`)).toEqual([
      "assignment:Structure/Fixed", "assignment:Structure/Load", "material:Structure", "collection:Structure/Load", "collection:Probe",
    ]);
    expect(refs[4].label).toBe("sensors/s1");
  });
  it("tolerates null, empty and malformed settings", () => {
    expect(collectReferences(null)).toEqual([]);
    expect(collectReferences({ assignments: [null, { smpPath: 3 }, { smpPath: "" }], collections: { a: "x" } })).toEqual([]);
  });
});

describe("listMdpaRegions", () => {
  it("returns nested slash paths and ignores bodies", () => {
    const text = "Begin Nodes\n1 0 0 0\nEnd Nodes\nBegin SubModelPart Structure\n  Begin SubModelPartNodes\n 1\n  End SubModelPartNodes\n  Begin SubModelPart Fixed\n  End SubModelPart\nEnd SubModelPart\r\nBegin SubModelPart Other\nEnd SubModelPart\n";
    expect(listMdpaRegions(text)).toEqual(["Structure", "Structure/Fixed", "Other"]);
  });
});

describe("carryOverReport", () => {
  const refs = collectReferences(settings);
  it("marks kept and lost, lists new regions, and suggests a unique rename by name only", () => {
    const report = carryOverReport(refs, ["Structure", "Structure/Fixed", "Structure/load", "Extra"]);
    expect(report).toMatchObject({ available: true, basis: "name-only", lost: 2 });
    const byPath = Object.fromEntries(report.regions.map(r => [r.path, r]));
    expect(byPath["Structure/Fixed"].status).toBe("kept");
    expect(byPath["Structure/Load"]).toMatchObject({ status: "lost", possibleRename: "Structure/load" });
    expect(byPath["Probe"].status).toBe("lost");
    expect(byPath["Probe"].possibleRename).toBeUndefined();
    expect(report.newRegions).toEqual(["Structure/load", "Extra"]);
    expect(byPath["Structure/Load"].references.map(r => r.owner)).toEqual(["assignment", "collection"]);
  });
  it("does not offer one new region as the rename of two lost ones", () => {
    const report = carryOverReport(collectReferences({ assignments: [{ conditionId: "a", smpPath: "A/Wall" }, { conditionId: "b", smpPath: "B/Wall" }] }), ["C/Wall"]);
    expect(report.regions.filter(r => r.possibleRename).length).toBe(1);
  });
  it("claims nothing when the mesh has no region listing", () => {
    expect(carryOverReport(refs, undefined, "no listing")).toMatchObject({ available: false, unavailableReason: "no listing", regions: [], lost: 0 });
  });

  it("distinguishes an id-backed CAD Part rename from a delete plus an add", () => {
    const rename = carryOverReport(
      collectReferences({ assignments: [{ conditionId: "inlet", smpPath: "Inlet" }], materials: [{ smpPath: "Wall", lawId: "steel" }] }),
      ["Inflow"],
      undefined,
      { basis: "part-id", partEvents: {
        renamed: [{ id: "p1", from: "Inlet", to: "Inflow" }],
        deleted: [{ id: "p2", name: "Wall" }],
        added: [{ id: "p3", name: "Inflow" }],
      } },
    );
    expect(rename).toMatchObject({ available: true, basis: "part-id", lost: 2 });
    const rows = Object.fromEntries(rename.regions.map(r => [r.path, r]));
    expect(rows["Inlet"]).toMatchObject({ status: "lost", possibleRename: "Inflow", possibleRenameBasis: "part-id", partId: "p1" });
    expect(rows["Wall"]).toMatchObject({ status: "lost", deletedPart: { id: "p2", name: "Wall" } });
    expect(rows["Wall"].possibleRename).toBeUndefined();
    // A nested reference under a renamed Part follows its parent path.
    const nested = carryOverReport(
      collectReferences({ assignments: [{ conditionId: "x", smpPath: "Body/Fixed" }] }),
      ["Frame/Fixed"],
      undefined,
      { basis: "part-id", partEvents: { renamed: [{ id: "b1", from: "Body", to: "Frame" }], deleted: [], added: [] } },
    );
    expect(nested.regions[0]).toMatchObject({ status: "lost", possibleRename: "Frame/Fixed", possibleRenameBasis: "part-id", partId: "b1" });
  });
});

describe("auxiliary references and non-MDPA listings", () => {
  it("collects monitor, quantity, view-layer and sweep case references", () => {
    const refs = collectAuxiliaryReferences({
      monitors: [
        { id: "m1", source: { type: "region", submodelpart: "Wall" } },
        { id: "m2", source: { type: "point", coordinates: [0, 0, 0] } },
        { id: "m3", source: { type: "region", submodelpart: "" } },
      ],
      quantities: [
        { field: "PRESSURE", component: "scalar", region: "Outlet", runId: "abcdef123456" },
        { field: "PRESSURE", component: "scalar", region: "global", runId: "abcdef123456" },
      ],
      viewLayers: [{ id: "l1", name: "Walls", parts: ["Wall", "Body/Fixed"] }, { name: "empty", parts: [] }],
      sweep: [{ label: 'variant "fine"', caseSettings: { assignments: [{ conditionId: "load", smpPath: "Body/Load" }] } }],
    });
    expect(refs.map(r => `${r.owner}:${r.label}:${r.path}`)).toEqual([
      "monitor:monitor m1:Wall",
      "quantity:quantity PRESSURE/scalar (run abcdef12):Outlet",
      "viewLayer:layer Walls:Wall",
      "viewLayer:layer Walls:Body/Fixed",
      "sweep:variant \"fine\" / load:Body/Load",
    ]);
  });

  it("reads non-MDPA regions from a handoff Part list or mesh_info tree", () => {
    expect(listHandoffManifestRegions({ version: 1, parts: [
      { id: "p1", name: "Inlet", status: "resolved" },
      { id: "p2", name: "Empty", status: "empty" },
      { id: "p3", name: "Broken", status: "unresolved" },
    ] })).toEqual(["Inlet"]);
    expect(listHandoffManifestRegions({ parts: [] })).toBeUndefined();
    expect(listHandoffManifestRegions({})).toBeUndefined();
    expect(listMeshInfoRegions({ subModelParts: [
      { name: "Fluid", path: "Fluid", children: [{ name: "Inlet", path: "Fluid/Inlet", children: [] }] },
      { name: "Solid", children: [] },
    ] })).toEqual(["Fluid", "Fluid/Inlet", "Solid"]);
    expect(listMeshInfoRegions({})).toBeUndefined();
  });
});

describe("renames", () => {
  it("moves a path and its children, only on a path boundary", () => {
    expect(renamePath("A", "A", "X")).toBe("X");
    expect(renamePath("A/B", "A", "X")).toBe("X/B");
    expect(renamePath("AB", "A", "X")).toBe("AB");
  });
  it("applies to a copy and counts changes", () => {
    const before = JSON.stringify(settings);
    const { settings: next, changed } = applyRenames(settings, [{ from: "Structure", to: "Body" }]);
    expect(JSON.stringify(settings)).toBe(before);
    expect(changed).toBe(5 - 1); // Probe is untouched
    expect(collectReferences(next).map(r => r.path)).toEqual(["Body/Fixed", "Body/Load", "Body", "Body/Load", "Probe"]);
  });
  it("validates the request", () => {
    expect(() => parseRenames([])).toThrow();
    expect(() => parseRenames([{ from: "a", to: "a" }])).toThrow();
    expect(() => parseRenames([{ from: "a", to: "b c" }])).toThrow();
    expect(() => parseRenames([{ from: "a", to: "/b" }])).toThrow();
    expect(() => parseRenames([{ from: "a", to: "b" }, { from: "a", to: "c" }])).toThrow();
    expect(parseRenames([{ from: "a", to: "b/c" }])).toEqual([{ from: "a", to: "b/c" }]);
  });
});
