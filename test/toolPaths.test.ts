import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { callInsideProject, isInside, SCOPED_TOOL_PATH_ARGS, scopedCallPaths } from "../app/main/services/chat/toolPaths";
import { classifyTool, gateFor, TOOL_ACCESS } from "../app/main/services/chat/toolPolicy";

const args = (value: unknown) => JSON.stringify(value);
// Pure string comparisons: no filesystem in play, so every path "does not exist".
const noFs = { realpath: (_p: string): string => { throw new Error("ENOENT"); } };

describe("scopedCallPaths", () => {
  it("collects declared absolute paths, including array elements and dotted names", () => {
    expect(scopedCallPaths("mesh__mesh_transform", args({ path: "/p/a.mdpa", outputPath: "/p/b.mdpa", recipeName: "r" }))).toEqual(["/p/a.mdpa", "/p/b.mdpa"]);
    expect(scopedCallPaths("mesh__mesh_batch_transform", args({ paths: ["/p/a.vtk", "/p/b.vtk"], outputDir: "/p/out" }))).toEqual(["/p/a.vtk", "/p/b.vtk", "/p/out"]);
    expect(scopedCallPaths("cad__decompose_to_primitives", args({ path: "/p/m.step", saveScript: { libraryPath: "/p/lib.json", description: "x" } }))).toEqual(["/p/m.step", "/p/lib.json"]);
    expect(scopedCallPaths("mesh__case_export_results", args({ meshPath: "/p/a.mdpa", folder: "/p/converted", formats: [".xdmf", ".pvd"] }))).toEqual(["/p/a.mdpa", "/p/converted"]);
    // mesh 5.15.0's wind tunnel: the body surface (single or in `bodies`) and
    // the output folder the mesh, recipe and case files land in.
    expect(scopedCallPaths("mesh__wind_tunnel_generate", args({ bodyPath: "/p/sphere.stl", outputFolder: "/p/tunnel" }))).toEqual(["/p/sphere.stl", "/p/tunnel"]);
    expect(scopedCallPaths("mesh__wind_tunnel_generate", args({ bodies: [{ path: "/p/a.stl" }, { path: "/p/b.stl" }], outputFolder: "/p/tunnel" }))).toEqual(["/p/a.stl", "/p/b.stl", "/p/tunnel"]);
  });

  it("ignores enum-ish and free-text values whose names merely resemble paths", () => {
    expect(scopedCallPaths("mesh__mesh_convert", args({ path: "/p/a.mdpa", outputFormat: "vtk", inputFormat: "mdpa" }))).toEqual(["/p/a.mdpa"]);
    // mesh 5.40.0: the pairing writes .json/.csv only at outputPath.
    expect(scopedCallPaths("mesh__mesh_contact_pairs", args({ path: "/p/a.mdpa", slavePart: "Slave", masterPart: "Master", outputPath: "/p/pairs.csv" }))).toEqual(["/p/a.mdpa", "/p/pairs.csv"]);
    expect(scopedCallPaths("cad__save_mesh_preset", args({ libraryPath: "/p/presets.json", description: "fine mesh", name: "fine" }))).toEqual(["/p/presets.json"]);
    // cad 4.0.0: the sketch solve and the section builders touch the model's
    // own sidecars; the two file writers name their target explicitly.
    expect(scopedCallPaths("cad__solve_sketch", args({ path: "/p/m.step", constraints: [{ kind: "horizontal", a: { op: 0 } }] }))).toEqual(["/p/m.step"]);
    expect(scopedCallPaths("cad__unfold_sheet_metal", args({ path: "/p/m.step", outputPath: "/p/flat.dxf", kFactor: 0.5 }))).toEqual(["/p/m.step", "/p/flat.dxf"]);
    expect(scopedCallPaths("cad__extract_flow_volume", args({ path: "/p/m.step", outputPath: "/p/fluid.step", mode: "box" }))).toEqual(["/p/m.step", "/p/fluid.step"]);
    // mesh 5.46.0/6.0.0: the adaptive remesh's CAD size map is a third path.
    expect(scopedCallPaths("mesh__mesh_adapt", args({ path: "/p/a.mdpa", outputPath: "/p/adapted.vtk", sizeMapPath: "/p/size.json", variable: "V", hMin: 1, hMax: 5 }))).toEqual(["/p/a.mdpa", "/p/adapted.vtk", "/p/size.json"]);
    expect(scopedCallPaths("mesh__case_modes", args({ path: "/p/a.mdpa", outputPath: "/p/modes.csv", variable: "DISPLACEMENT" }))).toEqual(["/p/a.mdpa", "/p/modes.csv"]);
  });

  it("fails closed", () => {
    // No row: a tool a bump added, or one that executes things.
    expect(scopedCallPaths("cad__brand_new_tool", args({ path: "/p/a" }))).toBeNull();
    expect(scopedCallPaths("mesh__case_run", args({ meshPath: "/p/a.mdpa" }))).toBeNull();
    expect(scopedCallPaths("kratos__run_simulation", args({ case_dir: "/p/case" }))).toBeNull();
    // Relative path: the server resolves it against its own cwd, not the root.
    expect(scopedCallPaths("mesh__mesh_transform", args({ path: "a.mdpa" }))).toBeNull();
    expect(scopedCallPaths("mesh__mesh_transform", args({ path: "~/a.mdpa" }))).toBeNull();
    // Only implicit targets.
    expect(scopedCallPaths("mesh__mesh_transform", args({ recipeName: "r" }))).toBeNull();
    // A path-looking argument the table does not know about.
    expect(scopedCallPaths("mesh__mesh_transform", args({ path: "/p/a.mdpa", extraDir: "/etc" }))).toBeNull();
    // workspaceDirs makes a case tool execute workspace problemtypes.
    expect(scopedCallPaths("mesh__case_generate", args({ meshPath: "/p/a.mdpa", casePath: "/p/c", workspaceDirs: ["/p"] }))).toBeNull();
    // Malformed arguments.
    expect(scopedCallPaths("mesh__mesh_transform", "{")).toBeNull();
    expect(scopedCallPaths("mesh__mesh_transform", "[]")).toBeNull();
    expect(scopedCallPaths("mesh__mesh_transform", args({ path: "" }))).toBeNull();
  });
});

describe("isInside", () => {
  it("accepts the root itself and descendants, rejects siblings and escapes", () => {
    expect(isInside("/p", "/p", noFs)).toBe(true);
    expect(isInside("/p/a/b.mdpa", "/p", noFs)).toBe(true);
    expect(isInside("/p2/a", "/p", noFs)).toBe(false);
    expect(isInside("/p/../etc/passwd", "/p", noFs)).toBe(false);
    expect(isInside("/p/..hidden/a", "/p", noFs)).toBe(true); // a folder named "..hidden" is inside
    expect(isInside("/other", "/p", noFs)).toBe(false);
  });

  it("folds case only where the filesystem usually does", () => {
    expect(isInside("/P/a", "/p", { ...noFs, platform: "darwin" })).toBe(true);
    expect(isInside("/P/a", "/p", { ...noFs, platform: "linux" })).toBe(false);
  });

  it("follows a symlink out of the root", () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kkss-link-")));
    try {
      const root = path.join(base, "project");
      const outside = path.join(base, "outside");
      fs.mkdirSync(root);
      fs.mkdirSync(outside);
      fs.symlinkSync(outside, path.join(root, "escape"));
      expect(isInside(path.join(root, "escape", "new.mdpa"), root)).toBe(false);
      expect(isInside(path.join(root, "real", "new.mdpa"), root)).toBe(true); // not yet created
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("callInsideProject", () => {
  it("needs an explicit absolute root and every path inside it", () => {
    const call = (a: object, root: string | undefined) => callInsideProject("mesh__mesh_transform", args(a), root, noFs);
    expect(call({ path: "/p/a.mdpa", outputPath: "/p/b.mdpa" }, "/p")).toBe(true);
    expect(call({ path: "/p/a.mdpa", outputPath: "/tmp/b.mdpa" }, "/p")).toBe(false); // one escape fails the call
    expect(call({ path: "/p/a.mdpa" }, undefined)).toBe(false);
    expect(call({ path: "/p/a.mdpa" }, "p")).toBe(false);
  });
});

describe("scope table", () => {
  it("only lists classified write tools", () => {
    for (const name of Object.keys(SCOPED_TOOL_PATH_ARGS)) {
      expect(classifyTool(name), name).toBe("write");
    }
  });

  it("leaves every executing or nested-path write tool unscoped, deliberately", () => {
    const unscoped = Object.entries(TOOL_ACCESS)
      .filter(([name, access]) => access === "write" && !name.startsWith("app__") && !(name in SCOPED_TOOL_PATH_ARGS))
      .map(([name]) => name)
      .filter((name) => !name.startsWith("kratos__"))
      .sort();
    // Reviewed: running scripts/solvers, loading workspace problemtypes, plot
    // recipes with nested sources, multi-target batches and receipt cancel.
    expect(unscoped).toEqual([
      "cad__batch_export",
      "cad__job_cancel",
      "cad__run_parametric_script",
      "cad__run_saved_script",
      "mesh__case_run",
      "mesh__case_run_quantity",
      "mesh__case_stop",
      // mesh 6.6.0: companion operations launch an optional Python interpreter
      // and take arbitrary source/output patterns, so no project-folder row.
      "mesh__companion_export_dataset",
      "mesh__companion_mesh_convert",
      // mesh 5.43.0: its source meshes are nested objects, so no row accounts for them.
      "mesh__mesh_combine",
      // mesh 5.39.0: its `options` can carry a stepPath, so no row accounts for every path.
      "mesh__mesh_fit_cad_iterate",
      "mesh__plot_dataset",
      // mesh 5.10.0: its `params` is opaque (a tableRelationship preset carries
      // a table path inside it), so no row can account for every path.
      "mesh__plot_preset",
      "mesh__problemtype_describe",
      "mesh__problemtype_list",
      // Its load cases are nested { path } objects, so no row accounts for them.
      "mesh__steel_member_check",
      // mesh 5.44.0: viewPath/workspaceDirs are arbitrary paths, so no row
      // accounts for every one (the mesh_combine precedent).
      "mesh__view_render",
    ]);
    const kratosUnscoped = Object.entries(TOOL_ACCESS)
      .filter(([name, access]) => access === "write" && name.startsWith("kratos__") && !(name in SCOPED_TOOL_PATH_ARGS))
      .map(([name]) => name.slice("kratos__".length))
      .sort();
    expect(kratosUnscoped).toEqual([
      "create_cosim_project", "create_fsi_project", "job_cancel", "job_rerun", "job_resume", "kratos_install",
      "project_add_process", "project_set_setting", "project_update_process", "project_update_solver",
      "results_compare", "results_time_history", "run_simulation",
      "session_advance", "session_close", "session_exec_python", "session_set_nodal_values", "session_start",
      "study_cancel", "study_resume", "study_start",
    ]);
  });
});

describe("gateFor with a project-folder grant", () => {
  const base = { mode: "askOnWrite" as const, allowed: new Set<string>() };
  const grant = (inside: boolean) => ({ granted: new Set(["mesh__mesh_transform"]), inside: () => inside });
  it("auto-runs a granted write only while its paths are inside", () => {
    expect(gateFor("mesh__mesh_transform", { ...base, scoped: grant(true) })).toBe("auto");
    expect(gateFor("mesh__mesh_transform", { ...base, scoped: grant(false) })).toBe("ask");
    expect(gateFor("mesh__mesh_convert", { ...base, scoped: grant(true) })).toBe("ask"); // per tool
  });
  it("beats askAlways like an always-allow grant, but never beats a missing grant", () => {
    expect(gateFor("mesh__mesh_transform", { ...base, mode: "askAlways", scoped: grant(true) })).toBe("auto");
    expect(gateFor("mesh__mesh_transform", { ...base, mode: "askAlways", scoped: { granted: new Set(), inside: () => true } })).toBe("ask");
  });
  it("never applies to a read or unknown tool, and does not even ask the inside() check", () => {
    let asked = 0;
    const scoped = { granted: new Set(["mesh__not_a_tool", "cad__inspect"]), inside: () => (asked++, true) };
    expect(gateFor("mesh__not_a_tool", { ...base, scoped })).toBe("ask");
    expect(asked).toBe(0);
  });
});
