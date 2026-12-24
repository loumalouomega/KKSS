import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { enablePackScripts, exportPack, installPack, installedPacks, packPath, packScripts, removePack } from "../app/main/services/workflows/packs";

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "pack-"));
const meta = { name: "steels", version: "1.0.0", licence: "CC0", minimumKkss: "4.0.0", requires: [] };
const lib = ".kratos/materials/steels.json";

async function made(overrides: Partial<typeof meta> = {}) {
  const root = await temp();
  await fs.mkdir(path.join(root, ".kratos/materials"), { recursive: true });
  await fs.writeFile(path.join(root, lib), '{"presets":[]}');
  const out = path.join(root, "p.zip");
  await exportPack(root, { ...meta, ...overrides }, [lib], out);
  return fs.readFile(out);
}

describe("data packs", () => {
  it("installs into a clean project, then removes keeping changed files", async () => {
    const bytes = await made(), root = await temp();
    await installPack(root, bytes, "4.1.0");
    expect(await fs.readFile(path.join(root, lib), "utf8")).toBe('{"presets":[]}');
    expect((await installedPacks(root)).map(p => p.name)).toEqual(["steels"]);
    await fs.writeFile(path.join(root, lib), "mine");
    expect(await removePack(root, "steels")).toEqual({ removed: [], kept: [lib] });
    expect(await installedPacks(root)).toEqual([]);
  });
  it("refuses a newer KKSS, a missing dependency and an existing file before writing", async () => {
    const root = await temp();
    await expect(installPack(root, await made({ minimumKkss: "9.0.0" }), "4.1.0")).rejects.toThrow(/9\.0\.0 or newer/);
    await expect(installPack(root, await made({ requires: ["base"] } as never), "4.1.0")).rejects.toThrow(/first: base/);
    await expect(fs.access(path.join(root, lib))).rejects.toThrow();
    await fs.mkdir(path.join(root, ".kratos/materials"), { recursive: true });
    await fs.writeFile(path.join(root, lib), "mine");
    await expect(installPack(root, await made(), "4.1.0")).rejects.toThrow(/already exist/);
    expect(await fs.readFile(path.join(root, lib), "utf8")).toBe("mine");
  });
  it("holds libraries and scripts, and nothing else", () => {
    expect([lib, "cad-preview-mesh-presets.json", ".kratos/problemtypes/x.js", "cad-preview-macros.json"].every(packPath)).toBe(true);
    expect([".kratos/problemtypes/x.sh", ".kratos/problemtypes/../x.js", ".kkss/assistant/hooks.json", ".kratos/materials/../x.json", "a.json"].some(packPath)).toBe(false);
  });
});

describe("packs with scripts", () => {
  const script = ".kratos/problemtypes/beam.js", macros = "cad-preview-macros.json";
  async function packed() {
    const root = await temp();
    await fs.mkdir(path.join(root, ".kratos/problemtypes"), { recursive: true });
    await fs.writeFile(path.join(root, script), "module.exports = 1");
    await fs.writeFile(path.join(root, macros), "{}");
    const out = path.join(root, "s.zip");
    await exportPack(root, meta, [script, macros], out);
    return fs.readFile(out);
  }
  const read = (file: string) => fs.readFile(file, "utf8").catch(() => null);

  it("keeps scripts off until they are turned on, and asks again after an update", async () => {
    const root = await temp(), bytes = await packed();
    await installPack(root, bytes, "4.1.0");
    expect([await read(path.join(root, script)), await read(path.join(root, macros))]).toEqual([null, null]);
    expect(await packScripts(root, "steels")).toMatchObject({ scripts: [script, macros], on: false });
    expect(await enablePackScripts(root, "steels")).toEqual([script, macros]);
    expect(await read(path.join(root, script))).toBe("module.exports = 1");
    expect((await packScripts(root, "steels")).on).toBe(true);
    await removePack(root, "steels");
    expect([await read(path.join(root, script)), await read(path.join(root, ".kkss/packs/steels/" + script))]).toEqual([null, null]);
    await installPack(root, bytes, "4.1.0");
    expect((await packScripts(root, "steels")).on).toBe(false);
  });

  it("turns nothing on when a waiting script was changed or a file is in the way", async () => {
    const root = await temp();
    await installPack(root, await packed(), "4.1.0");
    await fs.writeFile(path.join(root, macros), "mine");
    await expect(enablePackScripts(root, "steels")).rejects.toThrow(/already exists/);
    await fs.rm(path.join(root, macros));
    await fs.writeFile(path.join(root, ".kkss/packs/steels", script), "other");
    await expect(enablePackScripts(root, "steels")).rejects.toThrow(/changed since/);
    expect(await read(path.join(root, script))).toBeNull();
  });
});
