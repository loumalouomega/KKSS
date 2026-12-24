import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
// @ts-expect-error -- a plain script without types
import { score, verdict } from "../tools/scoreCad.mjs";

const root = path.resolve(__dirname, "..");
const runtime = path.join(root, "out", "cad-runtime");

describe("CAD model scoring", () => {
  it("needs both the distance and the volume", () => {
    expect(verdict(60, 60, 0).match).toBe(true);
    expect(verdict(60, 61.8, 0.04).why).toContain("volume");
    expect(verdict(60, 60, 0.3).why).toContain("apart");
  });

  // CI builds first; the real CAD server does the measuring.
  it.skipIf(!fs.existsSync(path.join(runtime, "dist", "mcp-server.js")))("scores a shape against itself as a match, and one scaled by 1% as not", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-score-test-"));
    const at = (side: string, name: string) => path.join(folder, side, `${name}.stp`);
    for (const side of ["reference", "candidate"]) fs.mkdirSync(path.join(folder, side));
    const block = path.join(root, "cad/examples/STP/block.stp");
    for (const name of ["same", "scaled", "unfinished", "doubtful"]) fs.copyFileSync(block, at("reference", name));
    for (const name of ["same", "scaled"]) fs.copyFileSync(block, at("candidate", name));
    fs.writeFileSync(path.join(folder, "excluded.json"), JSON.stringify({ doubtful: "two readings of the description" }));
    const client = new Client({ name: "score-test", version: "1" });
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(runtime, "dist", "mcp-server.js")], env: { ...process.env, CAD_PREVIEW_ROOT: runtime } as Record<string, string>, stderr: "ignore" }));
      await client.callTool({ name: "apply_edit_ops", arguments: { path: at("candidate", "scaled"), ops: [{ op: "scale", targets: ["solid-0"], center: [0, 0, 0], factors: [1.01, 1.01, 1.01] }] } });
      // The edit stays beside the file, unsaved: it must count all the same.
      const out = await score(folder);
      expect([out.matched, out.scored, out.excluded]).toEqual([1, 3, 1]);
      const by = Object.fromEntries(out.cases.map((c: { name: string }) => [c.name, c]));
      expect(by.same.match).toBe(true);
      expect(by.scaled.why).toContain("volume");
      expect(by.unfinished.why).toContain("no model");
    } finally {
      await client.close();
      fs.rmSync(folder, { recursive: true, force: true });
    }
  }, 180_000);
});
