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

it("names a sibling commit that CAD or Problemtypes still tests against", () => {
  const cwd = mkdtempSync(join(tmpdir(), "kkss-pins-"));
  const git = (...args: string[]) => expect(spawnSync("git", args, { cwd }).status).toBe(0);
  const check = () => spawnSync(process.execPath, [resolve("tools/check-problemtypes.mjs")], { cwd, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "" } });
  const [old, current] = ["a".repeat(40), "b".repeat(40)];
  const write = (file: string, text: string) => {
    mkdirSync(join(cwd, file, ".."), { recursive: true });
    writeFileSync(join(cwd, file), text);
  };
  try {
    for (const file of ["stage.mjs", "host/package.json", "integration.patch", "mesh-files.json", "declarations.json", "cad/storage.js", "cad/editor.js", "cad/bindings.mjs"]) write(`problemtypes/${file}`, "");
    for (const viewer of ["cad", "mesh"]) write(`${viewer}/package.json`, "{}");
    write("cad/.github/actions/standalone-problemtypes/action.yml", `git fetch https://github.com/loumalouomega/KKSS-Problemtypes.git ${old}\n`);
    write("problemtypes/.github/workflows/ci.yml", `          ref: ${current}\n          path: mesh\n`);
    expect(check()).toMatchObject({ status: 0, stderr: "" });
    git("init", "-q");
    for (const name of ["mesh", "problemtypes"]) git("update-index", "--add", "--cacheinfo", `160000,${current},${name}`);
    const { status, stderr } = check();
    expect(status).toBe(0);
    expect(stderr).toBe("Warning: cad/.github/actions/standalone-problemtypes/action.yml tests problemtypes at aaaaaaa, KKSS uses bbbbbbb\n");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
