import { describe, expect, it } from "vitest";
import { flattenProjectTree, isProjectRelativePath, parseProjectMessage } from "../app/main/services/projectPanelCore";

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
    expect(parseProjectMessage({ type: "delete", path: "x.step" })).toBeUndefined();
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
