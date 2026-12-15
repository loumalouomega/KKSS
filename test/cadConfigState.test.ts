import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { BREP_FORMATS, cadDocumentDirty, configStateOf, configSuppressionSaveRefusalOf, effectiveEditsOf, loadRouteKind, nextDocumentInfoSync, relativePathOf, requireBRepFormat, requireComparableMeshFormat, requireMeshFormat } from "../app/main/services/cadConfigState";
import type { Configuration } from "../cad/src/configurations";
import type { EditOp } from "../cad/src/editOps";
import type { FileRoute } from "../cad/src/fileRouter";

const ops = [{ op: "translate" }, { op: "rotate" }, { op: "scale" }] as unknown as EditOp[];
const configs: Configuration[] = [
  { name: "Base", overrides: {} },
  { name: "Alt", overrides: {}, suppressed: [1] },
];

describe("loadRouteKind", () => {
  const route = (strategy: string): FileRoute => ({ strategy }) as unknown as FileRoute;

  it("dispatches three/meshio explicitly and everything else to the B-rep pipeline", () => {
    expect(loadRouteKind(route("three"))).toBe("three");
    expect(loadRouteKind(route("meshio"))).toBe("meshio");
    expect(loadRouteKind(route("occt"))).toBe("brep");
    expect(loadRouteKind(route("future-strategy"))).toBe("brep");
    expect(loadRouteKind(undefined)).toBeUndefined();
  });
});

describe("configStateOf / effectiveEditsOf", () => {
  it("passes the pair through, and no active configuration means no overlay", () => {
    expect(configStateOf(configs, "Alt")).toEqual({ configurations: configs, activeConfiguration: "Alt" });
    expect(effectiveEditsOf(ops, configs, null)).toBe(ops);
    expect(effectiveEditsOf(ops, configs, "missing")).toBe(ops);
  });

  it("overlays the active configuration's suppressed indices without mutating the stored ops", () => {
    const out = effectiveEditsOf(ops, configs, "Alt");
    expect(out[1]).toMatchObject({ suppressed: true });
    expect(out[0]).toBe(ops[0]);
    expect(ops[1]).not.toHaveProperty("suppressed");
  });
});

describe("configSuppressionSaveRefusalOf", () => {
  it("refuses naming the configuration and the unsaved suppressed indices", () => {
    expect(configSuppressionSaveRefusalOf(ops, configs, "Alt", 0)).toContain('"Alt"');
    expect(configSuppressionSaveRefusalOf(ops, configs, "Alt", 0)).toContain("1");
  });

  it("ignores suppressions already baked past the watermark or out of range", () => {
    expect(configSuppressionSaveRefusalOf(ops, configs, "Alt", 2)).toBeNull();
    expect(configSuppressionSaveRefusalOf(ops, [{ name: "Far", overrides: {}, suppressed: [9] }], "Far", 0)).toBeNull();
    expect(configSuppressionSaveRefusalOf(ops, configs, null, 0)).toBeNull();
    expect(configSuppressionSaveRefusalOf(ops, configs, "Base", 0)).toBeNull();
  });
});

describe("relativePathOf", () => {
  const root = path.join(path.sep, "proj");
  it("quotes paths inside the explicit root, nothing outside it", () => {
    expect(relativePathOf(path.join(root, "a", "b.step"), root)).toBe("a/b.step");
    expect(relativePathOf(path.join(path.sep, "elsewhere", "b.step"), root)).toBeUndefined();
    expect(relativePathOf(path.join(`${root}2`, "b.step"), root)).toBeUndefined();
    expect(relativePathOf(root, root)).toBeUndefined();
    expect(relativePathOf(path.join(root, "b.step"), undefined)).toBeUndefined();
  });
});

describe("nextDocumentInfoSync", () => {
  const info = (dirty: boolean, name = "a.step") => ({ type: "documentInfo" as const, name, dirty });

  it("posts the first report and reports the initial dirty state", () => {
    const first = nextDocumentInfoSync({ serialized: "", dirty: false }, info(false));
    expect(first).toMatchObject({ dirtyChanged: false, post: true });
    expect(first.state.dirty).toBe(false);
    expect(first.state.serialized).toContain("a.step");
  });

  it("suppresses an unchanged chip but still reports a dirty flip", () => {
    const s1 = nextDocumentInfoSync({ serialized: "", dirty: false }, info(true)).state;
    const same = nextDocumentInfoSync(s1, info(true));
    expect(same).toMatchObject({ dirtyChanged: false, post: false });
    const flipped = nextDocumentInfoSync(s1, info(false));
    expect(flipped).toMatchObject({ dirtyChanged: true, post: true });
    expect(flipped.state.dirty).toBe(false);
  });
});

describe("route format guards", () => {
  const route = (strategy: string, format: string): FileRoute => ({ strategy, format }) as unknown as FileRoute;

  it("requireBRepFormat accepts OCCT routes and refuses others with the caller's sentence", () => {
    expect(requireBRepFormat(route("occt", "step"), "needs B-rep")).toBe("step");
    expect(() => requireBRepFormat(route("three", "stl"), "needs B-rep")).toThrow("needs B-rep");
    expect(() => requireBRepFormat(undefined, "needs B-rep")).toThrow("needs B-rep");
  });

  it("requireMeshFormat accepts three routes and refuses B-rep ones", () => {
    expect(requireMeshFormat(route("three", "stl"), "needs mesh")).toBe("stl");
    expect(() => requireMeshFormat(route("occt", "step"), "needs mesh")).toThrow("needs mesh");
    expect(() => requireMeshFormat(undefined, "needs mesh")).toThrow("needs mesh");
  });

  it("requireComparableMeshFormat refuses display-only formats by name, others by fallback", () => {
    expect(requireComparableMeshFormat(route("three", "stl"), "meshing", "fallback")).toBe("stl");
    expect(() => requireComparableMeshFormat(route("three", "3mf"), "meshing", "fallback")).toThrow(/3MF|display/i);
    expect(() => requireComparableMeshFormat(route("three", "3mf"), "meshing", "fallback")).not.toThrow("fallback");
    expect(() => requireComparableMeshFormat(route("occt", "step"), "meshing", "fallback")).toThrow("fallback");
    expect(() => requireComparableMeshFormat(undefined, "meshing", "fallback")).toThrow("fallback");
  });
});

describe("cadDocumentDirty", () => {
  const route = (strategy: string, format: string): FileRoute => ({ strategy, format }) as unknown as FileRoute;

  it("is dirty only with an unbaked tail on a saveable source", () => {
    expect(cadDocumentDirty(route("occt", "step"), 2, 1)).toBe(true);
    expect(cadDocumentDirty(route("occt", "step"), 1, 1)).toBe(false);
    expect(cadDocumentDirty(route("occt", "step"), 0, 0)).toBe(false);
    expect(cadDocumentDirty(undefined, 2, 0)).toBe(false);
  });

  it("covers the B-rep formats and save-in-place mesh formats, not display-only ones", () => {
    for (const format of ["step", "iges", "brep"]) expect(cadDocumentDirty(route("occt", format), 1, 0)).toBe(true);
    expect(cadDocumentDirty(route("occt", "csg"), 1, 0)).toBe(false);
    expect(cadDocumentDirty(route("three", "stl"), 1, 0)).toBe(true);
    expect(cadDocumentDirty(route("three", "3mf"), 1, 0)).toBe(false);
    expect(BREP_FORMATS.has("step")).toBe(true);
  });
});
