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
    mkdirSync(join(cwd, "problemtypes/cad"), { recursive: true });
    for (const file of ["stage.mjs", "mesh-files.json", "declarations.json", "cad/storage.js", "cad/editor.js", "cad/bindings.mjs"]) {
      writeFileSync(join(cwd, "problemtypes", file), "");
    }
    expect(check().status).toBe(0);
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
