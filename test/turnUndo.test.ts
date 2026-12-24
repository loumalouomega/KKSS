import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { TurnUndo } from "../app/main/services/chat/turnUndo";

const read = (f: string) => fs.readFile(f, "utf8").catch(() => null);

describe("turn undo", () => {
  async function turn() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "undo-"));
    const model = path.join(dir, "a.step"), mesh = `${model}.mesh.json`, parts = `${model}.parts.json`, project = path.join(dir, ".kkss/project.json");
    await fs.mkdir(path.dirname(project));
    await fs.writeFile(model, "geometry"); await fs.writeFile(parts, "old parts"); await fs.writeFile(project, "old study");
    const undo = new TurnUndo();
    await undo.before("cad__set_part", JSON.stringify({ path: model }), dir);
    await undo.before("app__study_set_settings", "{}", dir);
    await fs.writeFile(parts, "new parts"); await fs.writeFile(mesh, "new mesh"); await fs.writeFile(project, "new study");
    return { undo, model, mesh, parts, project };
  }

  it("restores all three files exactly, and redo brings the changes back", async () => {
    const { undo, mesh, parts, project } = await turn();
    expect((await undo.finish())!.files.sort()).toEqual([parts, mesh, project].sort());
    expect((await undo.swap()).state).toBe("redo");
    expect([await read(parts), await read(mesh), await read(project)]).toEqual(["old parts", null, "old study"]);
    await undo.swap();
    expect([await read(parts), await read(mesh), await read(project)]).toEqual(["new parts", "new mesh", "new study"]);
  });
  it("touches nothing when a file changed after the turn", async () => {
    const { undo, parts, project } = await turn();
    await undo.finish();
    await fs.writeFile(parts, "the user's edit");
    await expect(undo.swap()).rejects.toThrow(/parts\.json has changed/);
    expect(await read(project)).toBe("new study");
  });
  it("names a tool it cannot cover instead of guessing", async () => {
    const undo = new TurnUndo();
    await undo.before("mesh__case_run", "{}", undefined);
    expect(await undo.finish()).toEqual({ state: "undo", files: [], notCovered: ["mesh__case_run"] });
    await expect(undo.swap()).rejects.toThrow(/nothing to take back/);
  });
});
