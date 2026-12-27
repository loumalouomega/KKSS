// Exercise the canonical CAD cantilever with both staged servers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { servers, root, python } from "./mcp.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-handoff-"));
const model = path.join(dir, "beam.stp");
const mesh = path.join(dir, "beam.mdpa");
let mcp;
const cad = (name, args = {}) => mcp.call("cad__" + name, { path: model, ...args });
try {
  mcp = await servers();
  fs.copyFileSync(path.join(root, "cad/examples/STP/block.stp"), model);
  await cad("apply_edit_ops", { ops: [
    { op: "translate", targets: ["solid-0"], vec: [0, 30, 0] },
    { op: "addBox", center: [0, 0, 0], size: [100, 10, 10] },
  ] });
  const scene = await cad("load_model");
  const mass = await cad("get_mass_properties", { entityId: "solid-1" });
  assert.ok(Math.abs(mass.volume - 10000) < 1e-3);
  const preset = { id: "beam-steel", name: "Beam steel", density: 7.85 };
  const created = await cad("set_part", { name: "Beam", volumes: ["solid-1"], projectMaterial: preset });
  const id = created.parts[0].id;
  assert.ok(id);
  fs.writeFileSync(model + ".simulation.json", JSON.stringify({
    version: 1, bindings: [{ name: "Beam", id }],
    state: {
      version: 1, problemtypeId: "structural", values: {}, materials: [],
      assignments: [{ conditionId: "parts", smpPath: "Beam", values: {} }],
      output: { format: "ascii", controlType: "step", interval: 1, nodalVariables: [] },
    },
  }));
  const renamed = await cad("set_part", { name: "Beam", newName: "Body" });
  assert.equal(renamed.partEvents.renamed[0].id, id);
  for (const entityId of scene.solids[1].faceIds) {
    const face = await cad("inspect", { entityId });
    if (Math.abs(face.normal?.[0]) > .99) {
      const fixed = face.center[0] < 0;
      await cad("set_part", { name: fixed ? "FixedEnd" : "LoadFace", surfaces: [entityId], role: fixed ? "fixed" : "loaded" });
    }
  }
  const exported = await cad("export_mesh", {
    format: "mdpaElements", outputPath: mesh, options: { sizeMin: 0, sizeMax: 5, dimension: 3 }, manifest: true,
  });
  const caseFile = path.join(dir, "beam.kratoscase.json");
  assert.ok(fs.existsSync(caseFile), JSON.stringify(exported));
  assert.equal(JSON.parse(fs.readFileSync(caseFile, "utf8")).assignments[0].smpPath, "Body");
  const handoff = JSON.parse(fs.readFileSync(mesh + ".handoff.json", "utf8"));
  const body = handoff.parts.find(p => p.name === "Body");
  assert.equal(body.id, id);
  assert.equal(body.material.projectId, preset.id);
  const info = await mcp.call("mesh__mesh_info", { path: mesh });
  const text = fs.readFileSync(mesh, "utf8");
  const rows = text.split("Begin Nodes")[1].split("End Nodes")[0].trim().split("\n");
  const nodeX = new Map(rows.map(row => row.trim().split(/\s+/).map(Number)));
  for (const [name, x] of [["FixedEnd", -50], ["LoadFace", 50]]) {
    const part = text.split("Begin SubModelPart " + name)[1];
    const ids = part.split("Begin SubModelPartNodes")[1].split("End SubModelPartNodes")[0].trim().split(/\s+/).map(Number);
    assert.ok(ids.length >= 4 && ids.every(id => Math.abs(nodeX.get(id) - x) < 1e-6));
    assert.equal(info.subModelParts.find(p => p.name === name).counts.nodes, ids.length);
    assert.ok(handoff.parts.find(p => p.name === name).id);
    console.log(name, ids.length);
  }
  if (process.argv.includes("--solve")) {
    execFileSync(python, [path.join(root, "tools/tutorials/verifyHandoff.py"), mesh], { stdio: "inherit" });
  }
} finally {
  await mcp?.close();
  if (process.env.KEEP_HANDOFF) console.log(dir);
  else fs.rmSync(dir, { recursive: true, force: true });
}
