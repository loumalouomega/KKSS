import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { TurnUndo } from "../app/main/services/chat/turnUndo";

const root = path.resolve(__dirname, "..");
const runtime = path.join(root, "out", "cad-runtime");
const server = path.join(runtime, "dist", "mcp-server.js");

// The shipped CAD server writes the files; undo has to put back exactly what it changed.
describe.skipIf(!fs.existsSync(server))("undo of a turn with the real CAD server", () => {
  it("restores the model's files byte for byte after a hole and a Part change, and redoes them", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-undo-cad-"));
    const client = new Client({ name: "undo-test", version: "1.0.0" });
    const files = () => Object.fromEntries(fs.readdirSync(dir).sort().map(name => [name, fs.readFileSync(path.join(dir, name)).toString("base64")]));
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env: { ...process.env, CAD_PREVIEW_ROOT: runtime } as Record<string, string>, stderr: "pipe" }));
      const model = path.join(dir, "block.stp");
      fs.copyFileSync(path.join(root, "cad/examples/STP/block.stp"), model);
      const call = async (name: string, args: Record<string, unknown>) => {
        const result = await client.callTool({ name, arguments: args });
        expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      };
      await call("set_part", { path: model, name: "Solid", volumes: ["solid-0"] });
      const start = files();
      const undo = new TurnUndo();
      const turn = async (name: string, args: Record<string, unknown>) => { await undo.before(`cad__${name}`, JSON.stringify(args), undefined); await call(name, args); };
      await turn("apply_edit_ops", { path: model, ops: [{ op: "hole", target: "solid-0", position: [1.5, 2, 5], direction: [0, 0, -1], diameter: 1, depth: 2 }] });
      await turn("set_part", { path: model, name: "Held", surfaces: ["face-3"] });
      const changes = await undo.finish();
      const changed = files();
      expect(changed).not.toEqual(start);
      expect(changes?.notCovered).toEqual([]);
      await undo.swap();
      expect(files()).toEqual(start);
      await undo.swap();
      expect(files()).toEqual(changed);
      // A later hand edit blocks the whole undo.
      fs.appendFileSync(model + ".parts.json", " ");
      await expect(undo.swap()).rejects.toThrow(/has changed since/);
    } finally {
      await client.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
