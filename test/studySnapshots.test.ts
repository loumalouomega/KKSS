import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Study } from "../app/main/services/workflows/contracts";
import { fileRevision } from "../app/main/services/workflows/project";
import {
  createStudySnapshot,
  listStudySnapshots,
  loadSnapshotPayload,
  previewSnapshotDiff,
} from "../app/main/services/workflows/snapshots";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-snap-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("study snapshots", () => {
  it("creates hashed snapshots without copying meshes/results and detects missing or changed meshes", async () => {
    const root = makeTempDir();
    const sourcePath = path.join(root, "part.step");
    const meshPath = path.join(root, "part.mdpa");
    fs.writeFileSync(sourcePath, "STEP-DATA");
    fs.writeFileSync(meshPath, "MDPA-V1");
    fs.writeFileSync(`${sourcePath}.mesh.json`, '{"size":1.5}');
    fs.writeFileSync(`${sourcePath}.edits.json`, '{"ops":[{"op":"fillet"}]}');

    const study: Study = {
      id: "study-1",
      name: "Bracket",
      source: { kind: "project", path: "part.step", revision: await fileRevision(sourcePath) },
      meshing: { size: 1.5 },
      mesh: { kind: "project", path: "part.mdpa", revision: await fileRevision(meshPath) },
      caseSettings: { problemtype: "structural", values: { E: 2.1e11 } },
      runs: [],
    };

    const manifest = await createStudySnapshot(root, study, {
      name: "before-refine",
      note: "Baseline coarse mesh setup",
      now: 1700000000000,
    });
    expect(manifest.id).toBe("before-refine-1700000000000");
    expect(manifest.files).toContain("meshOptions.sidecar.json");
    expect(manifest.files).toContain("edits.sidecar.json");
    expect(manifest.files).not.toContain("part.mdpa");

    let list = await listStudySnapshots(root, "study-1");
    expect(list).toHaveLength(1);
    expect(list[0]?.meshStatus).toBe("current");

    // Change mesh on disk -> status becomes changed
    fs.writeFileSync(meshPath, "MDPA-V2");
    list = await listStudySnapshots(root, "study-1");
    expect(list[0]?.meshStatus).toBe("changed");

    // Remove mesh -> status becomes missing
    fs.rmSync(meshPath);
    list = await listStudySnapshots(root, "study-1");
    expect(list[0]?.meshStatus).toBe("missing");

    // Diff & payload load
    const payload = await loadSnapshotPayload(root, manifest.id);
    const modifiedStudy: Study = {
      ...study,
      meshing: { size: 0.5 },
      caseSettings: { problemtype: "structural", values: { E: 7.0e10 } },
    };
    const diff = previewSnapshotDiff(modifiedStudy, payload);
    expect(diff.changedCasePaths).toEqual(["values.E"]);
    expect(diff.changedMeshingPaths).toEqual(["size"]);
  });

  it("refuses to load a snapshot whose file hash was tampered with", async () => {
    const root = makeTempDir();
    const sourcePath = path.join(root, "part.step");
    fs.writeFileSync(sourcePath, "STEP-DATA");
    const study: Study = {
      id: "study-1",
      name: "Bracket",
      source: { kind: "project", path: "part.step", revision: await fileRevision(sourcePath) },
      meshing: { size: 2 },
      caseSettings: { problemtype: "structural" },
      runs: [],
    };
    const manifest = await createStudySnapshot(root, study, { name: "tamper-test", now: 1700000000001 });
    fs.writeFileSync(path.join(root, ".kkss", "snapshots", manifest.id, "caseSettings.json"), '{"tampered":true}');
    await expect(loadSnapshotPayload(root, manifest.id)).rejects.toThrow(/failed hash check/);
  });
});
