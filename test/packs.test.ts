import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { exportPack, installPack, installedPacks, packPath, removePack } from "../app/main/services/workflows/packs";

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
  it("holds data only", () => {
    expect([lib, "cad-preview-mesh-presets.json"].every(packPath)).toBe(true);
    expect([".kratos/problemtypes/x.js", "cad-preview-macros.json", ".kratos/materials/../x.json", "a.json"].some(packPath)).toBe(false);
  });
});
