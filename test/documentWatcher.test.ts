import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeFileAtomic, writeFileAtomicSync } from "../app/main/services/atomicWrite";
import {
  DocumentWatcher,
  watchedPathsForDocument,
  type ExternalChangeEvent,
} from "../app/main/services/documentWatcher";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-docwatch-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("watchedPathsForDocument", () => {
  it("computes CAD sidecar paths beside the model file", () => {
    const res = watchedPathsForDocument("cad", "/tmp/models/bracket.step");
    expect(res.document).toBe(path.resolve("/tmp/models/bracket.step"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/bracket.step.edits.json"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/bracket.step.mesh.json"));
  });

  it("computes Mesh sidecar paths from the file stem", () => {
    const res = watchedPathsForDocument("mesh", "/tmp/models/plate.mdpa");
    expect(res.document).toBe(path.resolve("/tmp/models/plate.mdpa"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/plate.kratosrun.json"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/plate.kratosview.json"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/plate.kratosmonitors.json"));
    expect(res.sidecars).toContain(path.resolve("/tmp/models/plate.kratosrules.json"));
  });
});

describe("DocumentWatcher", () => {
  it("ignores the app's own atomic writes and detects external writes", async () => {
    const dir = makeTempDir();
    const docPath = path.join(dir, "part.step");
    const sidecarPath = `${docPath}.edits.json`;
    await writeFileAtomic(docPath, "STEP-v1");
    writeFileAtomicSync(sidecarPath, '{"ops":[]}');

    const events: ExternalChangeEvent[] = [];
    const watcher = new DocumentWatcher({
      onExternalChange: (event) => events.push(event),
    });
    watcher.watchTab("tab-1", "cad", docPath);

    try {
      // Own atomic writes must not fire external change events.
      expect(await watcher.handlePathChange("tab-1", docPath)).toBe(false);
      expect(await watcher.handlePathChange("tab-1", sidecarPath)).toBe(false);
      expect(events).toHaveLength(0);
      expect(watcher.externallyChangedFiles()).toEqual([]);

      // External write to the document fires an external change event.
      fs.writeFileSync(docPath, "STEP-v2-external", "utf8");
      expect(await watcher.handlePathChange("tab-1", docPath)).toBe(true);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        tabId: "tab-1",
        mode: "cad",
        filePath: path.resolve(docPath),
        changedPath: path.resolve(docPath),
        kind: "document",
      });
      expect(watcher.isExternallyChanged("tab-1")).toBe(true);
      expect(watcher.externallyChangedFiles()).toEqual([path.resolve(docPath)]);

      // Duplicate notification with unchanged bytes does not re-fire.
      expect(await watcher.handlePathChange("tab-1", docPath)).toBe(false);

      // Clearing after reload / Keep mine resets the flag.
      watcher.clearExternalChange("tab-1");
      expect(watcher.isExternallyChanged("tab-1")).toBe(false);
      expect(watcher.externallyChangedFiles()).toEqual([]);

      // External write to sidecar fires with kind: "sidecar".
      fs.writeFileSync(sidecarPath, '{"ops":[{"op":"fillet"}]}', "utf8");
      expect(await watcher.handlePathChange("tab-1", sidecarPath)).toBe(true);
      expect(events).toHaveLength(2);
      expect(events[1]?.kind).toBe("sidecar");
    } finally {
      watcher.dispose();
    }
  });
});
