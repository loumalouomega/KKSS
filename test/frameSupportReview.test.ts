import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { macroSummaries } from "../app/main/services/cadLibrarySummaries";
import { parseScriptLibraryJson } from "../cad/src/scriptLibrary";
import { compileParametricScript } from "../cad/src/parametricScript";
import { planFrameMembers } from "../cad/src/frameMembers";
import { reviewFrameEnds } from "../cad/src/frameJoinReview";
import { frameBeamMesh } from "../cad/src/frameBeamMesh";

it("maps the starter truss support proposals to shared beam nodes without picking restraints", () => {
  const library = parseScriptLibraryJson(readFileSync("cad/macros/starter-library.json", "utf8"));
  const name = "king-post-truss";
  const entry = macroSummaries(library, new Set()).find(item => item.name === name);
  expect(entry).toMatchObject({ readOnly: true, parameters: [
    { name: "span", expr: "8000" }, { name: "rise", expr: "3000" },
  ] });
  const { ops } = compileParametricScript(library[name].script, {});
  const frame = ops[5];
  if (frame.op !== "frameMembers") throw new Error("Missing truss frame");
  const skeleton = ops.slice(0, 5).map((op, i) => {
    if (op.op !== "addLine") throw new Error("Expected a design line");
    return { id: frame.edgeIds[i], start: op.start, end: op.end };
  });
  const profile = { ...frame.profile, name };
  const records = [{
    opIndex: 5, edgeIds: frame.edgeIds, profile, angleDeg: 0, corner: "butt" as const,
    skeleton, plan: planFrameMembers(skeleton, profile, { corner: frame.corner }),
  }];
  const review = reviewFrameEnds(records, 1);
  expect(review.openEnds).toEqual([]);
  expect(review.supportCandidates.map(c => c.point[0]).sort((a, b) => a - b)).toEqual([0, 4000, 8000]);
  const { parts, mdpa } = frameBeamMesh(records, 2);
  const proposed = review.supportCandidates.map(({ members: [tip] }) => {
    const { member } = parts.find(p => p.member.opIndex === tip.opIndex && p.member.edgeId === tip.edgeId)!;
    return member.nodeIds.at(tip.end === "start" ? 0 : -1);
  });
  const [left, right] = parts.map(p => p.member.nodeIds);
  expect(proposed).toEqual(expect.arrayContaining([left[0], left.at(-1), right.at(-1)]));
  expect(left.at(-1)).toBe(right[0]);
  expect(mdpa).not.toContain("Begin NodalData");
});
