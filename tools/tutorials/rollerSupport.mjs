// Run after npm run build:tests --prefix mesh. Use the real case planner,
// MDPA writer and generated initialization process for both benchmarks.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(new URL("../../mesh/out/index.js", import.meta.url));
const { parseMdpa } = require("./parser/mdpaParser");
const { writeMdpa } = require("./parser/writers/mdpaWriter");
const { structural } = require("./problemtype/builtins/structural");
const { defaultCaseState } = require("./problemtype/api");
const { planCaseMesh } = require("./problemtype/caseMesh");
const { generateCase } = require("./problemtype/generate");

async function check(divisions) {
  const nodes = [], elements = [], supports = [];
  if (!divisions) {
    const c = Math.sqrt(3) / 2;
    nodes.push([0, 0], [c, .5], [c - .5, c + .5], [-.5, c]);
    elements.push([1, 2, 3], [1, 3, 4]);
    supports.push(2);
  } else {
    // Unit bore and outer radius 2. Split each annular cell into two triangles.
    const count = 8 * divisions;
    for (let j = 0; j <= divisions; j++) {
      const r = 1 + j / divisions;
      for (let i = 0; i < count; i++) {
        const a = i * 2 * Math.PI / count;
        nodes.push([r * Math.cos(a), r * Math.sin(a)]);
        const left = j * count + i + 1, right = j * count + (i + 1) % count + 1;
        if (!j) supports.push(left);
        if (j < divisions) elements.push([left, left + count, right + count], [left, right + count, right]);
      }
    }
  }
  const model = parseMdpa(`Begin Properties 1
End Properties
Begin Nodes
${nodes.map(([x, y], i) => `${i + 1} ${x} ${y} 0`).join("\n")}
End Nodes
Begin Elements Element2D3N
${elements.map((e, i) => `${i + 1} 1 ${e.join(" ")}`).join("\n")}
End Elements
Begin SubModelPart Body
  Begin SubModelPartNodes
${nodes.map((_, i) => i + 1).join("\n")}
  End SubModelPartNodes
  Begin SubModelPartElements
${elements.map((_, i) => i + 1).join("\n")}
  End SubModelPartElements
End SubModelPart
Begin SubModelPart Support
  Begin SubModelPartNodes
${supports.join("\n")}
  End SubModelPartNodes
End SubModelPart`);
  const state = defaultCaseState(structural.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Body", values: {} },
    { conditionId: "rollerXY", smpPath: "Support", values: divisions ? { mode: "tangential" } : { angle: 30 } },
  ];
  state.materials = [{ smpPath: "Body", lawId: "linear_elastic_plane_stress", values: {} }];
  const { caseModel } = planCaseMesh(structural, model, state, "roller", true);
  const out = await generateCase(structural, caseModel, state, "roller");
  const repair = out.extraFiles.find(f => f.name === "kkss_linear_constraints.py");
  assert.ok(repair);
  const dir = mkdtempSync(join(tmpdir(), "kkss-roller-"));
  try {
    writeFileSync(join(dir, repair.name), repair.content);
    writeFileSync(join(dir, "ProjectParameters.json"), out.projectParameters);
    writeFileSync(join(dir, "roller.mdpa"), writeMdpa(caseModel));
    execFileSync(process.env.KKSS_TUTORIAL_PYTHON || "python3",
      [fileURLToPath(new URL("./verifyRoller.py", import.meta.url)), String(divisions)],
      { cwd: dir, stdio: "inherit" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
await check(0);
await check(8);
await check(16);
