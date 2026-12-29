// Exercise the packaged CAD and Mesh servers on a five-way spatial joint.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { servers, root, python } from "./mcp.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-frame-"));
const model = path.join(dir, "spatial.brep");
const outputPath = path.join(dir, "spatial.mdpa");
const mcp = await servers();
try {
  fs.copyFileSync(path.join(root, "cad/examples/BREP/blank.brep"), model);
  const apply = ops => mcp.call("cad__apply_edit_ops", { path: model, ops });
  const ends = [[-1000, 0, 0], [1000, 0, 0], [0, -1000, 0], [0, 1000, 0], [0, 0, 1000]];
  assert.equal((await apply(ends.map(end => ({ op: "addLine", start: [0, 0, 0], end })))).applied, ends.length);
  const profile = { section: "i", widthMm: 55, heightMm: 100, wallMm: 4.1, flangeMm: 5.7 };
  assert.equal((await apply([{ op: "frameMembers", edgeIds: ends.map((_, i) => `edge-${i}`), profile, corner: "butt" }])).applied, 1);
  // Five lines precede the frame operation. The Y arms start at the joint.
  const releases = ["edge-2", "edge-3"].map(edgeId => ({ opIndex: ends.length, edgeId, end: "start", axis: 3 }));
  // Release the other bending direction on one arm to exercise mixed vector widths.
  releases.push({ ...releases[0], axis: 2 });
  const args = { path: model, outputPath, divisions: 2, releases };
  const result = await mcp.call("cad__export_frame_mesh", args);
  assert.equal(result.nodeCount, 11);
  assert.equal(result.elementCount, 10);
  const manifest = JSON.parse(fs.readFileSync(result.manifestPath, "utf8"));
  const info = await mcp.call("mesh__mesh_info", { path: outputPath });
  for (const part of manifest.parts) {
    assert.equal(info.subModelParts.find(p => p.name === part.name).counts.nodes, 3);
    assert.equal(part.member.nodeIds[0], 1);
    const requested = releases.filter(r => r.edgeId === part.member.edgeId).map(({ end, axis }) => ({ end, axis }));
    assert.deepEqual(part.member.releases ?? [], requested);
    assert.ok(Math.abs(part.section.area - 0.00099026) < 1e-12);
  }
  assert.equal(manifest.parts.length, ends.length);
  const check = await mcp.call("cad__check_handoff_manifest", { manifestPath: result.manifestPath });
  assert.ok(check.current, JSON.stringify(check));
  await assert.rejects(mcp.call("cad__export_frame_mesh", args), /EEXIST|already exists/);
  if (process.argv.includes("--solve")) {
    const solve = file => execFileSync(python,
      [path.join(root, "tools/tutorials/verifySpatialFrame.py"), file, result.manifestPath], { stdio: "inherit" });
    solve(outputPath);
    if (process.argv.includes("--round-trip")) {
      const require = createRequire(import.meta.url);
      const { parseMdpaWasm, writeMdpaWasm } = require(path.join(root, "mesh-host/out/parser/mdpaWasm.js"));
      const { parseMdpaTs } = require(path.join(root, "mesh-host/out/parser/mdpaParser.js"));
      const { writeMdpaTs } = require(path.join(root, "mesh-host/out/parser/writers/mdpaWriter.js"));
      const sourceText = fs.readFileSync(outputPath, "utf8");
      const rewritten = writeMdpaWasm(parseMdpaWasm(sourceText), { sourceText });
      assert.equal(rewritten, writeMdpaTs(parseMdpaTs(sourceText), { sourceText }));
      const copy = path.join(dir, "rewritten.mdpa");
      fs.writeFileSync(copy, rewritten);
      solve(copy);
    }
  }
  console.log("Verified frame", outputPath);
} finally {
  await mcp.close();
}
