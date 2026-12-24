import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { TurnHistory } from "../app/main/services/chat/turnHistory";
import { TurnUndo } from "../app/main/services/chat/turnUndo";

async function turn(model: string, content: string): Promise<TurnUndo> {
  const undo = new TurnUndo();
  await undo.before("cad__set_part", JSON.stringify({ path: model }), undefined);
  fs.writeFileSync(model, content);
  await undo.finish();
  return undo;
}

describe("turn history", () => {
  it("undoes newest first, redoes in order, and drops the redo on a new change", async () => {
    const model = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "turns-")), "a.step");
    const read = () => fs.readFileSync(model, "utf8");
    fs.writeFileSync(model, "0");
    const history = new TurnHistory();
    history.add(await turn(model, "1"));
    history.add(await turn(model, "2"));
    await history.swap();
    expect(read()).toBe("1");
    expect(history.changes()).toMatchObject({ state: "redo", earlier: true });
    await history.swap(true);
    expect(read()).toBe("0");
    expect(history.changes()?.earlier).toBeUndefined();
    await history.swap();
    expect(read()).toBe("1");
    history.add(await turn(model, "3"));
    expect(history.changes()).toMatchObject({ state: "undo" });
    await history.swap();
    expect(read()).toBe("1");
    await expect(history.swap(true)).resolves.toBeTruthy();
    expect(read()).toBe("0");
    await expect(history.swap(true)).rejects.toThrow(/nothing/);
  });
});
