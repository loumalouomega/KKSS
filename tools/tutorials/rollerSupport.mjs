// Run after npm run build:tests --prefix mesh. Use the real case planner,
// MDPA writer and generated initialization process for the support benchmarks.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(new URL("../../mesh-host/out/index.js", import.meta.url));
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
  return solve(nodes, elements, supports, divisions, false);
}

// A prism along (1,1,0) exercises the mixed-component MPC process. The
// width is sqrt(2), height 1 and length 4 sqrt(2), with no rounded vertices.
function checkFlat(n) {
  const nodes = [], elements = [], supports = [];
  const step = (n + 1) ** 2;
  for (let i = 0; i <= 16 * n; i++) {
    for (let k = 0; k <= n; k++) {
      for (let j = 0; j <= n; j++) {
        const x = i / (4 * n), y = j / n - 0.5;
        nodes.push([x - y, x + y, k / n - 0.5]);
        const a = nodes.length, b = a + n + 1;
        if (i === 16 * n) supports.push(a);
        else if (j < n && k < n) elements.push([
          a, a + step, a + step + 1, a + 1, b, b + step, b + step + 1, b + 1,
        ]);
      }
    }
  }
  return solve(nodes, elements, supports, n, true);
}

async function solve(nodes, elements, supports, divisions, flat) {
  const model = parseMdpa(`Begin Properties 1
End Properties
Begin Nodes
${nodes.map(([x, y, z = 0], i) => `${i + 1} ${x} ${y} ${z}`).join("\n")}
End Nodes
Begin Elements ${flat ? "Element3D8N" : "Element2D3N"}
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
    flat ? { conditionId: "keepFlat", smpPath: "Support", values: {} } :
      { conditionId: "rollerXY", smpPath: "Support", values: divisions ? { mode: "tangential" } : { angle: 30 } },
  ];
  state.materials = [{ smpPath: "Body", lawId: flat ? "linear_elastic_3d" : "linear_elastic_plane_stress", values: {} }];
  const { caseModel } = planCaseMesh(structural, model, state, "roller", true);
  const out = await generateCase(structural, caseModel, state, "roller");
  const repair = out.extraFiles.find(f => f.name === "kkss_linear_constraints.py");
  assert.ok(repair);
  const dir = mkdtempSync(join(tmpdir(), "kkss-roller-"));
  try {
    writeFileSync(join(dir, repair.name), repair.content);
    writeFileSync(join(dir, "ProjectParameters.json"), out.projectParameters);
    writeFileSync(join(dir, "roller.mdpa"), writeMdpa(caseModel));
    const run = (...args) => execFileSync(process.env.KKSS_TUTORIAL_PYTHON || "python3",
      [fileURLToPath(new URL(flat ? "./verifyFlat.py" : "./verifyRoller.py", import.meta.url)), String(divisions), ...args],
      { cwd: dir, stdio: "inherit" });
    run();
    if (flat && divisions === 2) run("--free");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
await check(0);
await check(8);
await check(16);
await checkFlat(2);
await checkFlat(4);
