// Exercise the packaged CAD and Mesh servers on a T-joint or a two-bay building frame.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { servers, root, python } from "./mcp.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-frame-"));
const twoBay = process.argv.includes("--two-bay");
const name = twoBay ? "two-bay" : "joint";
const model = path.join(dir, name + ".brep");
const outputPath = path.join(dir, name + ".mdpa");
const mcp = await servers();
try {
  fs.copyFileSync(path.join(root, "cad/examples/BREP/blank.brep"), model);
  const apply = ops => mcp.call("cad__apply_edit_ops", { path: model, ops });
  const line = (start, end) => ({ op: "addLine", start, end });
  const lines = twoBay ? [
    ...[0, 4000, 8000].map(x => line([x, 0, 0], [x, 0, 3000])),
    ...[0, 4000].map(x => line([x, 0, 3000], [x + 4000, 0, 3000])),
  ] : [[-1000, 0, 0], [1000, 0, 0], [0, 0, 1000]].map(end => line([0, 0, 0], end));
  assert.equal((await apply(lines)).applied, lines.length);
  const edgeIds = lines.map((_, i) => `edge-${i}`);
  const profile = { section: "i", widthMm: 55, heightMm: 100, wallMm: 4.1, flangeMm: 5.7 };
  assert.equal((await apply([{ op: "frameMembers", edgeIds, profile, corner: "butt" }])).applied, 1);
  const args = { path: model, outputPath, divisions: 2 };
  const result = await mcp.call("cad__export_frame_mesh", args);
  assert.equal(result.nodeCount, twoBay ? 11 : 7);
  assert.equal(result.elementCount, lines.length * 2);
  const manifest = JSON.parse(fs.readFileSync(result.manifestPath, "utf8"));
  const info = await mcp.call("mesh__mesh_info", { path: outputPath });
  for (const part of manifest.parts) {
    assert.equal(info.subModelParts.find(p => p.name === part.name).counts.nodes, 3);
    if (!twoBay) assert.equal(part.member.nodeIds[0], 1);
    assert.ok(Math.abs(part.section.area - 0.00099026) < 1e-12);
  }
  assert.equal(manifest.parts.length, lines.length);
  const check = await mcp.call("cad__check_handoff_manifest", { manifestPath: result.manifestPath });
  assert.ok(check.current, JSON.stringify(check));
  await assert.rejects(mcp.call("cad__export_frame_mesh", args), /EEXIST|already exists/);
  if (process.argv.includes("--solve")) {
    const args = [path.join(root, "tools/tutorials/verifyFrame.py"), outputPath];
    if (twoBay) args.push("--two-bay");
    execFileSync(python, args, { stdio: "inherit" });
  }
  console.log("Verified frame", outputPath);
} finally {
  await mcp.close();
}
