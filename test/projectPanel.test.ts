import { describe, expect, it } from "vitest";
import { createTrailingDebouncer, flattenProjectTree, isProjectRelativePath, isProjectWatchEvent, parseProjectMessage } from "../app/main/services/projectPanelCore";
import { planDocumentFiles, planDocumentRename } from "../app/main/services/projectPanelPlan";

describe("parseProjectMessage", () => {
  it("accepts the panel's own messages", () => {
    expect(parseProjectMessage({ type: "projectReady" })).toEqual({ type: "projectReady" });
    expect(parseProjectMessage({ type: "refresh" })).toEqual({ type: "refresh" });
    expect(parseProjectMessage({ type: "open", path: "geo/beam.step" })).toEqual({ type: "open", path: "geo/beam.step" });
    expect(parseProjectMessage({ type: "reveal", path: "case.mdpa" })).toEqual({ type: "reveal", path: "case.mdpa" });
    expect(parseProjectMessage({ type: "attach", path: "geo/beam.step" })).toEqual({ type: "attach", path: "geo/beam.step" });
  });
  it("refuses anything that could escape the project folder", () => {
    for (const bad of ["../outside.step", "/abs/path.step", "a/../../x.step", "a\\b.step", "", 42, undefined, "a//b.step", "./x.step"])
      expect(isProjectRelativePath(bad), String(bad)).toBe(false);
    expect(parseProjectMessage({ type: "open", path: "../x.step" })).toBeUndefined();
    expect(parseProjectMessage({ type: "open" })).toBeUndefined();
    expect(parseProjectMessage({ type: "attach", path: "/etc/passwd" })).toBeUndefined();
    expect(parseProjectMessage({ type: "purge", path: "x.step" })).toBeUndefined();
    expect(parseProjectMessage("open")).toBeUndefined();
  });
});

describe("flattenProjectTree", () => {
  it("flattens depth-first with sidecars under their document", () => {
    const rows = flattenProjectTree([
      { path: "geo", name: "geo", kind: "folder", children: [
        { path: "geo/beam.step", name: "beam.step", kind: "document", mode: "cad", children: [
          { path: "geo/beam.step.parts.json", name: "beam.step.parts.json", kind: "sidecar", document: "geo/beam.step" },
        ] },
      ] },
      { path: ".kkss", name: ".kkss", kind: "folder", children: [
        { path: ".kkss/studies/s1", name: "Bracket", kind: "study", studyId: "s1", children: [
          { path: ".kkss/runs/r1", name: "r1", kind: "run", runId: "r1", state: "succeeded" },
        ] },
      ] },
    ]);
    expect(rows.map(r => `${r.depth}:${r.kind}:${r.name}`)).toEqual([
      "0:folder:geo", "1:document:beam.step", "2:sidecar:beam.step.parts.json",
      "0:folder:.kkss", "1:study:Bracket", "2:run:r1",
    ]);
    expect(rows[1]).toMatchObject({ mode: "cad", path: "geo/beam.step" });
    expect(rows[5]).toMatchObject({ state: "succeeded" });
  });
});

describe("rename/delete planning", () => {
  const dir = ["beam.step", "beam.step.parts.json", "beam.step.edits.json", "other.step", "case.mdpa", "case.kratosview.json", "case.kratosrun.json"];
  it("moves a CAD document with its suffix sidecars", () => {
    expect(planDocumentRename(dir, "geo/beam.step", "main-beam.step")).toEqual({
      moves: [
        { from: "geo/beam.step", to: "geo/main-beam.step" },
        { from: "geo/beam.step.parts.json", to: "geo/main-beam.step.parts.json" },
        { from: "geo/beam.step.edits.json", to: "geo/main-beam.step.edits.json" },
      ],
    });
  });
  it("pairs mesh stem sidecars by kind, not by name slice", () => {
    const plan = planDocumentRename(dir, "case.mdpa", "arch.mdpa");
    expect(plan).toEqual({
      moves: [
        { from: "case.mdpa", to: "arch.mdpa" },
        { from: "case.kratosrun.json", to: "arch.kratosrun.json" },
        { from: "case.kratosview.json", to: "arch.kratosview.json" },
      ],
    });
  });
  it("refuses clashes, extension changes and empty names", () => {
    expect(planDocumentRename(dir, "beam.step", "other.step")).toMatchObject({ error: expect.stringContaining("already exists") });
    expect(planDocumentRename(dir, "beam.step", "beam.txt")).toMatchObject({ error: expect.stringContaining("same file extension") });
    expect(planDocumentRename(dir, "beam.step", "sub/beam.step")).toMatchObject({ error: expect.stringContaining("plain file name") });
    expect(planDocumentRename(dir, "beam.step", "beam.step")).toMatchObject({ error: expect.stringContaining("already the file's name") });
    // The extension rule is the plan's, not the parser's (structural only).
    expect(parseProjectMessage({ type: "rename", path: "beam.step", name: "x.txt" })).toEqual({ type: "rename", path: "beam.step", name: "x.txt" });
    expect(parseProjectMessage({ type: "delete", path: "beam.step" })).toEqual({ type: "delete", path: "beam.step" });
  });
  it("plans a delete set of document plus present sidecars only", () => {
    expect(planDocumentFiles(dir, "geo/other.step")).toEqual({ files: ["geo/other.step"] });
    expect(planDocumentFiles(dir, "case.mdpa").files).toEqual(["case.mdpa", "case.kratosrun.json", "case.kratosview.json"]);
  });
});

describe("watcher predicate + debouncer", () => {
  it("ignores app bookkeeping and vendored trees, accepts ordinary paths", () => {
    expect(isProjectWatchEvent("geo/beam.step")).toBe(true);
    expect(isProjectWatchEvent("beam.step")).toBe(true);
    expect(isProjectWatchEvent("a/b/c/d.step")).toBe(true);
    expect(isProjectWatchEvent(".kkss/project.json")).toBe(false);
    expect(isProjectWatchEvent(".kkss/runs/r1/solve/out.vtu")).toBe(false);
    expect(isProjectWatchEvent("node_modules/pkg/index.js")).toBe(false);
    expect(isProjectWatchEvent("cad/node_modules/x/y.js")).toBe(false);
    expect(isProjectWatchEvent(".git/config")).toBe(false);
    expect(isProjectWatchEvent("")).toBe(false);
  });
  it("debounces a burst to one trailing fire and honours cancel", () => {
    const timers = new Map<number, () => void>();
    let seq = 0;
    const scheduler = {
      setTimeout: (cb: () => void) => { const id = ++seq; timers.set(id, cb); return id; },
      clearTimeout: (h: unknown) => { timers.delete(h as number); },
    };
    let fires = 0;
    const deb = createTrailingDebouncer(scheduler, 800, () => { fires++; });
    deb.trigger(); deb.trigger(); deb.trigger();
    expect(deb.pending()).toBe(true);
    expect(timers.size).toBe(1); // earlier timers were cleared
    for (const [id, cb] of [...timers]) { timers.delete(id); cb(); }
    expect(fires).toBe(1);
    expect(deb.pending()).toBe(false);
    deb.trigger();
    deb.cancel();
    expect(deb.pending()).toBe(false);
    expect(timers.size).toBe(0);
    expect(fires).toBe(1);
  });
});
