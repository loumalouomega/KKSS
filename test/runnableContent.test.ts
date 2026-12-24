import { afterAll, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { classifyRunnable, renderRunnable, runnableContentTool, scanProjectSource } from "../app/main/services/workflows/runnableContent";
import { zipStore } from "../app/main/services/diagnosticsCore";

const temps: string[] = [];
async function project(files: Record<string, string>): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-run-"));
  temps.push(dir);
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), text);
  }
  return dir;
}
afterAll(async () => { for (const dir of temps) await fs.rm(dir, { recursive: true, force: true }); });

describe("what a received project can run", () => {
  it("lists a changed MainKratos.py, a problemtype and an assistant hook with what starts each", async () => {
    const dir = await project({
      "case/MainKratos.py": "import helper\nhelper.go()\n",
      "case/helper.py": "def go(): pass\n",
      ".kratos/problemtypes/mine.js": "exports.x = 1;",
      ".kkss/assistant/hooks.json": "{}",
      "case/mesh.mdpa": "",
    });
    const report = await scanProjectSource(dir);
    const byPath = Object.fromEntries(report.files.map((f) => [f.path, f]));
    expect(Object.keys(byPath).sort()).toEqual([".kkss/assistant/hooks.json", ".kratos/problemtypes/mine.js", "case/MainKratos.py", "case/helper.py"]);
    expect(byPath["case/MainKratos.py"]).toMatchObject({ kind: "python", indirect: true });
    expect(byPath["case/helper.py"].indirect).toBeUndefined();
    expect(byPath[".kratos/problemtypes/mine.js"].startedBy).toContain("folder is opened");
    expect(renderRunnable(report)).toContain("does not mean the project is safe");
  });
  it("says nothing runs when there are only meshes and settings", async () => {
    const dir = await project({ "a.mdpa": "", "a.kratoscase.json": "{}", ".git/config": "[core]\n\tbare = false\n" });
    const report = await scanProjectSource(dir);
    expect(report.files).toEqual([]);
    expect(report.summary).toMatch(/^Nothing in it runs code/);
  });
  it("finds Git programs, and reads an exported archive", async () => {
    const dir = await project({ ".git/config": "[core]\n\thooksPath = x\n" });
    expect((await scanProjectSource(dir)).files.map((f) => f.kind)).toEqual(["git-config"]);
    const zip = zipStore([{ name: "manifest.json", data: Buffer.from("{}") }, { name: "files/run.sh", data: Buffer.from("echo hi\n") }]);
    const archive = path.join(dir, "p.zip");
    await fs.writeFile(archive, zip);
    expect((await runnableContentTool(() => undefined).invoke({ path: archive }) as { files: unknown[] }).files).toHaveLength(1);
    await expect(runnableContentTool(() => undefined).invoke({})).rejects.toThrow(/folder/);
  });
  it("skips git's sample hooks", () => {
    expect(classifyRunnable(".git/hooks/pre-commit.sample")).toBeNull();
    expect(classifyRunnable(".git/hooks/pre-commit")).toBe("git-hook");
  });
});
