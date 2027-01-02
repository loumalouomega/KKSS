import { expect, it } from "vitest";
import { frameBeamMesh } from "../cad/src/frameBeamMesh";
import { planFrameMembers, STARTER_FRAME_PROFILES, type FrameEdgeInput } from "../cad/src/frameMembers";
import { beamLocalAxes, buildBeamDrawing } from "../mesh-host/src/parser/render/sections";
import { caseBeamProfiles, matchBeamProfiles, sweepBeamProfiles } from "../mesh-host/src/parser/caseBeamProfiles";
import { parseMdpa } from "../mesh-host/src/parser/mdpaParser";
import { parseHandoff } from "../mesh-host/src/problemtype/handoff";
import { suggestHandoffAssignments, applyHandoffSuggestions } from "../mesh-host/src/problemtype/handoffSuggestions";
import { sectionProperties } from "../mesh-host/src/problemtype/beamSection";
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
  // Rolled sections bring their dimensions, and the case writes constants with the root fillets.
  expect(values(0)).toMatchObject({ sectionShape: "i", sectionWidth: expect.closeTo(0.055, 12), sectionHeight: expect.closeTo(0.1, 12), sectionWall: expect.closeTo(0.0041, 12), sectionFlange: expect.closeTo(0.0057, 12), sectionRadius: expect.closeTo(0.007, 12) });
  const ipe100 = sectionProperties(values(0))!;
  // EN 10365: A 10.3 cm², I_y 171 cm⁴, I_z 15.9 cm⁴.
  expect(ipe100.CROSS_AREA).toBeCloseTo(0.00103232, 8);
  expect(ipe100.I33 / 1.71e-6).toBeCloseTo(1, 2);
  expect(ipe100.I22 / 1.592e-7).toBeCloseTo(1, 2);
  expect(values(1)).toMatchObject({ sectionShape: "pipe", sectionDiameter: expect.closeTo(0.0483, 14), sectionWall: 0.0032 });
  // No radius is known for this channel, so its corners stay sharp.
  expect(values(2)).toMatchObject({ sectionShape: "u" });
  expect(sectionProperties(values(2))!.CROSS_AREA).toBeCloseTo(0.001348, 12);
  // HEA100: 21.2 cm².
  expect(sectionProperties(values(3))!.CROSS_AREA).toBeCloseTo(0.00212361, 7);
});

it("requires write approval and scopes both frame paths", () => {
  expect(TOOL_ACCESS.cad__export_frame_mesh).toBe("write");
  expect(SCOPED_TOOL_PATH_ARGS.cad__export_frame_mesh).toEqual(["path", "outputPath"]);
});

it("previews a planar CAD frame as rolled 3D tubes at the exported dimensions", () => {
  const profile = STARTER_FRAME_PROFILES.find(p => p.name === "tube-30x20x2")!;
  const skeleton: FrameEdgeInput[] = [{ id: "edge-0", start: [0, 0, 0], end: [1000, 0, 0] }];
  const { mdpa, parts, mesh } = frameBeamMesh([{
    opIndex: 2, skeleton, profile, angleDeg: 90, edgeIds: ["edge-0"], corner: "butt",
    plan: planFrameMembers(skeleton, profile, { corner: "butt", angleDeg: 90 }),
  }], 2);
  const manifest = parseHandoff(JSON.stringify({
    version: 1, kind: "cad-preview-handoff", source: { sha256: "abc" }, outputs: [], parts, mesh,
  }))!;
  const model = parseMdpa(mdpa);
  const state = defaultCaseState(structural.decl);
  const report = suggestHandoffAssignments(manifest, structural.decl, model, state);
  const { materials } = applyHandoffSuggestions(state, structural.decl, report).state;
  expect(materials[0]).toMatchObject({ lawId: "beam_3d", values: { sectionShape: "box", sectionWall: 0.002 } });
  const frames = beamLocalAxes(model);
  const drawing = buildBeamDrawing(model);
  const matched = matchBeamProfiles(caseBeamProfiles(model, materials, 16), frames, drawing.profiles.length);
  expect(matched.size).toBe(2);
  const { points } = sweepBeamProfiles(drawing, frames, matched, 1);
  const extent = (axis: number) => {
    const coords = points.filter((_, i) => i % 3 === axis);
    return Math.max(...coords) - Math.min(...coords);
  };
  expect(extent(0)).toBeCloseTo(1);
  expect(extent(1)).toBeCloseTo(0.02, 6);
  expect(extent(2)).toBeCloseTo(0.03, 6);
});
