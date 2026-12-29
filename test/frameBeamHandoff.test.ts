import { expect, it } from "vitest";
import { frameBeamMesh } from "../cad/src/frameBeamMesh";
import { planFrameMembers, STARTER_FRAME_PROFILES, type FrameEdgeInput } from "../cad/src/frameMembers";
import { parseMdpa } from "../mesh-host/src/parser/mdpaParser";
import { parseHandoff } from "../mesh-host/src/problemtype/handoff";
import { suggestHandoffAssignments, applyHandoffSuggestions } from "../mesh-host/src/problemtype/handoffSuggestions";
import { structural } from "../mesh-host/src/problemtype/builtins/structural";
import { defaultCaseState } from "../mesh-host/src/problemtype/api";
import { TOOL_ACCESS } from "../app/main/services/chat/toolPolicy";
import { SCOPED_TOOL_PATH_ARGS } from "../app/main/services/chat/toolPaths";

it("maps CAD member sections into the matching structural materials by SubModelPart", () => {
  const records = ["IPE100", "CHS48.3x3.2", "UPN100", "HEA100"].map((name, i) => {
    const profile = STARTER_FRAME_PROFILES.find(p => p.name === name)!;
    const skeleton: FrameEdgeInput[] = [{ id: "edge-0", start: [0, 0, 1000 * i], end: [0, 0, 1000 * (i + 1)] }];
    return { opIndex: i, skeleton, profile, angleDeg: 0, edgeIds: ["edge-0"], corner: "butt" as const,
      plan: planFrameMembers(skeleton, profile, { corner: "butt" }) };
  });
  const { mdpa, parts, mesh } = frameBeamMesh(records, 2);
  const manifest = parseHandoff(JSON.stringify({
    version: 1, kind: "cad-preview-handoff", source: { sha256: "abc" }, outputs: [], parts, mesh,
  }))!;
  const model = parseMdpa(mdpa);
  const state = defaultCaseState(structural.decl);
  const report = suggestHandoffAssignments(manifest, structural.decl, model, state);
  const materials = applyHandoffSuggestions(state, structural.decl, report).state.materials;
  expect(materials).toHaveLength(4);
  const values = (i: number) => materials.find(m => m.smpPath === parts[i].name)!.values;
  expect(values(0).CROSS_AREA).toBeCloseTo(0.00099026, 12);
  expect(values(0).I33).toBeCloseTo(1.633226782e-6, 14);
  expect(values(1)).toMatchObject({ sectionShape: "pipe", sectionDiameter: expect.closeTo(0.0483, 14), sectionWall: 0.0032 });
  expect(values(2).CROSS_AREA).toBeCloseTo(0.001348, 12);
  expect(values(3).CROSS_AREA).toBeCloseTo(0.002, 12);
});

it("requires write approval and scopes both frame paths", () => {
  expect(TOOL_ACCESS.cad__export_frame_mesh).toBe("write");
  expect(SCOPED_TOOL_PATH_ARGS.cad__export_frame_mesh).toEqual(["path", "outputPath"]);
});
