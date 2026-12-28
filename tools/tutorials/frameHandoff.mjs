// Exercise the packaged CAD and Mesh servers on an actual three-way joint.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { servers, root, python } from "./mcp.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-frame-"));
const model = path.join(dir, "joint.brep");
const outputPath = path.join(dir, "joint.mdpa");
const mcp = await servers();
try {
  fs.copyFileSync(path.join(root, "cad/examples/BREP/blank.brep"), model);
  const apply = ops => mcp.call("cad__apply_edit_ops", { path: model, ops });
  const ends = [[-1000, 0, 0], [1000, 0, 0], [0, 0, 1000]];
  assert.equal((await apply(ends.map(end => ({ op: "addLine", start: [0, 0, 0], end })))).applied, 3);
  const profile = { section: "i", widthMm: 55, heightMm: 100, wallMm: 4.1, flangeMm: 5.7 };
  assert.equal((await apply([{ op: "frameMembers", edgeIds: ["edge-0", "edge-1", "edge-2"], profile, corner: "butt" }])).applied, 1);
  const args = { path: model, outputPath, divisions: 2 };
  const result = await mcp.call("cad__export_frame_mesh", args);
  assert.equal(result.nodeCount, 7);
  assert.equal(result.elementCount, 6);
  const manifest = JSON.parse(fs.readFileSync(result.manifestPath, "utf8"));
  const info = await mcp.call("mesh__mesh_info", { path: outputPath });
  for (const part of manifest.parts) {
    assert.equal(info.subModelParts.find(p => p.name === part.name).counts.nodes, 3);
    assert.equal(part.member.nodeIds[0], 1);
    assert.ok(Math.abs(part.section.area - 0.00099026) < 1e-12);
  }
  assert.equal(manifest.parts.length, 3);
  const check = await mcp.call("cad__check_handoff_manifest", { manifestPath: result.manifestPath });
  assert.ok(check.current, JSON.stringify(check));
  await assert.rejects(mcp.call("cad__export_frame_mesh", args), /EEXIST|already exists/);
  if (process.argv.includes("--solve")) {
    execFileSync(python, [path.join(root, "tools/tutorials/verifyFrame.py"), outputPath], { stdio: "inherit" });
  }
  console.log("Verified frame", outputPath);
} finally {
  await mcp.close();
}
