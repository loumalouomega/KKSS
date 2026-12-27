// node tools/tutorials/portalCombinations.mjs path/to/beam-results.jsonl
// Use KKSS's linear combinations evaluator on responses from the same run.
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const [header, ...frames] = readFileSync(process.argv[2], "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const { portal } = header;
if (!portal || portal.cases.length !== frames.length) throw Error("Expected a complete industrial portal run");
const result = await build({
  entryPoints: [fileURLToPath(new URL("../../app/main/services/workflows/loadCombinations.ts", import.meta.url))],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
const { evaluateLoadCombinations } = await import(
  "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);
const cases = [],
  combinations = [],
  directSolves = [];
const stiffnessRevision = "single-linear-run";
for (const [i, frame] of frames.entries()) {
  const { name, factors } = portal.cases[i];
  if (frame.case !== name) throw Error("Unexpected load order at " + name);
  const nodes = new Map(frame.members.flatMap((m) => m.nodes.map((n) => [n.id, n])));
  const responses = [
    ...portal.ridge.map((id) => ({ id: "ridge-y-" + id, unit: "m", value: nodes.get(id).u[1] })),
    ...portal.eaves.map((id) => ({ id: "eave-x-" + id, unit: "m", value: nodes.get(id).u[0] })),
    ...frame.reactions.map((r) => ({ id: "support-y-" + r.node, unit: "N", value: r.force[1] })),
  ];
  if (Object.keys(factors).length === 1) {
    cases.push({ id: name, actionType: name === "G" ? "permanent" : "variable", stiffnessRevision, responses });
  } else {
    combinations.push({ id: name, factors });
    directSolves.push({ combinationId: name, stiffnessRevision, responses });
  }
}
const report = evaluateLoadCombinations({
  cases,
  combinations,
  directSolves,
  exclusivityGroups: { variable: cases.filter((c) => c.id !== "G").map((c) => c.id) },
});
console.log(JSON.stringify(report, null, 2));
if (report.combinations.some((c) => !c.directSolve.withinTolerance)) process.exitCode = 1;
