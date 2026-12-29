import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

it("accepts a source-only build with one shared checkout and rejects a viewer pin", () => {
  const cwd = mkdtempSync(join(tmpdir(), "kkss-layout-"));
  const check = () => spawnSync(process.execPath, [resolve("tools/check-problemtypes.mjs")], { cwd, encoding: "utf8" });
  try {
    for (const viewer of ["cad", "mesh"]) {
      mkdirSync(join(cwd, viewer));
      writeFileSync(join(cwd, viewer, "package.json"), "{}");
    }
    expect(check().stderr).toContain("git submodule update --init problemtypes");
    mkdirSync(join(cwd, "problemtypes/host"), { recursive: true });
    mkdirSync(join(cwd, "problemtypes/cad"), { recursive: true });
    for (const file of ["stage.mjs", "host/package.json", "integration.patch", "mesh-files.json", "declarations.json", "cad/storage.js", "cad/editor.js", "cad/bindings.mjs"]) {
      writeFileSync(join(cwd, "problemtypes", file), "");
    }
    expect(check().status).toBe(0);
    const manifest = join(cwd, "mesh/package.json");
    for (const dependency of ["@kratos-flowgraph/flowgraph", "pyodide", "kkss-problemtypes"]) {
      writeFileSync(manifest, JSON.stringify({ dependencies: { [dependency]: "*" } }));
      expect(check().stderr).toContain("Mesh must build standalone");
    }
    writeFileSync(manifest, "{}");
    for (const viewer of ["cad", "mesh"]) {
      const file = join(cwd, viewer, ".gitmodules");
      writeFileSync(file, '[submodule "problemtypes"]\n\tpath = problemtypes\n');
      expect(check().stderr).toContain(viewer + " must use the shared");
      rmSync(file);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
