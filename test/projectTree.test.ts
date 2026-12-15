import { describe, expect, it } from "vitest";
import { buildProjectTree, isSidecarBasename, type ProjectTreeFile } from "../app/main/services/projectTreeCore";

const f = (path: string, isDirectory = false): ProjectTreeFile => ({ path, isDirectory });
const routable = (p: string) => p.endsWith(".step") ? "cad" as const : p.endsWith(".mdpa") || p.endsWith(".vtk") ? "mesh" as const : undefined;
const find = (entries: ReturnType<typeof buildProjectTree>["root"], name: string): ReturnType<typeof buildProjectTree>["root"][number] | undefined => {
  for (const e of entries) {
    if (e.name === name) return e;
    if (e.children) { const hit = find(e.children, name); if (hit) return hit; }
  }
  return undefined;
};

describe("buildProjectTree", () => {
  it("lists routable documents with modes and folds sidecars beneath them", () => {
    const tree = buildProjectTree([
      f("model.step"), f("model.step.parts.json"), f("model.step.edits.json"),
      f("case.mdpa"), f("case.kratosview.json"), f("case.kratosrun.json"),
      f("notes.txt"), f("orphan.step.parts.json"),
    ], [], routable);
    const model = find(tree.root, "model.step");
    expect(model).toMatchObject({ kind: "document", mode: "cad" });
    expect(model?.children?.map(c => c.name).sort()).toEqual(["model.step.edits.json", "model.step.parts.json"]);
    expect(model?.children?.[0]).toMatchObject({ kind: "sidecar", document: "model.step" });
    const mesh = find(tree.root, "case.mdpa");
    expect(mesh?.children?.map(c => c.name).sort()).toEqual(["case.kratosrun.json", "case.kratosview.json"]);
    // Unroutable non-sidecar files are not listed; orphan sidecars stay visible.
    expect(find(tree.root, "notes.txt")).toBeUndefined();
    expect(find(tree.root, "orphan.step.parts.json")?.kind).toBe("sidecar");
  });
  it("nests documents by folder", () => {
    const tree = buildProjectTree([f("geo"), f("geo/inner"), f("geo/inner/part.step")], [], routable);
    const geo = find(tree.root, "geo")!;
    expect(geo.kind).toBe("folder");
    expect(find(geo.children!, "part.step")?.path).toBe("geo/inner/part.step");
  });
  it("groups study runs under their study from the store", () => {
    const tree = buildProjectTree([f(".kkss"), f(".kkss/project.json"), f(".kkss/runs/r1"), f(".kkss/runs/r1/solve")], [
      { id: "s1", name: "Bracket", runs: [{ id: "r1", state: "succeeded" }, { id: "r2", state: "running" }] },
    ], routable);
    const study = find(tree.root, "Bracket")!;
    expect(study.kind).toBe("study");
    expect(study.children).toHaveLength(2);
    expect(study.children?.[0]).toMatchObject({ kind: "run", runId: "r1", state: "succeeded", studyId: "s1" });
    // .kkss contents are not listed as documents.
    expect(find(tree.root, "project.json")).toBeUndefined();
  });
  it("marks documents a study references (the rename/delete warning)", () => {
    const tree = buildProjectTree(
      [f("geo/beam.step"), f("case.mdpa")],
      [{ id: "s1", name: "Bracket", runs: [], sourcePath: "geo/beam.step", meshPath: "case.mdpa" }],
      routable,
    );
    expect(find(tree.root, "beam.step")?.referencedBy).toEqual(["Bracket"]);
    expect(find(tree.root, "case.mdpa")?.referencedBy).toEqual(["Bracket"]);
  });
  it("reports truncation instead of silently dropping files", () => {
    const many = Array.from({ length: 2100 }, (_, i) => f(`f${i}.step`));
    const tree = buildProjectTree(many, [], routable);
    expect(tree.truncated).toBe(true);
    expect(tree.fileCount).toBeLessThanOrEqual(2000);
  });
});

describe("isSidecarBasename", () => {
  it("matches the cloud layer's folding (cad suffixes and mesh stem sidecars)", () => {
    expect(isSidecarBasename("a.step", "a.step.mesh.json")).toBe(true);
    expect(isSidecarBasename("a.mdpa", "a.kratosview.json")).toBe(true);
    expect(isSidecarBasename("a.mdpa", "a.other.json")).toBe(false);
    expect(isSidecarBasename("a.step", "cad-preview-macros.json")).toBe(false);
  });
});
