import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { applyInterfaceDrop, baseStemOf, blankModelDefaultPath, BLANK_MODEL_CREATED_MESSAGE, blankModelExistsMessage, blankModelRouteRefusal, comparableMeshRefusal, deviationMaxOf, drawingPaperChoices, drawingSectionAxisChoices, drawingSectionChoices, drawingSectionParentChoices, drawingSheetFormatChoices, drawingSheetOptionsOf, drawingSheetRefusal, drawingSheetStatusText, drawingSheetViews, exportDefaultPathOf, EXPORT_OVER_SOURCE_MESSAGE, exportTargetChoices, exportUnitChoices, fitLevelByLabel, fitLevelChoices, fitOutcomeMessage, fixupGeoUnrolledXao, geometryMessage, h5CompanionName, holeCalloutChoices, INTERFACE_DROP_DECLINED_NOTE, LAYER_FILTER_BREP_ONLY_MESSAGE, LAYER_FILTER_EMPTY_MESSAGE, layerFilterChoices, layerFilterNames, layerFilterOmitted, loadMeshBytesMessage, meshioOpsExtension, meshioPartsOutcome, meshOpStepText, meshSweepResultMessage, meshingResultMessage, overwriteExistingMessage, partitionOutputsOf, partitionStatusText, partitionStemOf, preprocessRouteRefusal, primitiveExportRefusal, primitiveMacroNamePrompt, primitiveMacroProbeRefusal, primitiveMacroScriptDoc, prismLayerOverwriteRefusal, prismLayerRows, projectToCadRows, promoteFormatChoices, promoteRefusal, parseSectionOffset, rebaseSketchEntities, remeshAlreadyExistsMessage, remeshCancelledMessage, remeshDefaultPath, remeshResultMessage, remeshTargetRefusal, remeshTargets, rewriteCompanionReference, BOM_NO_PARTS_WARNING, BOM_ROUTE_MESSAGE, bomEmptyMessage, BREP_HEALTH_ROUTE_MESSAGE, brepHealthOptionsOf, COLOR_FIELD_ROUTE_MESSAGE, colorFieldMessage, colorFieldMissingMessage, CURVATURE_ROUTE_MESSAGE, curvatureMessage, draftMessage, printabilityMessage, SHEET_ROUTE_MESSAGE, sheetMessage, sketchConflictText, sketchSolveClean, sketchSolvedText, SYMMETRY_ROUTE_MESSAGE, symmetryMessage, TURNTABLE_DISCARDED_MESSAGE, TURNTABLE_SAME_PATH_MESSAGE, turntableDefaultPath, turntableExtensionOf, turntableFailedText, turntableSavedText, MASS_PROPERTIES_ROUTE_MESSAGE, meshHealDecimatedReport, macroNoOpsMessage, macroNotFoundMessage, macroRecordedEntry, macroRunStatusText, macroSaveCurrentRefusal, meshPresetEntryOf, meshPresetSaveStatusText, namedLibraryDeleteRefusal, MESHIO_OPS_OPENFOAM_MESSAGE, MESHIO_OPS_ROUTE_MESSAGE, MESHIO_OPS_UNKNOWN_MESSAGE, meshioOpsRouteRefusal, meshioOpsSpecsOf, meshPresetApplyStatusText, meshPresetNotFoundMessage, OP_PREVIEW_INVALID_MESSAGE, opPreviewMessage, rebaseBucketQueryOf, selectEntitiesOptionsOf, selectorSynthesizeCountRefusal, STANDARD_PARTS_THUMB_LIMIT, standardPartsInsertDefaultPath, standardPartsPngById, standardPartsSearchMessage, synthesizeEntryOf, synthesizeReplayOpOf, thumbIdsOf, CLASH_CLEARANCE_MESSAGE, CLASH_ROUTE_MESSAGE, clashAllNamedPairs, clashAllOptionsOf, clashAllUsableRefusal, clashClearanceRefusal, clashOperandVolumes, clashPairCountRefusal, clashRouteRefusal, HOLE_TABLE_ROUTE_MESSAGE, holeTableMessage, MEASURE_EXACT_ROUTE_MESSAGE, occtRouteRefusal, PASSAGES_ROUTE_MESSAGE, passagesSizeMaxOf, PRIMITIVE_ROUTE_MESSAGE, QUALITY_GATE_NO_MESH_MESSAGE, FLOW_VOLUME_ROUTE_MESSAGE, FLOW_VOLUME_SAME_PATH_MESSAGE, flowVolumeDefaultPath, flowVolumeRouteRefusal, flowVolumeSamePathRefusal, flowVolumeStatusText, MESH_DEVIATION_NO_CORNERS_MESSAGE, MESH_DEVIATION_NO_INPUT_MESSAGE, MESH_DEVIATION_NO_REFERENCE_MESSAGE, MESH_DEVIATION_UNSUPPORTED_MESSAGE, meshDeviationMessage, REMESH_ADAPT_GENERATED_MESSAGE, REMESH_FILE_MODE_MESSAGE, REMESH_UNBAKED_WARNING, remeshFileModeRefusal, blankModelFailedText, compareSourceOf, DECOMPOSE_NO_PRIMITIVES_EXPORT_MESSAGE, DECOMPOSE_NO_PRIMITIVES_SAVE_MESSAGE, loadPreprocessFailedText, partsEqualByJson, preprocessSavedText, runExportModel, runExportSheet, runExportSilhouette, rebindStatsChanged, runAutoCreateCsgColorParts, runAutoCreateStepLayerParts, runAutoCreateMidSurfaceParts, runHandleBRep, runHandleMeshio, runHealPartSelectors, runLoadModel, runLoadPreprocess, runMeshioOpsSaveFlow, runNewBlankModel, runRebindPartsOnChange, runSavePreprocess, savePreprocessDefaultPath, SHEET_SECTION_LAYER_NOTE, silhouetteTitleOf, runBom, runBrepHealth, runClashCheck, runClashCheckAll, runColorField, runCurvature, runDecomposeExport, runDecomposeSaveMacro, runDraft, runEntityFacts, runFitMeshToCad, runFitRegion, runFlowVolumeExtract, runHoleTable, runImportText, runMacroDelete, runMacroRun, runMacroSaveCurrent, runMassProperties, runMeasureExact, runMeshHeal, runMeshPresetApply, runMeshPresetDelete, runMeshPresetSaveCurrent, runPrintability, runPromoteToBrep, runRecordTurntable, runRepairMesh, runSheet, runSketchSolve, runSurfaceTool, runSymmetry, SURFACE_TOOL_CANCELLED_MESSAGE, SURFACE_TOOL_NOT_MESH_MESSAGE, runMeshDeviation, runMeshioOps, runMeshingExport, runOpPreview, runPassages, runPrimitiveRecognize, runQualityGate, runResolveSelector, runSelectEntities, runSelectorSynthesize, runStandardPartsInsert, runStandardPartsSearch, runStandardPartsThumbs, runMeshingGenerate, runMeshingSweepBody, runRemeshJobBody, savedMacroMessage, sectionLabelOf, sectionOffsetRefusal, sheetSectionOf, shouldConsiderCsgColorParts, shouldConsiderStepLayerParts, sigNumber, stepFaceColoursAction, silhouetteContentOf, silhouetteRefusal, silhouetteViewChoices, stepPmiMessage, surfaceToolDefaultPath, surfaceToolOverwriteRefusal, surfaceToolRefusal, sweepRunStartText, writeCompanionFixup, xaoCompanionName, type MeshingExportDeps, type MeshDeviationDeps, type FlowVolumeExtractDeps, type ClashCheckDeps, type ClashCheckAllDeps, type RemeshJobBodyDeps } from "../app/main/services/cadExportText";
import { SVG_VIEWS } from "../cad/src/svgSilhouette";
import { routeFile, type FileRoute } from "../cad/src/fileRouter";
import type { MeshSweepOutcome } from "../cad/src/meshSweep";
import { FIT_TO_CAD_LEVELS } from "../cad/src/fitToCadLevels";
import type { Layer, Part } from "../cad/src/protocol";
import type { FitMeshToCadReport } from "../cad/src/meshFitCad";
import { EXPORT_EXTENSION, EXPORT_LABEL } from "../cad/src/exportTargets";
import { formatPmiDimension, type XcafPmiReport } from "../cad/src/xcafPmi";
import { mdpaConstraintSummary, type MdpaConstraintLinks } from "../cad/src/mdpaConstraints";
import type { MeshioMetadataSummary } from "../cad/src/meshioService";
import type { BRepResult } from "../cad/src/occtService";
import { DISPLAY_UNITS, UNIT_LABELS } from "../cad/src/lengthUnits";
import { SWEEP_NOTE, type MeshSweepRun } from "../cad/src/meshSweep";
import type { PartitionReport } from "../cad/src/mdpaPartition";
import type { MeshResult } from "../cad/src/gmshService";
import { SIZE_MAX_SENTINEL, type MeshOptions } from "../cad/src/meshOptions";

const join = (...parts: string[]) => path.join(...parts);

describe("export dialog defaults", () => {
  it("defaults the save path to <stem>.<ext> beside the model", () => {
    expect(exportDefaultPathOf(join("models", "case.post.msh"), "stl")).toBe(join("models", "case.post.stl"));
    expect(exportDefaultPathOf(join("models", "block.stp"), "step")).toBe(join("models", "block.step"));
    expect(exportDefaultPathOf(join("models", "block.xao"), "xao")).toBe(join("models", "block-export.xao"));
  });

  it("lists every display unit with mm labelled native", () => {
    const choices = exportUnitChoices();
    expect(choices.map((c) => c.unit)).toEqual([...DISPLAY_UNITS]);
    expect(choices[0]).toEqual({ unit: "mm", label: "Native (mm) — no conversion" });
    for (const c of choices.slice(1)) expect(c.label).toBe(UNIT_LABELS[c.unit]);
  });
});

describe("blank model decisions", () => {
  it("defaults beside the document, else the effective root, else a bare name", () => {
    expect(blankModelDefaultPath(join("models"), join("root"))).toBe(join("models", "untitled.brep"));
    expect(blankModelDefaultPath(undefined, join("root"))).toBe(join("root", "untitled.brep"));
    expect(blankModelDefaultPath(undefined, undefined)).toBe("untitled.brep");
  });

  it("routes only occt/brep destinations, naming the offender otherwise", () => {
    expect(blankModelRouteRefusal({ strategy: "occt", format: "brep" }, join("x", "untitled.brep"))).toBeNull();
    expect(blankModelRouteRefusal({ strategy: "occt", format: "step" }, join("x", "a.step"))).toContain('"a.step"');
    expect(blankModelRouteRefusal({ strategy: "three", format: "stl" }, join("x", "a.stl"))).toContain('"a.stl"');
    expect(blankModelRouteRefusal(undefined, join("x", "a.txt"))).toContain('"a.txt"');
  });

  it("refuses an existing destination by name and keeps the created wording stable", () => {
    expect(blankModelExistsMessage(join("x", "untitled.brep"))).toContain('"untitled.brep" already exists');
    expect(BLANK_MODEL_CREATED_MESSAGE).toContain(".edits.json sidecar beside it");
  });
});

describe("companion fix-ups", () => {
  it("names the .xao beside the chosen geo path and repoints the Merge stub", () => {
    expect(xaoCompanionName(join("out", "case.geo_unrolled"))).toBe("case.geo_unrolled.xao");
    const text = 'Merge "case.xao";\nCall "case.geo_unrolled";';
    expect(fixupGeoUnrolledXao(text, "case.geo_unrolled.xao")).toBe('Merge "case.geo_unrolled.xao";\nCall "case.geo_unrolled";');
    expect(fixupGeoUnrolledXao("no merge here", "x.xao")).toBe("no merge here");
  });

  it("names the .h5 beside the chosen xdmf path (same stem) and rewrites every reference", () => {
    expect(h5CompanionName(join("out", "case.xdmf"))).toBe("case.h5");
    expect(h5CompanionName(join("out", "case.post.xdmf"))).toBe("case.post.h5");
    const text = '<DataItem Name="mesh" File="mesh_h5.h5"/><DataItem File="mesh_h5.h5"/>';
    expect(rewriteCompanionReference(text, "mesh_h5.h5", "case.h5")).toBe('<DataItem Name="mesh" File="case.h5"/><DataItem File="case.h5"/>');
    expect(rewriteCompanionReference(text, "absent.h5", "case.h5")).toBe(text);
  });
});

describe("meshingResultMessage / deviationMaxOf", () => {
  const base = (): MeshResult => ({
    positions: new Float32Array([1, 2, 3]),
    indices: new Uint32Array([0, 1, 2]),
    edges: new Uint32Array([0, 1]),
    elementGroups: [],
    nodeCount: 1,
    elementCount: 1,
    mshText: "",
    engineUsed: "gmsh",
    warnings: [],
    conformalApplied: false,
  }) as MeshResult;

  const decode = (b64: string): number[] => [...Buffer.from(b64, "base64")];

  it("encodes buffers and omits absent optional blocks", () => {
    const msg = meshingResultMessage(base(), "req-1", 42);
    expect(msg.type).toBe("meshingResult");
    expect(msg.requestId).toBe("req-1");
    expect(msg.elapsedMs).toBe(42);
    expect(decode(msg.positions)).toEqual([...Buffer.from(new Float32Array([1, 2, 3]).buffer)]);
    expect(msg).not.toHaveProperty("boundaryLayers");
    expect(msg).not.toHaveProperty("tetIndices");
    expect(msg).not.toHaveProperty("octree");
    expect(msg.constraintLinks).toBeUndefined();
    expect(msg.worstElements).toBeUndefined();
  });

  it("forwards present engine blocks and re-encodes worst elements", () => {
    const result = base();
    result.tetIndices = new Uint32Array([1, 2, 3, 4]);
    result.octree = { level: 3 } as unknown as MeshResult["octree"];
    result.worstElements = { indices: new Uint32Array([9]), threshold: 0.2, shownCount: 1, belowThresholdCount: 5 };
    const msg = meshingResultMessage(result, "req-2", 7);
    expect(decode(msg.tetIndices!)).toEqual([...Buffer.from(new Uint32Array([1, 2, 3, 4]).buffer)]);
    expect(msg.octree).toEqual({ level: 3 });
    expect(msg.worstElements?.threshold).toBe(0.2);
    expect(msg.worstElements?.belowThresholdCount).toBe(5);
    expect(decode(msg.worstElements!.indices)).toEqual([...Buffer.from(new Uint32Array([9]).buffer)]);
  });

  it("deviationMaxOf floors at the tolerance and ignores non-finite distances", () => {
    expect(deviationMaxOf([0.1, 0.3, 0.2], 0.25)).toBe(0.3);
    expect(deviationMaxOf([0.1], 0.25)).toBe(0.25);
    expect(deviationMaxOf([Number.NaN, Number.POSITIVE_INFINITY, 0.4], 0)).toBe(0.4);
    expect(deviationMaxOf([], 0.5)).toBe(0.5);
  });
});

describe("meshSweepResultMessage", () => {
  const run = { size: 2, status: "ok", nodeCount: 10, elementCount: 5, elapsedMs: 3 } as MeshSweepRun;

  it("forwards a completed sweep with the shared note", () => {
    const msg = meshSweepResultMessage("req-1", { runs: [run], cancelled: false }, false, ["w1"], "/out");
    expect(msg).toEqual({ type: "meshSweepResult", requestId: "req-1", runs: [run], cancelled: false, warnings: ["w1"], note: SWEEP_NOTE, outputDir: "/out" });
  });

  it("forces cancelled on the partial path and defaults missing outcome parts", () => {
    expect(meshSweepResultMessage("req-2", { runs: [run], cancelled: false }, true, [], null)).toMatchObject({ runs: [run], cancelled: true, outputDir: null });
    expect(meshSweepResultMessage("req-3", undefined, true, ["x"], "/dir")).toEqual({
      type: "meshSweepResult", requestId: "req-3", runs: [], cancelled: true, warnings: ["x"], note: SWEEP_NOTE, outputDir: "/dir",
    });
  });
});

describe("remesh targets and messages", () => {
  it("defaults the save path beside the source with the remeshed suffix", () => {
    expect(remeshDefaultPath(join("models", "case.post.msh"))).toBe(join("models", "case.post-remeshed.med"));
  });

  it("refuses the source path itself and non-.med targets, accepts new .med paths", () => {
    const src = join("models", "case.med");
    expect(remeshTargetRefusal(src, src)).toContain("different from the source");
    expect(remeshTargetRefusal(src, join("models", ".", "case.med"))).toContain("different from the source");
    expect(remeshTargetRefusal(src, join("models", "out.vtk"))).toContain(".med");
    expect(remeshTargetRefusal(src, join("models", "out.MED"))).toBeNull();
    expect(remeshTargetRefusal(src, join("models", "out.med"))).toBeNull();
  });

  it("lists both files a remesh creates", () => {
    expect(remeshTargets(join("o", "x.med"))).toEqual([join("o", "x.med"), join("o", "x.med.parts.json")]);
  });

  it("assembles result and cancelled messages", () => {
    const result = { report: { cells: 3 }, warnings: ["w"] } as unknown as Parameters<typeof remeshResultMessage>[1];
    const msg = remeshResultMessage("req-9", result, "/out/x.med", ["a", "w", "b"]);
    expect(msg).toMatchObject({ type: "remeshResult", requestId: "req-9", written: "/out/x.med", warnings: ["a", "w", "b"] });
    expect(msg.report).toEqual({ cells: 3 });
    expect(msg.adapt).toBeUndefined();
    expect(remeshCancelledMessage("req-10")).toEqual({ type: "remeshResult", requestId: "req-10", cancelled: true, warnings: [] });
  });
});

describe("geometryMessage / rebaseSketchEntities", () => {
  const decode = (b64: string): number[] => [...Buffer.from(b64, "base64")];
  const floatBytes = (vals: number[]) => [...Buffer.from(new Float32Array(vals).buffer)];
  const uintBytes = (vals: number[]) => [...Buffer.from(new Uint32Array(vals).buffer)];

  it("rebases sketch rows by the watermark only when one is set", () => {
    const rows = [{ op: 0, faceIds: ["face-1"], edgeIds: [] }, { op: 2, faceIds: [], edgeIds: ["edge-3"] }];
    expect(rebaseSketchEntities(rows, 0)).toBe(rows);
    expect(rebaseSketchEntities(rows, 5)?.map((r) => r.op)).toEqual([5, 7]);
    expect(rows[0].op).toBe(0);
    expect(rebaseSketchEntities(undefined, 5)).toBeUndefined();
  });

  it("encodes groups/edges/points and omits an empty sketch list", () => {
    const groups = [{
      id: "solid-0", label: "S", faceCount: 1,
      faces: [{ faceId: "face-1", buffers: { positions: new Float32Array([1, 2, 3]), indices: new Uint32Array([0, 1, 2]) } }],
    }] as unknown as BRepResult["groups"];
    const msg = geometryMessage({
      autoFit: false,
      opOutcomes: [{ index: 0, kind: "extrude", applied: true }] as never,
      opBuckets: [],
      guideIds: ["face-9"],
      groups,
      edges: [{ edgeId: "edge-1", positions: new Float32Array([4, 5, 6]), smooth: true, detail: false }],
      points: [{ pointId: "point-1", position: [7, 8, 9] }],
      sketchEntities: [],
    });
    expect(msg.type).toBe("geometry");
    expect(msg.autoFit).toBe(false);
    expect(msg.guideIds).toEqual(["face-9"]);
    expect(msg).not.toHaveProperty("sketchEntities");
    expect(msg.meshes).toHaveLength(1);
    expect(msg.meshes[0]).toMatchObject({ groupId: "solid-0", faceId: "face-1" });
    expect(decode(msg.meshes[0]!.positions)).toEqual(floatBytes([1, 2, 3]));
    expect(decode(msg.meshes[0]!.indices)).toEqual(uintBytes([0, 1, 2]));
    expect(msg.edges).toEqual([{ positions: expect.any(String), edgeId: "edge-1", smooth: true, detail: false }]);
    expect(decode(msg.points[0].position)).toEqual(floatBytes([7, 8, 9]));
    expect(msg.points[0].pointId).toBe("point-1");
  });

  it("includes sketch entities when the kernel reported any", () => {
    const msg = geometryMessage({
      autoFit: true, opOutcomes: [], opBuckets: [], guideIds: [],
      groups: [], edges: [], points: [],
      sketchEntities: [{ op: 4, faceIds: ["face-2"], edgeIds: [] }],
    });
    expect(msg.sketchEntities).toEqual([{ op: 4, faceIds: ["face-2"], edgeIds: [] }]);
  });
});

describe("stepPmiMessage", () => {
  it("clears the list for a missing report", () => {
    expect(stepPmiMessage(null)).toEqual({ type: "stepPmi", dimensions: [], datums: [], datumCount: 0, geometricToleranceCount: 0 });
    expect(stepPmiMessage(undefined)).toEqual(stepPmiMessage(null));
  });

  it("renders dimensions through cad's formatter and passes datums/counts through", () => {
    const dim = { typeName: "LinearDimension", value: 12.5 } as unknown as XcafPmiReport["dimensions"][number];
    const report = { dimensions: [dim], datums: ["A"], datumCount: 3, geometricToleranceCount: 2, labelsWalked: 9 } as XcafPmiReport;
    const msg = stepPmiMessage(report);
    expect(msg.dimensions).toEqual([{ text: formatPmiDimension(dim) }]);
    expect(msg.datums).toEqual(["A"]);
    expect(msg.datumCount).toBe(3);
    expect(msg.geometricToleranceCount).toBe(2);
  });
});

describe("loadMeshBytesMessage", () => {
  const emptyMeta = { regions: [], pointDataNames: [], cellDataNames: [], fieldDataNames: [] } as unknown as MeshioMetadataSummary;
  const stl = Buffer.from("solid x\nendsolid x\n");

  it("omits empty metadata and absent regions/constraints", () => {
    const msg = loadMeshBytesMessage({ sourceFormat: "vtk", stlBytes: stl, metadata: emptyMeta });
    expect(msg).toMatchObject({ type: "loadMeshBytes", sourceFormat: "vtk", dataBase64: stl.toString("base64") });
    expect(msg.meshioMetadata).toBeUndefined();
    expect(msg.regionAssignment).toBeUndefined();
    expect(msg.meshConstraints).toBeUndefined();
  });

  it("includes metadata when anything is declared and encodes regions", () => {
    const metadata = { ...emptyMeta, regions: [{ name: "r", kind: "cell", numEntries: 2 }] } as unknown as MeshioMetadataSummary;
    const msg = loadMeshBytesMessage({
      sourceFormat: "med", stlBytes: stl, metadata,
      regions: { regionNames: ["r"], triangleRegion: Int32Array.from([0, -1]) },
    });
    expect(msg.meshioMetadata).toEqual(metadata);
    expect(msg.regionAssignment?.regionNames).toEqual(["r"]);
    expect([...Buffer.from(msg.regionAssignment!.triangleRegionIndex, "base64")]).toEqual([...Buffer.from(Int32Array.from([0, -1]).buffer)]);
  });

  it("joins the constraint summary with notes and the interface note", () => {
    const links = {
      points: new Float32Array([0, 0, 0, 1, 0, 0]), indices: new Uint32Array([0, 1]),
      constraintCount: 3, slaveCount: 1, variables: ["DISPLACEMENT"], truncated: 0, notes: ["n1"],
      interfaceQuads: [],
    } as unknown as MdpaConstraintLinks;
    const msg = loadMeshBytesMessage({ sourceFormat: "mdpa", stlBytes: stl, metadata: emptyMeta, constraintLinks: links, interfaceNote: "note-x" });
    expect(msg.meshConstraints?.summary).toBe([mdpaConstraintSummary(links), "n1", "note-x"].join(" · "));
    expect(msg.meshConstraints?.constraintCount).toBe(3);
    expect(msg.meshConstraints?.variables).toEqual(["DISPLACEMENT"]);
  });
});

describe("auto-create Parts gates", () => {
  it("colour groups: needs a non-empty group list, an edit-free tail, and no session Parts", () => {
    const groups = [{ color: [1, 0, 0] }];
    expect(shouldConsiderCsgColorParts(groups, 0, 0)).toBe(true);
    expect(shouldConsiderCsgColorParts(undefined, 0, 0)).toBe(false);
    expect(shouldConsiderCsgColorParts([], 0, 0)).toBe(false);
    expect(shouldConsiderCsgColorParts(groups, 1, 0)).toBe(false);
    expect(shouldConsiderCsgColorParts(groups, 0, 2)).toBe(false);
  });

  it("STEP layer facts: needs solids or faces, an edit-free tail, and no session Parts", () => {
    expect(shouldConsiderStepLayerParts({ solids: [{}], faces: [] }, 0, 0)).toBe(true);
    expect(shouldConsiderStepLayerParts({ solids: [], faces: [{}] }, 0, 0)).toBe(true);
    expect(shouldConsiderStepLayerParts({ solids: [], faces: [] }, 0, 0)).toBe(false);
    expect(shouldConsiderStepLayerParts(null, 0, 0)).toBe(false);
    expect(shouldConsiderStepLayerParts({ solids: [{}], faces: [] }, 3, 0)).toBe(false);
    expect(shouldConsiderStepLayerParts({ solids: [{}], faces: [] }, 0, 1)).toBe(false);
  });
});

describe("applyInterfaceDrop", () => {
  const regions = { regionNames: ["wet"], triangleRegion: Int32Array.from([0, -1, 0, -1]) };

  it("declined keeps the surface and regions, with the explanatory note", () => {
    const out = applyInterfaceDrop(regions, { keep: [true, true, true, true], dropped: 0, declined: true });
    expect(out).toEqual({ applied: false, regions, note: INTERFACE_DROP_DECLINED_NOTE });
  });

  it("zero dropped changes nothing", () => {
    expect(applyInterfaceDrop(regions, { keep: [true, true, true, true], dropped: 0, declined: false }))
      .toEqual({ applied: false, regions, note: undefined });
  });

  it("applied drop filters the region assignment by the keep mask", () => {
    const out = applyInterfaceDrop(regions, { keep: [true, false, true, false], dropped: 2, declined: false });
    expect(out.applied).toBe(true);
    expect(out.note).toBeUndefined();
    expect(out.regions?.regionNames).toEqual(["wet"]);
    expect([...out.regions!.triangleRegion]).toEqual([0, 0]);
    expect(regions.triangleRegion).toHaveLength(4);
  });

  it("applied drop without regions stays undefined", () => {
    const out = applyInterfaceDrop(undefined, { keep: [false], dropped: 1, declined: false });
    expect(out).toEqual({ applied: true, regions: undefined, note: undefined });
  });
});

describe("stepFaceColoursAction", () => {
  const base = { readEnabled: true, wanted: true, opsLength: 0, bakedThisSession: false };

  it("reads only when every gate is open", () => {
    expect(stepFaceColoursAction(base)).toBe("read");
    // The SIGSEGV guard: never on the reload after a save bake.
    expect(stepFaceColoursAction({ ...base, bakedThisSession: true })).toBe("clear");
    // A replayed op renumbers face-N — colours would lie.
    expect(stepFaceColoursAction({ ...base, opsLength: 1 })).toBe("clear");
    expect(stepFaceColoursAction({ ...base, wanted: false })).toBe("clear");
    expect(stepFaceColoursAction({ ...base, readEnabled: false })).toBe("clear");
  });
});

describe("meshioPartsOutcome", () => {
  it("adopts and persists the built Parts only when the builder produced some", () => {
    const existing = [{ name: "mine" }];
    const built = [{ name: "region-1" }, { name: "region-2" }];
    expect(meshioPartsOutcome(existing, built)).toEqual({ parts: built, persist: true });
    expect(meshioPartsOutcome(existing, [])).toEqual({ parts: existing, persist: false });
    expect(meshioPartsOutcome([], [])).toEqual({ parts: [], persist: false });
  });
});

describe("runMeshingGenerate", () => {
  const result = {
    positions: new Float32Array([1]), indices: new Uint32Array([0]), edges: new Uint32Array([]),
    elementGroups: [], nodeCount: 12, elementCount: 34, mshText: "MSH-TEXT",
    engineUsed: "gmsh", warnings: [], conformalApplied: false,
  } as unknown as MeshResult;

  it("runs resolve → clear → generate → remember → log → post, in order", async () => {
    const events: string[] = [];
    const times = [1000, 2500, 2600];
    let tick = 0;
    await runMeshingGenerate({
      resolveInput: async () => { events.push("input"); return { kind: "brep" } as never; },
      resolvePartsAndOptions: async () => { events.push("parts"); return { parts: [], options: {} as never }; },
      generate: async () => { events.push("generate"); return result; },
      setLastMshText: (t) => events.push(`msh:${t === null ? "null" : "set"}`),
      log: (m) => events.push(`log:${m}`),
      postResult: (m) => events.push(`post:${m.type}:${m.elapsedMs}`),
      now: () => times[tick++]!,
    }, "req-7");
    expect(events).toEqual([
      "input",
      "parts",
      "msh:null",
      "generate",
      "msh:set",
      "log:Mesh generated: 12 nodes, 34 elements (1.5 s)",
      "post:meshingResult:1600",
    ]);
  });

  it("throws the caller's sentence when there is no geometry, without generating", async () => {
    let generated = false;
    await expect(runMeshingGenerate({
      resolveInput: async () => undefined,
      resolvePartsAndOptions: async () => { throw new Error("must not be called"); },
      generate: async () => { generated = true; return result; },
      setLastMshText: () => {},
      log: () => {},
      postResult: () => {},
    }, "req-8")).rejects.toThrow("No mesh geometry available: missing STL data.");
    expect(generated).toBe(false);
  });

  it("a failed generate leaves the last-mesh text cleared", async () => {
    const seen: (string | null)[] = [];
    await expect(runMeshingGenerate({
      resolveInput: async () => ({ kind: "brep" }) as never,
      resolvePartsAndOptions: async () => ({ parts: [], options: {} as never }),
      generate: async () => { throw new Error("gmsh died"); },
      setLastMshText: (t) => seen.push(t),
      log: () => {},
      postResult: () => {},
    }, "req-9")).rejects.toThrow("gmsh died");
    expect(seen).toEqual([null]);
  });
});

describe("writeCompanionFixup / partitionOutputsOf", () => {
  it("writes the companion beside the save path, then returns the fixed bytes", async () => {
    const writes: Array<[string, string]> = [];
    const bytes = await writeCompanionFixup({
      saveDir: join("out"),
      companionName: "case.h5",
      companionBytes: Buffer.from("H5BYTES"),
      text: 'File="mesh_h5.h5"',
      fixup: (text, name) => rewriteCompanionReference(text, "mesh_h5.h5", name),
      writeFile: async (p, b) => { writes.push([p, Buffer.from(b).toString("utf8")]); },
    });
    expect(writes).toEqual([[join("out", "case.h5"), "H5BYTES"]]);
    expect(bytes.toString("utf8")).toBe('File="case.h5"');
  });

  it("a failed companion write propagates and fixup never runs", async () => {
    let fixed = false;
    await expect(writeCompanionFixup({
      saveDir: join("out"), companionName: "c.xao", companionBytes: Buffer.from("x"), text: "t",
      fixup: (t) => { fixed = true; return t; },
      writeFile: async () => { throw new Error("disk full"); },
    })).rejects.toThrow("disk full");
    expect(fixed).toBe(false);
  });

  it("assembles one file per rank plus the manifest, utf8-encoded", () => {
    const out = partitionOutputsOf(join("d"), "case", [{ rank: 0, text: "A" }, { rank: 1, text: "B" }], "{\"m\":1}");
    expect(out.map((o) => [path.basename(o.file), o.bytes.toString("utf8")])).toEqual([
      ["case_0.mdpa", "A"],
      ["case_1.mdpa", "B"],
      ["case.partition.json", "{\"m\":1}"],
    ]);
  });
});

describe("exportTargetChoices / preprocessRouteRefusal", () => {
  it("labels cad's targets for the route with their extensions", () => {
    const route = routeFile("case.step")!;
    const choices = exportTargetChoices(route);
    expect(choices.length).toBeGreaterThan(0);
    for (const c of choices) {
      expect(c.label).toBe(EXPORT_LABEL[c.format]);
      expect(c.description).toBe(`.${EXPORT_EXTENSION[c.format]}`);
    }
    expect(choices.some((c) => c.format === "iges")).toBe(true);
  });

  it("refuses a destination routing to a different format, naming both", () => {
    const src = routeFile("case.step");
    expect(preprocessRouteRefusal("case.step", src, join("out", "case.step"), routeFile("case.step"))).toBeNull();
    const refusal = preprocessRouteRefusal("case.step", src, join("out", "case.stl"), routeFile("case.stl"));
    expect(refusal).toContain('"case.step" (step)');
    expect(refusal).toContain('"case.stl" (stl)');
    expect(preprocessRouteRefusal("case.step", undefined, join("out", "case.step"), routeFile("case.step"))).toContain("(unrecognized)");
    expect(preprocessRouteRefusal("case.step", src, join("out", "case.step"), undefined)).toContain("(unrecognized)");
  });

  it("routeFile is the same authority the dialog cross-check uses", () => {
    expect((routeFile("a.step") as FileRoute).format).toBe("step");
  });
});

describe("drawing sheet gate and choices", () => {
  it("accepts OCCT and comparable-mesh sources, refuses others by name or generically", () => {
    expect(drawingSheetRefusal(routeFile("a.step")!)).toBeNull();
    expect(drawingSheetRefusal(routeFile("a.stl")!)).toBeNull();
    const displayOnly = drawingSheetRefusal(routeFile("a.3mf")!);
    expect(displayOnly).toMatch(/3MF|display/i);
    const generic = drawingSheetRefusal(routeFile("a.vtk")!);
    expect(generic).toContain("STEP/IGES/BREP/CSG/SCAD or STL/OBJ/PLY/glTF");
  });

  it("labels the format and paper picks", () => {
    expect(drawingSheetFormatChoices().map((c) => c.format)).toEqual(["svg", "dxf", "pdf"]);
    expect(drawingPaperChoices(["fit", "A3", "A4"])).toEqual([
      { label: "Fit (1:1)", description: "sheet sized to the views at full scale", paper: "fit" },
      { label: "A3", description: "landscape — largest standard scale that fits", paper: "A3" },
      { label: "A4", description: "landscape — largest standard scale that fits", paper: "A4" },
    ]);
  });
});

describe("drawing section picks and assembly", () => {
  it("offers no-section/section, the four parents and the three axis planes", () => {
    expect(drawingSectionChoices().map((c) => c.section)).toEqual([false, true]);
    expect(drawingSectionParentChoices().map((c) => c.view)).toEqual(["front", "top", "right", "iso-ftr"]);
    expect(drawingSectionAxisChoices().map((c) => c.normal)).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(holeCalloutChoices().map((c) => c.holeCallouts)).toEqual([false, true]);
  });

  it("parses offsets and labels with the refusal wording", () => {
    expect(parseSectionOffset("2.5")).toBe(2.5);
    expect(parseSectionOffset(" -3 ")).toBe(-3);
    expect(parseSectionOffset("abc")).toBeNull();
    expect(sectionOffsetRefusal("abc")).toContain('"abc"');
    expect(sectionLabelOf("  B-B ")).toBe("B-B");
    expect(sectionLabelOf("   ")).toBe("A");
    expect(sectionLabelOf("")).toBe("A");
  });

  it("assembles one section: slug id, origin on the plane", () => {
    expect(sheetSectionOf({ labelText: "Section A A", view: "front", normal: [0, 1, 0], offset: 2.5 })).toEqual([{
      id: "Section-A-A", label: "Section A A", view: "front", origin: [0, 2.5, 0], normal: [0, 1, 0],
    }]);
    expect(sheetSectionOf({ labelText: "", view: "iso-ftr", normal: [1, 0, 0], offset: -4 })[0]).toMatchObject({ id: "A", label: "A", origin: [-4, 0, 0] });
  });
});

describe("drawingSheetViews / promote gate", () => {
  it("assembles the four sheet views from cad's tables (iso-ftr reads ISO)", () => {
    const views = drawingSheetViews();
    expect(views.map((v) => v.name)).toEqual(["front", "top", "right", "iso-ftr"]);
    expect(views[0]).toEqual({ name: "front", ...SVG_VIEWS.FRONT });
    expect(views[3]).toEqual({ name: "iso-ftr", ...SVG_VIEWS.ISO });
  });

  it("promote refuses non-comparable sources by name or generically", () => {
    expect(promoteRefusal(routeFile("a.stl")!)).toBeNull();
    expect(promoteRefusal(routeFile("a.step")!)).toContain("STL/OBJ/PLY/glTF");
    expect(promoteRefusal(routeFile("a.3mf")!)).toMatch(/3MF|display/i);
    expect(promoteRefusal(routeFile("a.3mf")!)).not.toContain("STL/OBJ/PLY/glTF source");
  });

  it("promote choices are the B-rep targets with extensions", () => {
    const choices = promoteFormatChoices();
    expect(choices.map((c) => c.format).sort()).toEqual(["brep", "iges", "step"]);
    for (const c of choices) expect(c.description).toBe(`.${EXPORT_EXTENSION[c.format]}`);
  });
});

describe("comparableMeshRefusal", () => {
  it("passes comparable meshes and refuses others by name (three) or generically", () => {
    expect(comparableMeshRefusal(routeFile("a.stl")!, "Repair (robust)", "generic")).toBeNull();
    expect(comparableMeshRefusal(routeFile("a.gltf")!, "Repair (robust)", "generic")).toBeNull();
    expect(comparableMeshRefusal(routeFile("a.step")!, "Repair (robust)", "generic")).toBe("generic");
    const byName = comparableMeshRefusal(routeFile("a.3mf")!, "Repair (robust)", "generic");
    expect(byName).toMatch(/3MF|display/i);
    expect(byName).not.toBe("generic");
  });
});

describe("surface tool gate, rows and paths", () => {
  it("refuses non-STEP/IGES sources with the NURBS sentence", () => {
    expect(surfaceToolRefusal(routeFile("a.step")!)).toBeNull();
    expect(surfaceToolRefusal(routeFile("a.iges")!)).toBeNull();
    expect(surfaceToolRefusal(routeFile("a.stl")!)).toContain("STEP or IGES");
    expect(surfaceToolRefusal(routeFile("a.brep")!)).toContain("STEP or IGES");
  });

  it("refuses overwriting either input (project) or the source (prism)", () => {
    expect(surfaceToolOverwriteRefusal("/m.stp", ["/m.stp", "/mesh.vtu"])).toContain("neither input");
    expect(surfaceToolOverwriteRefusal("/mesh.vtu", ["/m.stp", "/mesh.vtu"])).toContain("neither input");
    expect(surfaceToolOverwriteRefusal("/out.vtu", ["/m.stp", "/mesh.vtu"])).toBeNull();
    expect(prismLayerOverwriteRefusal("/m.stp", "/m.stp")).toContain("never overwritten");
    expect(prismLayerOverwriteRefusal("/out.vtu", "/m.stp")).toBeNull();
  });

  it("derives default paths beside the model with the tool suffix", () => {
    expect(surfaceToolDefaultPath(join("d", "case.post.stp"), "projected.vtu")).toBe(join("d", "case.post-projected.vtu"));
    expect(surfaceToolDefaultPath(join("d", "case.stp"), "layers.vtu")).toBe(join("d", "case-layers.vtu"));
  });

  it("formats significant numbers and n/a", () => {
    expect(sigNumber(1.23456)).toBe("1.235");
    expect(sigNumber(0)).toBe("0");
    expect(sigNumber(Number.NaN)).toBe("n/a");
    expect(sigNumber(Number.POSITIVE_INFINITY)).toBe("n/a");
  });

  it("renders projectToCad rows", () => {
    expect(projectToCadRows({
      numProjected: 10, numOnEdges: 2, numOnCurves: 1, numCorners: 4,
      numTooFar: 3, numFailed: 1, numOutsideTrim: 5, maxMove: 0.123456, warnings: [],
    })).toEqual([
      ["Projected", "10"],
      ["On edges", "2 (1 on curves, 4 corners)"],
      ["Too far / failed", "3 / 1"],
      ["Outside trim", "5"],
      ["Max move", "0.1235 mm"],
    ]);
  });

  it("renders prism-layer rows", () => {
    expect(prismLayerRows({
      numWedges: 42, numShrunk: 1, numCollapsed: 2,
      minThickness: 0.1, maxThickness: 0.9, plannedThickness: 1,
      minScaledJacobian: 0.25, capClosed: true, warnings: [],
    }, 100)).toEqual([
      ["Wedges", "42 over 100 surface triangles"],
      ["Shrunk / collapsed", "1 / 2"],
      ["Thickness", "0.1–0.9 mm of 1 planned"],
      ["Min scaled Jacobian", "0.25"],
      ["Cap closed", "yes"],
    ]);
  });
});

describe("fit choices, summary and primitive-export gate", () => {
  it("lists cad's fit levels and resolves picks by label", () => {
    expect(fitLevelChoices()).toEqual(FIT_TO_CAD_LEVELS.map((l) => ({ label: l.label, detail: l.detail })));
    expect(fitLevelByLabel("Kernel defaults (CAD-made meshes)")?.id).toBe("default");
    expect(fitLevelByLabel(undefined)).toBeUndefined();
    expect(fitLevelByLabel("nope")).toBeUndefined();
  });

  const report = (over: Partial<FitMeshToCadReport>): FitMeshToCadReport => ({
    valid: true, tolerance: 0, volume: 1, skinVolume: 1, volumeRatio: 1.00004, maxDeviation: 0.012345,
    numFaces: 9, numPlane: 3, numSphere: 1, numCylinder: 2, numCone: 1, numTorus: 1,
    numFacetedFaces: 1, numPatches: 9, numDemoted: 0, numExactEdges: 0, numApproxEdges: 0,
    numSolids: 1, numBspline: 0, numSplitPatches: 0, numFillet: 0, ...over,
  }) as FitMeshToCadReport;

  it("summarizes face kinds, volume ratio (n/a when null) and deviation", () => {
    expect(fitOutcomeMessage(report({}), "/out/x.step")).toEqual({
      type: "status",
      text: "Fitted to CAD: 9 faces (3 plane, 2 cylinder, 1 sphere, 1 cone, 1 torus), volume ratio 1.0000, max deviation 1.23e-2 — saved to /out/x.step",
    });
    expect(fitOutcomeMessage(report({ volumeRatio: null }), "/out/x.step").type).toBe("status");
    const failed = fitOutcomeMessage(report({ valid: false, volumeRatio: null }), "/out/x.step");
    expect(failed.type).toBe("error");
    expect(failed).toMatchObject({ message: expect.stringContaining("volume ratio n/a") });
    expect(failed).toMatchObject({ message: expect.stringContaining("inspect it before relying on it") });
  });

  it("primitive export/macros need an OCCT route, with per-flow wording", () => {
    expect(primitiveExportRefusal(routeFile("a.step")!, "export")).toBeNull();
    expect(primitiveExportRefusal(routeFile("a.stl")!, "export")).toBe(
      "Primitive export needs a B-rep source; mesh sources have no analytic surfaces to classify.",
    );
    expect(primitiveExportRefusal(routeFile("a.stl")!, "macros")).toBe(
      "Primitive macros need a B-rep source; mesh sources have no analytic surfaces to classify.",
    );
  });

  it("macro prompt, script doc, probe refusal and saved message", () => {
    expect(primitiveMacroNamePrompt(3, 2)).toBe("Name for this macro (3 op(s), 2 variable(s))");
    expect(primitiveMacroScriptDoc(["v"], [{ op: "extrude" }])).toEqual({ variables: ["v"], steps: [{ op: { op: "extrude" } }] });
    expect(primitiveMacroProbeRefusal("bore")).toBe('Refusing to save "bore": the emitted script compiled to no ops.');
    expect(savedMacroMessage("bore", false)).toBe('Saved macro "bore".');
    expect(savedMacroMessage("bore", true)).toBe('Saved macro "bore" (replaced existing).');
  });

  it("meshio ops extension falls back to the route format for compound keys", () => {
    expect(meshioOpsExtension("post.msh", "postMesh")).toBe("postMesh");
    expect(meshioOpsExtension("vtk", "vtk")).toBe("vtk");
    expect(meshOpStepText({ op: "decimate", applied: true, detail: "ok" })).toBe("Mesh op decimate: ok");
    expect(meshOpStepText({ op: "decimate", applied: false, detail: "nope" })).toBe("Mesh op decimate: skipped — nope");
    expect(remeshAlreadyExistsMessage("/out/x.med")).toContain("Already exists: /out/x.med");
  });
});

describe("drawingSheetOptionsOf / status", () => {
  const base = {
    views: drawingSheetViews(), format: "svg" as const, paper: "A4" as const,
    annotations: [], title: "case.step", date: "2026-12-15",
  };

  it("assembles first-angle options, omitting absent optionals", () => {
    const opts = drawingSheetOptionsOf(base);
    expect(opts).toMatchObject({ format: "svg", paper: "A4", projection: "first", title: "case.step", date: "2026-12-15" });
    expect(opts).not.toHaveProperty("layerFilter");
    expect(opts).not.toHaveProperty("sections");
    expect(opts).not.toHaveProperty("holeCallouts");
    expect(opts.views).toHaveLength(4);
  });

  it("spreads layer filter, sections and hole callouts only when present", () => {
    const layerFilter = [{ layerId: "l1", entityIds: [] }] as never;
    const sections = sheetSectionOf({ labelText: "A", view: "front", normal: [1, 0, 0], offset: 0 });
    const opts = drawingSheetOptionsOf({ ...base, layerFilter, sections, holeCallouts: true });
    expect(opts.layerFilter).toBe(layerFilter);
    expect(opts.sections).toBe(sections);
    expect(opts.holeCallouts).toBe(true);
    expect(drawingSheetOptionsOf({ ...base, holeCallouts: false })).not.toHaveProperty("holeCallouts");
  });

  it("renders the completion status from the result", () => {
    expect(drawingSheetStatusText({ views: [{}, {}, {}, {}], scaleLabel: "1:2" })).toBe("Drawing sheet: 4 views at 1:2");
  });
});

describe("silhouette gate, choices and content", () => {
  it("refuses display-only by name and other non-OCCT/comparable generically, per format", () => {
    expect(silhouetteRefusal(routeFile("a.step")!, "svg")).toBeNull();
    expect(silhouetteRefusal(routeFile("a.stl")!, "dxf")).toBeNull();
    expect(silhouetteRefusal(routeFile("a.3mf")!, "svg")).toMatch(/SVG silhouette|3MF|display/i);
    expect(silhouetteRefusal(routeFile("a.vtk")!, "dxf")).toContain("Silhouette DXF export requires");
  });

  it("leads with the current view when view state exists, then cad's named views", () => {
    const withState = silhouetteViewChoices({ viewDirection: [0, 0, -1], cameraUp: [0, 1, 0] });
    expect(withState[0]).toEqual({ label: "Current view", description: "as shown in the 3D view", direction: [0, 0, -1], up: [0, 1, 0] });
    expect(withState.slice(1).map((c) => c.label)).toEqual(Object.keys(SVG_VIEWS).map((n) => n.charAt(0) + n.slice(1).toLowerCase()));
    for (const c of withState.slice(1)) expect(c.description).toMatch(/^\[.*\]$/);
    const without = silhouetteViewChoices(undefined);
    expect(without[0].label).toBe("Front");
    expect(without).toHaveLength(Object.keys(SVG_VIEWS).length);
  });

  it("picks dxf content with svg fallback, svg always for svg", () => {
    expect(silhouetteContentOf({ svg: "S", dxf: "D" }, "dxf")).toBe("D");
    expect(silhouetteContentOf({ svg: "S" }, "dxf")).toBe("S");
    expect(silhouetteContentOf({ svg: "S", dxf: "D" }, "svg")).toBe("S");
  });
});

describe("layer filter pick pieces", () => {
  const layer = (id: string, over: Partial<Layer> = {}): Layer => ({
    id, name: id.toUpperCase(), visible: true, volumes: [], surfaces: [], lines: [], points: [], ...over,
  }) as Layer;

  it("omits the pick only for a single memberless layer", () => {
    expect(layerFilterOmitted([layer("layer-0")])).toBe(true);
    expect(layerFilterOmitted([layer("layer-0", { volumes: ["solid-0"] })])).toBe(false);
    expect(layerFilterOmitted([layer("layer-0"), layer("layer-1")])).toBe(false);
    expect(layerFilterOmitted([])).toBe(true);
  });

  it("choices lead with All/Visible then one row per layer", () => {
    const choices = layerFilterChoices([layer("layer-0"), layer("layer-1")]);
    expect(choices.map((c) => c.pick)).toEqual(["all", "visible", "layer-0", "layer-1"]);
    expect(choices[2]).toMatchObject({ label: "LAYER-0", description: "layer-0" });
  });

  it("visible resolves to visible ids; a named pick passes through", () => {
    const full = [layer("layer-0"), layer("layer-1", { visible: false }), layer("layer-2")];
    expect(layerFilterNames("visible", full)).toEqual(["layer-0", "layer-2"]);
    expect(layerFilterNames("layer-1", full)).toEqual(["layer-1"]);
  });

  it("keeps the refusal sentences stable", () => {
    expect(LAYER_FILTER_BREP_ONLY_MESSAGE).toContain("B-rep only");
    expect(LAYER_FILTER_EMPTY_MESSAGE).toContain("None of the picked layers matched");
  });
});

describe("runMeshingExport", () => {
  const meshResult = {
    positions: new Float32Array(), indices: new Uint32Array(), edges: new Uint32Array(),
    elementGroups: [], nodeCount: 1, elementCount: 1, mshText: "MSH", engineUsed: "gmsh", warnings: [], conformalApplied: false,
  } as unknown as MeshResult;

  function fakeDeps(over: Partial<MeshingExportDeps> = {}) {
    const events: string[] = [];
    const deps: MeshingExportDeps = {
      resolveInput: async () => { events.push("input"); return { kind: "brep" } as never; },
      resolvePartsAndOptions: async () => { events.push("parts"); return { parts: [], options: {} as never }; },
      generateMesh: async () => { events.push("generate"); return meshResult; },
      exportGeoUnrolled: async () => { events.push("geo"); return { text: "GEO", xao: null }; },
      exportMdpaPartitioned: async (_i, _o, _p, kind, stem) => {
        events.push(`partitioned:${kind}:${stem}`);
        return {
          files: [{ rank: 0, text: "MDPA0" }],
          report: { ranks: 1, methodUsed: "sfc", balanceMaxOverMean: 1, interfaceNodes: 0, interfaceFraction: 0, emptyRanks: [], orphanSurfaceCells: 0 } as never,
        };
      },
      exportMdpa: async () => { events.push("mdpa"); return "MDPA-TEXT"; },
      exportViaMeshio: async () => { events.push("viaMeshio"); return { bytes: Buffer.from("XDMF") }; },
      exportMeshFormat: async () => { events.push("format"); return "FMT-TEXT"; },
      promptSaveAndWrite: async (ext, _label, getBytes, beforeWrite) => {
        events.push(`prompt:${ext}`);
        beforeWrite?.();
        const bytes = await getBytes(`/out/saved.${ext}`);
        events.push(`bytes:${Buffer.from(bytes).toString("utf8")}`);
        return `/out/saved.${ext}`;
      },
      showPartitionDialog: async () => { events.push("partitionDialog"); return "/out/case.mdpa"; },
      confirmOverwrite: async () => { events.push("confirmOverwrite"); return true; },
      exists: () => false,
      writeFile: async (p) => { events.push(`write:${p}`); },
      assertJobActive: () => {},
      post: (m) => events.push(`post:${m.type}`),
      toastWarning: (t) => events.push(`toast:${t}`),
      onMeshExported: (p) => events.push(`exported:${p}`),
      ...over,
    };
    return { deps, events };
  }

  const args = { docPath: "/models/case.stp", options: {} as never };

  it("msh target: generates then writes through the prompt", async () => {
    const { deps, events } = fakeDeps();
    await runMeshingExport(deps, { ...args, target: "msh" });
    expect(events).toEqual(["input", "parts", "generate", "prompt:msh", "bytes:MSH", "exported:/out/saved.msh"]);
  });

  it("single mdpa target uses the mdpa writer, partitioned only at ranks >= 2", async () => {
    const single = fakeDeps();
    await runMeshingExport(single.deps, { ...args, target: "mdpaElements" });
    expect(single.events).toContain("mdpa");
    expect(single.events).not.toContain("partitionDialog");

    const part = fakeDeps({
      resolvePartsAndOptions: async () => ({ parts: [], options: { mdpaRanks: 2 } as never }),
      exportMdpaPartitioned: async (_i, _o, _p, kind, stem) => {
        partEvents.push(`partitioned:${kind}:${stem}`);
        return { files: [{ rank: 0, text: "MDPA0" }], report: { ranks: 1, methodUsed: "sfc", balanceMaxOverMean: 1, interfaceNodes: 0, interfaceFraction: 0, emptyRanks: [], orphanSurfaceCells: 0 } as never };
      },
    });
    const partEvents = part.events;
    await runMeshingExport(part.deps, { ...args, target: "mdpaGeometries" });
    expect(partEvents).toContain("partitionDialog");
    expect(partEvents).toContain("partitioned:geometries:case");
    expect(partEvents).toContain("write:/out/case_0.mdpa");
    expect(partEvents).toContain("exported:/out/case.mdpa");
  });

  it("meshio bridge target re-encodes the generated MSH text", async () => {
    const { deps, events } = fakeDeps();
    await runMeshingExport(deps, { ...args, target: "xdmf" });
    expect(events).toEqual(["input", "parts", "generate", "viaMeshio", "prompt:xdmf", "bytes:XDMF", "exported:/out/saved.xdmf"]);
  });

  it("unknown target throws the format sentence after resolving input", async () => {
    const { deps } = fakeDeps();
    await expect(runMeshingExport(deps, { ...args, target: "nope" })).rejects.toThrow("Unknown mesh export format: nope");
  });

  it("missing input throws before any writer runs", async () => {
    const { deps, events } = fakeDeps({ resolveInput: async () => undefined });
    await expect(runMeshingExport(deps, { ...args, target: "msh" })).rejects.toThrow("No mesh geometry available: missing STL data.");
    expect(events).toEqual([]);
  });
});

describe("runMeshingSweepBody", () => {
  const meshResult = {
    positions: new Float32Array(), indices: new Uint32Array(), edges: new Uint32Array(),
    elementGroups: [], nodeCount: 1, elementCount: 1, mshText: "MSH", engineUsed: "gmsh", warnings: [], conformalApplied: false,
  } as unknown as MeshResult;

  function fakeSweepDeps(over: Partial<Parameters<typeof runMeshingSweepBody>[0]> = {}) {
    const events: string[] = [];
    const deps = {
      resolveInput: async () => { events.push("input"); return { kind: "brep" } as never; },
      resolvePartsAndOptions: async () => { events.push("parts"); return { parts: [], options: { sizeMin: 2, sizeMax: 2 } as never }; },
      generate: async () => { events.push("generate"); return meshResult; },
      runSweep: async (_sizes: number[], _o: MeshOptions, generate: (o: MeshOptions) => Promise<MeshResult>, hooks: {
        warnings: string[]; isCancelled: () => boolean;
        onRunStart: (i: number, s: number) => void;
        writeOutputs?: (size: number, o: MeshOptions, r: MeshResult) => Promise<string[]>;
      }) => {
        events.push("sweep");
        hooks.onRunStart(0, 2);
        hooks.onRunStart(1, 1);
        if (hooks.writeOutputs) await hooks.writeOutputs(2, {} as never, meshResult);
        hooks.warnings.push("w1");
        return { runs: [{ size: 2, status: "ok", nodeCount: 1, elementCount: 1, elapsedMs: 1 }], cancelled: false } as unknown as MeshSweepOutcome;
      },
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      isJobCancelled: () => false,
      post: (m: { type: string }) => events.push(`post:${m.type}`),
      ...over,
    };
    return { deps, events };
  }

  it("runs sizes through the loop with per-run status and optional writes", async () => {
    const { deps, events } = fakeSweepDeps();
    const done = await runMeshingSweepBody(deps, { sizes: [2, 1], outputDir: "/out", docPath: "/models/case.stp" });
    expect(done.outputDir).toBe("/out");
    expect(done.warnings).toEqual(["w1"]);
    expect(done.outcome.runs).toHaveLength(1);
    expect(events).toContain("post:status");
    expect(events.some((e) => e.startsWith("write:/out/case-2.0.msh") || e.includes("case"))).toBe(true);
  });

  it("without an output folder, writes nothing and reports null", async () => {
    const { deps, events } = fakeSweepDeps();
    const done = await runMeshingSweepBody(deps, { sizes: [2], docPath: "/models/case.stp" });
    expect(done.outputDir).toBeNull();
    expect(events.some((e) => e.startsWith("write:"))).toBe(false);
  });

  it("missing geometry throws before the sweep runs", async () => {
    const { deps, events } = fakeSweepDeps({ resolveInput: async () => undefined });
    await expect(runMeshingSweepBody(deps, { sizes: [2], docPath: "/m.stp" })).rejects.toThrow("No mesh geometry available: missing STL data.");
    expect(events).toEqual([]);
  });

  it("formats the per-run status line", () => {
    expect(sweepRunStartText(0, 2.5, 4)).toBe("Sweep: meshing at size 2.5 (1/4)…");
  });
});

describe("runRemeshJobBody", () => {
  const meshResult = {
    positions: new Float32Array(), indices: new Uint32Array(), edges: new Uint32Array(),
    elementGroups: [], nodeCount: 1, elementCount: 1, mshText: "MSH", engineUsed: "gmsh", warnings: ["gen-warn"], conformalApplied: false,
  } as unknown as MeshResult;

  function fakeRemeshDeps(over: Partial<RemeshJobBodyDeps> = {}) {
    const events: string[] = [];
    let posted: { type: string; warnings?: string[]; written?: string } | undefined;
    const deps: RemeshJobBodyDeps = {
      resolveMeshInput: async () => { events.push("input"); return { kind: "brep" } as never; },
      resolveMeshPartsAndOptions: async () => { events.push("parts"); return { parts: [], options: {} as never }; },
      generateMesh: async () => { events.push("generate"); return meshResult; },
      readSourceFile: async () => { events.push("read"); return Buffer.from("FE"); },
      resolveCompanions: async () => { events.push("companions"); return undefined; },
      remeshMesh: async (_b, format) => {
        events.push(`remesh:${format}`);
        return { bytes: Buffer.from("MED"), warnings: ["rw"], regionNames: ["A"], report: { nodes: 1 } } as never;
      },
      convertBoundary: async () => { events.push("convert"); return { stlBytes: Buffer.from("STL") }; },
      buildParts: async () => { events.push("buildParts"); return []; },
      assertJobActive: () => { events.push("assertActive"); },
      assertTargetsAbsent: async () => { events.push("assertAbsent"); },
      writeFile: async (p) => { events.push(`write:${p}`); },
      writeParts: async (p) => { events.push(`writeParts:${p}`); },
      post: (m) => { events.push(`post:${m.type}`); posted = m as never; },
      ...over,
    };
    return { deps, events, posted: () => posted };
  }

  const baseArgs = {
    requestId: "r1", options: {} as never, savePath: "/out/case-remeshed.med",
    docPath: "/models/case.med", route: routeFile("/models/case.med"),
    hasUnbakedEdits: false, currentParts: [],
  };

  it("generated mode: resolve → generate → remesh as gmsh → write → post with merged warnings", async () => {
    const { deps, events, posted } = fakeRemeshDeps();
    await runRemeshJobBody(deps, { ...baseArgs, source: "generated" });
    expect(events).toEqual([
      "input", "parts", "generate", "remesh:gmsh", "convert",
      "assertActive", "assertAbsent", "write:/out/case-remeshed.med",
      "writeParts:/out/case-remeshed.med", "post:remeshResult",
    ]);
    // remeshedParts also warns that region A has no boundary facet Part.
    expect(posted()?.warnings?.slice(0, 2)).toEqual(["gen-warn", "rw"]);
    expect(posted()?.warnings?.[2]).toContain("survives in the mesh");
    expect(posted()?.written).toBe("/out/case-remeshed.med");
  });

  it("file mode: reads the FE bytes with its route format and warns when edits are unbaked", async () => {
    const { deps, events, posted } = fakeRemeshDeps();
    await runRemeshJobBody(deps, { ...baseArgs, source: "file", hasUnbakedEdits: true });
    expect(events.slice(0, 3)).toEqual(["read", "companions", `remesh:${baseArgs.route!.format}`]);
    expect(posted()?.warnings?.slice(0, 2)).toEqual([REMESH_UNBAKED_WARNING, "rw"]);
  });

  it("adaptField on a generated mesh is refused before anything resolves", async () => {
    const { deps, events } = fakeRemeshDeps();
    await expect(runRemeshJobBody(deps, {
      ...baseArgs, source: "generated", options: { adaptField: "stress" } as never,
    })).rejects.toThrow(REMESH_ADAPT_GENERATED_MESSAGE);
    expect(events).toEqual([]);
  });

  it("file mode on a non-meshio route is refused before reading", async () => {
    const { deps, events } = fakeRemeshDeps();
    await expect(runRemeshJobBody(deps, { ...baseArgs, source: "file", route: undefined }))
      .rejects.toThrow(REMESH_FILE_MODE_MESSAGE);
    expect(events).toEqual([]);
  });

  it("remeshFileModeRefusal keeps the meshio-only gate (OpenFOAM excluded)", () => {
    expect(remeshFileModeRefusal(routeFile("/models/case.med"))).toBeNull();
    expect(remeshFileModeRefusal(routeFile("/models/case.stp"))).toBe(REMESH_FILE_MODE_MESSAGE);
    expect(remeshFileModeRefusal(undefined)).toBe(REMESH_FILE_MODE_MESSAGE);
  });
});

describe("runMeshDeviation", () => {
  const corners = { positions: new Float32Array([0, 0, 0]), distances: new Float32Array([0.1, 2.5, Number.NaN]) };

  function fakeDeviationDeps(over: Partial<MeshDeviationDeps> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; max?: number }> = [];
    let seenReference: unknown;
    const deps: MeshDeviationDeps = {
      resolveInput: async () => { events.push("input"); return { kind: "brep", stepBytes: Buffer.from("STEP") } as never; },
      resolvePartsAndOptions: async () => { events.push("parts"); return { parts: [], options: {} as never }; },
      readOcctSource: async (warnings) => { events.push("readOcct"); warnings.push("scad-warn"); return { bytes: Buffer.from("STEP2"), format: "step" }; },
      tailOps: () => { events.push("tailOps"); return []; },
      measureDeviation: async (reference) => {
        events.push("measure");
        seenReference = reference;
        return { report: {} as never, corners, warnings: ["worker-warn"] } as never;
      },
      isCurrent: () => true,
      post: (m) => { posts.push(m as never); },
      ...over,
    };
    return { deps, events, posts, seenReference: () => seenReference };
  }

  it("occt route: B-rep reference from the source + replayed tail, warnings then result", async () => {
    const { deps, events, posts, seenReference } = fakeDeviationDeps();
    await runMeshDeviation(deps, { requestId: "r1", tolerance: 0.5, route: routeFile("/models/case.stp") });
    expect(events).toEqual(["input", "parts", "readOcct", "tailOps", "measure"]);
    expect(seenReference()).toMatchObject({ kind: "brep", format: "step" });
    expect(posts.map((p) => p.type)).toEqual(["status", "status", "meshDeviationResult"]);
    expect(posts[2].max).toBe(2.5);
  });

  it("stl input on a mesh route references the STL itself", async () => {
    const { deps, seenReference } = fakeDeviationDeps({
      resolveInput: async () => ({ kind: "stl", stlBytes: Buffer.from("STL") }) as never,
    });
    await runMeshDeviation(deps, { requestId: "r1", tolerance: 1, route: routeFile("/models/case.med") });
    expect(seenReference()).toEqual({ kind: "stl", stlBytes: Buffer.from("STL") });
  });

  it("non-stl input off the occt route has no reference surface", async () => {
    const { deps, events } = fakeDeviationDeps();
    await expect(runMeshDeviation(deps, { requestId: "r1", tolerance: 1, route: routeFile("/models/case.med") }))
      .rejects.toThrow(MESH_DEVIATION_NO_REFERENCE_MESSAGE);
    expect(events).toEqual(["input", "parts"]);
  });

  it("no route refuses before resolving; missing input refuses after", async () => {
    const noRoute = fakeDeviationDeps();
    await expect(runMeshDeviation(noRoute.deps, { requestId: "r1", tolerance: 1, route: undefined }))
      .rejects.toThrow(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
    expect(noRoute.events).toEqual([]);

    const noInput = fakeDeviationDeps({ resolveInput: async () => undefined });
    await expect(runMeshDeviation(noInput.deps, { requestId: "r1", tolerance: 1, route: routeFile("/models/case.stp") }))
      .rejects.toThrow(MESH_DEVIATION_NO_INPUT_MESSAGE);
  });

  it("a stale epoch after resolving the input stops silently", async () => {
    const { deps, events, posts } = fakeDeviationDeps({ isCurrent: () => false });
    await runMeshDeviation(deps, { requestId: "r1", tolerance: 1, route: routeFile("/models/case.stp") });
    expect(events).toEqual(["input"]);
    expect(posts).toEqual([]);
  });

  it("missing per-corner data throws after the warnings post", async () => {
    const { deps, posts } = fakeDeviationDeps({
      measureDeviation: async () => ({ report: {} as never, warnings: ["w"] }) as never,
    });
    await expect(runMeshDeviation(deps, { requestId: "r1", tolerance: 1, route: routeFile("/models/case.stp") }))
      .rejects.toThrow(MESH_DEVIATION_NO_CORNERS_MESSAGE);
    expect(posts.map((p) => p.type)).toEqual(["status", "status"]);
  });

  it("meshDeviationMessage floors max at the tolerance and skips non-finite distances", () => {
    const msg = meshDeviationMessage("r9", { report: { ok: true }, corners } as never, 5);
    expect(msg.type).toBe("meshDeviationResult");
    expect(msg.requestId).toBe("r9");
    expect(msg.max).toBe(5);
  });
});

describe("runFlowVolumeExtract", () => {
  const flowResult = {
    bytes: Buffer.from("STEP-OUT"),
    parts: [{ name: "fluid" }],
    facts: { mode: "internal", volume: 1234.5678 },
    warnings: ["flow-warn"],
  } as never;

  function fakeFlowDeps(over: Partial<FlowVolumeExtractDeps> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; text?: string }> = [];
    const deps: FlowVolumeExtractDeps = {
      showSaveDialog: async (defaultPath) => { events.push(`dialog:${defaultPath}`); return "/models/case-flow-volume.step"; },
      readOcctSource: async (warnings) => { events.push("readOcct"); warnings.push("scad-warn"); return { bytes: Buffer.from("STEP"), format: "step" }; },
      tailOps: () => { events.push("tailOps"); return []; },
      extract: async () => { events.push("extract"); return flowResult; },
      writeFile: async (p) => { events.push(`write:${p}`); },
      writeParts: async (p) => { events.push(`writeParts:${p}`); },
      post: (m) => { posts.push(m as never); },
      ...over,
    };
    return { deps, events, posts };
  }

  const args = { docPath: "/models/case.stp", route: routeFile("/models/case.stp"), options: { mode: "internal" } as never };

  it("dialog → extract → write STEP + Parts sidecar → warnings + completion status", async () => {
    const { deps, events, posts } = fakeFlowDeps();
    await runFlowVolumeExtract(deps, args);
    expect(events).toEqual([
      "dialog:/models/case-flow-volume.step", "readOcct", "tailOps", "extract",
      "write:/models/case-flow-volume.step", "writeParts:/models/case-flow-volume.step",
    ]);
    expect(posts.map((p) => p.text)).toEqual([
      "scad-warn", "flow-warn",
      "Flow volume (internal) written to /models/case-flow-volume.step — 1 role-set Part(s), volume 1235 mm³.",
    ]);
  });

  it("declining the dialog writes nothing and posts nothing", async () => {
    const { deps, events, posts } = fakeFlowDeps({ showSaveDialog: async () => undefined });
    await runFlowVolumeExtract(deps, args);
    expect(events).toEqual([]);
    expect(posts).toEqual([]);
  });

  it("choosing the source path itself is refused before reading", async () => {
    const { deps, events } = fakeFlowDeps({ showSaveDialog: async () => "/models/case.stp" });
    await expect(runFlowVolumeExtract(deps, args)).rejects.toThrow(FLOW_VOLUME_SAME_PATH_MESSAGE);
    expect(events).toEqual([]);
  });

  it("mesh routes (or none) refuse the B-rep-only extraction", async () => {
    const { deps, events } = fakeFlowDeps();
    await expect(runFlowVolumeExtract(deps, { ...args, route: routeFile("/models/case.med") }))
      .rejects.toThrow(FLOW_VOLUME_ROUTE_MESSAGE);
    await expect(runFlowVolumeExtract(deps, { ...args, route: undefined }))
      .rejects.toThrow(FLOW_VOLUME_ROUTE_MESSAGE);
    expect(events).toEqual([]);
    expect(flowVolumeRouteRefusal(routeFile("/models/case.stp"))).toBeNull();
  });

  it("keeps the default path, same-path gate and status wording stable", () => {
    expect(flowVolumeDefaultPath("/models/sub/case.post.stp")).toBe("/models/sub/case.post-flow-volume.step");
    expect(flowVolumeSamePathRefusal("/a.step", "/b.step")).toBeNull();
    expect(flowVolumeStatusText("/out.step", flowResult)).toContain("volume 1235 mm³");
  });
});

describe("clash check pieces", () => {
  const part = (name: string, volumes: string[] = []): Part => ({ name, volumes } as Part);

  it("operand resolution: found volumes, unknown part, volume-less part", () => {
    const parts = [part("A", ["solid-0"]), part("B")];
    expect(clashOperandVolumes(parts, "A", "A")).toEqual({ volumes: ["solid-0"] });
    expect(clashOperandVolumes(parts, "B", "nope")).toEqual({
      volumes: [], warning: 'Part "nope" (operand B) not found.',
    });
    expect(clashOperandVolumes(parts, "B", "B")).toEqual({
      volumes: [], warning: 'Part "B" (operand B) has no assigned solids (volumes).',
    });
  });

  it("route and clearance gates carry the submodule wording", () => {
    expect(clashRouteRefusal(routeFile("/m/case.stp"))).toBeNull();
    expect(clashRouteRefusal(routeFile("/m/case.med"))).toBe(CLASH_ROUTE_MESSAGE);
    expect(clashRouteRefusal(undefined)).toBe(CLASH_ROUTE_MESSAGE);
    expect(clashClearanceRefusal(undefined)).toBeNull();
    expect(clashClearanceRefusal(0)).toBeNull();
    expect(clashClearanceRefusal(2.5)).toBeNull();
    expect(clashClearanceRefusal(-1)).toBe(CLASH_CLEARANCE_MESSAGE);
    expect(clashClearanceRefusal(Number.NaN)).toBe(CLASH_CLEARANCE_MESSAGE);
  });

  it("all-pairs gates: usable count, options presence, pair-count guard", () => {
    expect(clashAllUsableRefusal(0)).toContain("No Parts with assigned solids");
    expect(clashAllUsableRefusal(1)).toContain("Only one Part has assigned solids");
    expect(clashAllUsableRefusal(2)).toBeNull();
    expect(clashAllOptionsOf({})).toBeUndefined();
    expect(clashAllOptionsOf({ maxPairs: 3 })).toMatchObject({ maxPairs: 3 });
    expect(clashAllOptionsOf({ minClearance: 1.5 })).toMatchObject({ minClearance: 1.5 });
    expect(clashPairCountRefusal(3, 3)).toBeNull();
    expect(clashPairCountRefusal(3, 2)).toBe(
      "Interference pipeline returned 2 pair(s) for 3 part(s) — expected 3.",
    );
  });

  it("names pairs in i<j enumeration order", () => {
    const pairs = [{ id: 0 }, { id: 1 }, { id: 2 }] as never[];
    const named = clashAllNamedPairs(pairs, ["A", "B", "C"]);
    expect(named.map((p) => [p.partA, p.partB])).toEqual([["A", "B"], ["A", "C"], ["B", "C"]]);
    expect(named.map((p) => (p as unknown as { id: number }).id)).toEqual([0, 1, 2]);
  });
});

describe("runClashCheck", () => {
  const part = (name: string, volumes: string[] = []): Part => ({ name, volumes } as Part);

  function fakeClashDeps(over: Partial<ClashCheckDeps> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; text?: string; result?: { hasOverlap: boolean } }> = [];
    const deps: ClashCheckDeps = {
      readParts: async () => { events.push("readParts"); return [part("A", ["solid-0"]), part("B", ["solid-1"])]; },
      readOcctSource: async (warnings) => { events.push("readOcct"); warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => { events.push("tailOps"); return []; },
      checkInterference: async (_b, _f, _o, a, b, minClearance) => {
        events.push(`check:${a}/${b}:${minClearance}`);
        return { hasOverlap: true, overlapVolume: 3, unresolvedA: ["solid-x"], unresolvedB: [] } as never;
      },
      post: (m) => { posts.push(m as never); },
      ...over,
    };
    return { deps, events, posts };
  }

  const args = { requestId: "r1", route: routeFile("/m/case.stp"), partA: "A", partB: "B" };

  it("happy path: scad warning, unresolved status, then the result", async () => {
    const { deps, posts } = fakeClashDeps();
    await runClashCheck(deps, args);
    expect(posts.map((p) => p.type)).toEqual(["status", "status", "clashCheckResult"]);
    expect(posts[1].text).toBe("Operand A: unresolved id(s) solid-x.");
    expect(posts[2].result?.hasOverlap).toBe(true);
  });

  it("unknown operand degrades to warnings + the empty result, kernel untouched", async () => {
    const { deps, events, posts } = fakeClashDeps();
    await runClashCheck(deps, { ...args, partB: "nope" });
    expect(events).toEqual(["readParts", "readParts"]);
    expect(posts.map((p) => p.type)).toEqual(["status", "clashCheckResult"]);
    expect(posts[0].text).toBe('Part "nope" (operand B) not found.');
    expect(posts[1].result).toMatchObject({ hasOverlap: false, overlapVolume: 0 });
  });

  it("route/clearance refusals fire before any resolution", async () => {
    const { deps, events } = fakeClashDeps();
    await expect(runClashCheck(deps, { ...args, route: routeFile("/m/case.med") })).rejects.toThrow(CLASH_ROUTE_MESSAGE);
    await expect(runClashCheck(deps, { ...args, minClearance: -2 })).rejects.toThrow(CLASH_CLEARANCE_MESSAGE);
    expect(events).toEqual([]);
  });

  it("forwards a valid clearance to the kernel", async () => {
    const { deps, events } = fakeClashDeps();
    await runClashCheck(deps, { ...args, minClearance: 2.5 });
    expect(events).toContain("check:solid-0/solid-1:2.5");
  });
});

describe("runClashCheckAll", () => {
  const part = (name: string, volumes: string[] = []): Part => ({ name, volumes } as Part);
  const pair = (over: object = {}): never => ({ a: [], b: [], hasOverlap: false, overlapVolume: 0, unresolvedA: [], unresolvedB: [], ...over }) as never;

  function fakeAllDeps(over: Partial<ClashCheckAllDeps> = {}) {
    const posts: Array<{ type: string; text?: string; partial?: boolean; pairs?: Array<{ partA: string; partB: string }> }> = [];
    const deps: ClashCheckAllDeps = {
      readParts: async () => [part("A", ["s0"]), part("B", ["s1"]), part("C", ["s2"]), part("D")],
      readOcctSource: async () => ({ bytes: Buffer.from("S"), format: "step" }),
      tailOps: () => [],
      checkInterferenceAll: async () => ({
        pairs: [pair(), pair({ hasOverlap: true }), pair()],
        warnings: ["all-warn"], totalPairs: 3, checkedPairs: 3, screenedPairs: 1, uncheckedCount: 0,
      }) as never,
      post: (m) => { posts.push(m as never); },
      ...over,
    };
    return { deps, posts };
  }

  const args = { requestId: "r1", route: routeFile("/m/case.stp") };

  it("names the pairs over volume Parts only and posts warnings first", async () => {
    const { deps, posts } = fakeAllDeps();
    await runClashCheckAll(deps, args);
    expect(posts.map((p) => p.type)).toEqual(["status", "clashCheckAllResult"]);
    const result = posts[1];
    expect(result.pairs?.map((p) => [p.partA, p.partB])).toEqual([["A", "B"], ["A", "C"], ["B", "C"]]);
    expect(result.partial).toBe(false);
  });

  it("an exhausted budget marks the result partial, never clash-free", async () => {
    const { deps, posts } = fakeAllDeps({
      checkInterferenceAll: async () => ({
        pairs: [pair(), pair({ unchecked: true }), pair({ unchecked: true })],
        warnings: [], totalPairs: 3, checkedPairs: 1, screenedPairs: 0, uncheckedCount: 2,
      }) as never,
    });
    await runClashCheckAll(deps, args);
    expect(posts[0].type).toBe("clashCheckAllResult");
    expect(posts[0].partial).toBe(true);
  });

  it("refuses with fewer than two usable Parts and on a pair-count mismatch", async () => {
    const few = fakeAllDeps({ readParts: async () => [part("A", ["s0"])] });
    await expect(runClashCheckAll(few.deps, args)).rejects.toThrow("Only one Part has assigned solids");
    const bad = fakeAllDeps({
      checkInterferenceAll: async () => ({ pairs: [pair()], warnings: [], totalPairs: 3, checkedPairs: 1, screenedPairs: 0, uncheckedCount: 0 }) as never,
    });
    await expect(runClashCheckAll(bad.deps, args)).rejects.toThrow("expected 3");
  });
});

describe("occt panel handlers (hole table / exact measure / BOM)", () => {
  it("occtRouteRefusal carries the caller's wording", () => {
    expect(occtRouteRefusal(routeFile("/m/case.stp"), "MSG")).toBeNull();
    expect(occtRouteRefusal(routeFile("/m/case.med"), "MSG")).toBe("MSG");
    expect(occtRouteRefusal(undefined, "MSG")).toBe("MSG");
    expect(BOM_NO_PARTS_WARNING).toBe("No parts defined on this document.");
    expect(bomEmptyMessage("r1")).toMatchObject({ type: "bomResult", rows: [], warnings: [BOM_NO_PARTS_WARNING] });
    expect(holeTableMessage("r1", { rows: [{ id: 1 } as never], warnings: ["w"] }, ["src"])).toMatchObject({
      type: "holeTableResult", warnings: ["src", "w"],
    });
  });

  function fakePanelDeps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; text?: string; warnings?: string[] }> = [];
    const base = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      post: (m: unknown) => { posts.push(m as never); },
    };
    return { base: { ...base, ...over }, posts };
  }

  it("hole table: gate, scad warning posted + merged, rows posted", async () => {
    const { base, posts } = fakePanelDeps({
      computeHoleTable: async () => ({ rows: [{ id: 1 }], warnings: ["hole-warn"] }),
    });
    await runHoleTable(base as never, { requestId: "r1", route: routeFile("/m/case.stp") });
    expect(posts.map((p) => p.type)).toEqual(["status", "holeTableResult"]);
    expect(posts[1].warnings).toEqual(["scad-warn", "hole-warn"]);
    await expect(runHoleTable(base as never, { requestId: "r1", route: routeFile("/m/case.med") }))
      .rejects.toThrow(HOLE_TABLE_ROUTE_MESSAGE);
  });

  it("exact measure: gate wording, kind/ids forwarded, result posted bare", async () => {
    const seen: unknown[] = [];
    const { base, posts } = fakePanelDeps({
      measureExact: async (_b: unknown, _f: unknown, _o: unknown, kind: string, a: string, b?: string) => {
        seen.push(kind, a, b);
        return { kind, value: 42 };
      },
    });
    await runMeasureExact(base as never, {
      requestId: "r1", route: routeFile("/m/case.stp"), kind: "distance", entityIdA: "face-0", entityIdB: "face-1",
    });
    expect(seen).toEqual(["distance", "face-0", "face-1"]);
    expect(posts.map((p) => p.type)).toEqual(["status", "measureExactResult"]);
    await expect(runMeasureExact(base as never, { requestId: "r1", route: undefined, kind: "radius", entityIdA: "e0" }))
      .rejects.toThrow(MEASURE_EXACT_ROUTE_MESSAGE);
  });

  it("BOM: no-parts short-circuit, then scad warning posted + merged into rows post", async () => {
    const withOrigins = async (rows: unknown[]) => rows.map((r) => ({ ...(r as object), origins: [] }));
    const empty = fakePanelDeps({ withOrigins, readParts: async () => [], computeBom: async () => ({ rows: [], warnings: [] }) });
    await runBom(empty.base as never, { requestId: "r2", route: routeFile("/m/case.stp") });
    expect(empty.posts).toHaveLength(1);
    expect(empty.posts[0]).toMatchObject({ type: "bomResult", warnings: [BOM_NO_PARTS_WARNING] });

    const full = fakePanelDeps({
      withOrigins,
      readParts: async () => [{ name: "P" } as Part],
      computeBom: async () => ({ rows: [{ part: "P" }], warnings: ["bom-warn"] }),
    });
    await runBom(full.base as never, { requestId: "r2", route: routeFile("/m/case.stp") });
    expect(full.posts.map((p) => p.type)).toEqual(["status", "bomResult"]);
    expect(full.posts[1].warnings).toEqual(["scad-warn", "bom-warn"]);
    await expect(runBom(full.base as never, { requestId: "r2", route: routeFile("/m/case.med") }))
      .rejects.toThrow(BOM_ROUTE_MESSAGE);
  });
});

describe("occt panel batch 2 (primitives / B-rep health / passages / quality gate)", () => {
  function fakePanel2Deps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; text?: string; sizeMax?: number | null; report?: unknown }> = [];
    const base = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      post: (m: unknown) => { posts.push(m as never); },
      isCurrent: () => true,
    };
    return { base: { ...base, ...over }, posts };
  }

  it("primitive recognition: gate wording + report post", async () => {
    const { base, posts } = fakePanel2Deps({ recognizePrimitives: async () => ({ faces: 3 }) });
    await runPrimitiveRecognize(base as never, { requestId: "r1", route: routeFile("/m/case.stp") });
    expect(posts.map((p) => p.type)).toEqual(["status", "primitiveRecognizeResult"]);
    expect(posts[1].report).toEqual({ faces: 3 });
    await expect(runPrimitiveRecognize(base as never, { requestId: "r1", route: routeFile("/m/case.med") }))
      .rejects.toThrow(PRIMITIVE_ROUTE_MESSAGE);
  });

  it("B-rep health: strict-true opt-in, epoch re-check after the kernel", async () => {
    expect(brepHealthOptionsOf(true)).toEqual({ selfIntersection: true });
    expect(brepHealthOptionsOf(1)).toEqual({ selfIntersection: false });
    expect(brepHealthOptionsOf(undefined)).toEqual({ selfIntersection: false });
    const seen: unknown[] = [];
    const ok = fakePanel2Deps({
      checkBrepHealth: async (_b: unknown, _f: unknown, _o: unknown, opts: unknown) => { seen.push(opts); return { ok: 1 }; },
    });
    await runBrepHealth(ok.base as never, { requestId: "r1", route: routeFile("/m/case.stp"), selfIntersection: true });
    expect(seen).toEqual([{ selfIntersection: true }]);
    expect(ok.posts.map((p) => p.type)).toEqual(["status", "brepHealthResult"]);

    const stale = fakePanel2Deps({ checkBrepHealth: async () => ({ ok: 1 }), isCurrent: () => false });
    await runBrepHealth(stale.base as never, { requestId: "r1", route: routeFile("/m/case.stp") });
    expect(stale.posts).toEqual([]);
    await expect(runBrepHealth(ok.base as never, { requestId: "r1", route: undefined }))
      .rejects.toThrow(BREP_HEALTH_ROUTE_MESSAGE);
  });

  it("passages: sentinel sizeMax reads as no cap; result carries the cap used", async () => {
    expect(passagesSizeMaxOf(SIZE_MAX_SENTINEL)).toBeNull();
    expect(passagesSizeMaxOf(12)).toBe(12);
    const seen: Array<{ sizeMax: number | null }> = [];
    const { base, posts } = fakePanel2Deps({
      currentMeshOptions: async () => ({ sizeMax: SIZE_MAX_SENTINEL }),
      parts: () => [{ name: "P" } as Part],
      analyzePassages: async (_b: unknown, _f: unknown, _o: unknown, opts: { sizeMax: number | null }) => {
        seen.push(opts);
        return { openings: 2 };
      },
    });
    await runPassages(base as never, { requestId: "r1", route: routeFile("/m/case.stp"), targetCells: 4000 });
    expect(seen[0].sizeMax).toBeNull();
    expect(posts.map((p) => p.type)).toEqual(["status", "passagesResult"]);
    expect(posts[1].sizeMax).toBeNull();
    await expect(runPassages(base as never, { requestId: "r1", route: routeFile("/m/case.med") }))
      .rejects.toThrow(PASSAGES_ROUTE_MESSAGE);
  });

  it("quality gate: no mesh refuses; the require spec is trimmed before the kernel", async () => {
    const posts: Array<{ type: string }> = [];
    const deps = {
      lastMshText: () => "MSH-TEXT",
      checkMeshQuality: async (text: string, spec: string) => ({ text, spec } as never),
      post: (m: unknown) => { posts.push(m as never); },
    };
    await expect(runQualityGate({ ...deps, lastMshText: () => null }, { requestId: "r1", requireText: "x" }))
      .rejects.toThrow(QUALITY_GATE_NO_MESH_MESSAGE);
    await runQualityGate(deps as never, { requestId: "r1", requireText: "  aspect < 3  " });
    expect(posts).toEqual([{ type: "qualityGateResult", requestId: "r1", result: { text: "MSH-TEXT", spec: "aspect < 3" } }]);
  });
});

describe("runColorField + runEntityFacts", () => {
  it("colour-by-field: meshio gate, typed failure named, values posted", async () => {
    const posts: Array<{ type: string; min?: number }> = [];
    const values = { values: new Float32Array([1, 2]), min: 1, max: 2 };
    const deps = {
      readSourceFile: async () => Buffer.from("VTK"),
      readFieldValues: async () => values,
      post: (m: unknown) => { posts.push(m as never); },
    };
    const route = routeFile("/m/case.vtk");
    await runColorField(deps as never, { requestId: "r1", route, field: "TEMP", kind: "point" });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ type: "colorFieldResult", min: 1, max: 2 });

    await expect(runColorField(deps as never, { requestId: "r1", route: routeFile("/m/case.stp"), field: "T", kind: "point" }))
      .rejects.toThrow(COLOR_FIELD_ROUTE_MESSAGE);

    const missing = { ...deps, readFieldValues: async () => null };
    await expect(runColorField(missing as never, { requestId: "r1", route, field: "TEMP", kind: "cell" }))
      .rejects.toThrow('Field "TEMP" not found, not a plain scalar, or the boundary isn\'t pure triangles.');

    const typed = { ...deps, readFieldValues: async () => ({ reason: "not-found" }) };
    await expect(runColorField(typed as never, { requestId: "r1", route, field: "TEMP", kind: "point" }))
      .rejects.toThrow('Field "TEMP" is not present in this file.');

    expect(colorFieldMissingMessage("X")).toContain('Field "X"');
    expect(colorFieldMessage("r9", values as never)).toMatchObject({ type: "colorFieldResult", requestId: "r9" });
  });

  it("entity facts: scad warnings posted, then the facts", async () => {
    const posts: Array<{ type: string; facts?: unknown }> = [];
    const deps = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      getEntityFacts: async () => ({ entityId: "face-0", kind: "plane" }),
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runEntityFacts(deps as never, { requestId: "r1", entityId: "face-0" });
    expect(posts.map((p) => p.type)).toEqual(["status", "entityFactsResult"]);
    expect(posts[1].facts).toMatchObject({ kind: "plane" });
  });
});

describe("runMassProperties + runMeshHeal + runFitRegion", () => {
  function binaryStl(oneTriangle = true): Buffer {
    const buf = Buffer.alloc(84 + (oneTriangle ? 50 : 0));
    buf.writeUInt32LE(oneTriangle ? 1 : 0, 80);
    return buf;
  }

  it("mass properties: B-rep gate, scad warning, properties post", async () => {
    const seen: unknown[] = [];
    const deps = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      computeMassProperties: async (_b: unknown, _f: unknown, _o: unknown, entityId: string | null) => {
        seen.push(entityId);
        return { volume: 3 };
      },
      post: () => {},
    };
    const posts: Array<{ type: string }> = [];
    (deps as { post: unknown }).post = (m: unknown) => { posts.push(m as never); };
    await runMassProperties(deps as never, { requestId: "r1", route: routeFile("/m/case.stp"), entityId: null });
    expect(seen).toEqual([null]);
    expect(posts.map((p) => p.type)).toEqual(["status", "massPropertiesResult"]);
    await expect(runMassProperties(deps as never, { requestId: "r1", route: routeFile("/m/case.med"), entityId: null }))
      .rejects.toThrow(MASS_PROPERTIES_ROUTE_MESSAGE);
  });

  it("mesh heal: clean report posts bare; size refusal + autoDecimate decimates and re-checks", async () => {
    const posts: Array<{ type: string; report?: { decimated?: { fromTriangles: number } } }> = [];
    const clean = {
      readSourceFile: async () => binaryStl(),
      gltfBuffers: async () => undefined,
      checkMeshHealth: async () => ({ valid: true }),
      coarsen: async () => { throw new Error("must not coarsen"); },
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runMeshHeal(clean as never, { requestId: "r1", format: "stl", autoDecimate: true });
    expect(posts[0].report?.decimated).toBeUndefined();

    posts.length = 0;
    let calls = 0;
    const big = {
      ...clean,
      checkMeshHealth: async () => {
        calls++;
        if (calls === 1) throw new Error("over the triangle ceiling");
        return { valid: true };
      },
      coarsen: async () => ({
        bytes: binaryStl(), fromTriangles: 9000, toTriangles: 1000, method: "mmgs",
        hausd: 0.1, hausdFraction: 0.01, iterations: 1, volumeDeltaPct: null,
      }),
    };
    await runMeshHeal(big as never, { requestId: "r1", format: "stl", autoDecimate: true });
    expect(calls).toBe(2);
    expect(posts[0].report?.decimated?.fromTriangles).toBe(9000);

    // Without the opt-in, the size refusal rethrows untouched.
    calls = 0;
    await expect(runMeshHeal(big as never, { requestId: "r1", format: "stl" })).rejects.toThrow("triangle ceiling");
    // And a non-size error rethrows even with it.
    const corrupt = { ...clean, checkMeshHealth: async () => { throw new Error("corrupt file"); } };
    await expect(runMeshHeal(corrupt as never, { requestId: "r1", format: "stl", autoDecimate: true }))
      .rejects.toThrow("corrupt file");
  });

  it("meshHealDecimatedReport carries cad's decimatedInfo block", () => {
    const report = meshHealDecimatedReport(
      { valid: true } as never,
      { fromTriangles: 9000, toTriangles: 1000, method: "mmgs", hausd: 0.1, hausdFraction: 0.01 } as never,
      1,
    );
    expect(report.decimated).toMatchObject({ fromTriangles: 9000, toTriangles: 1000, method: "mmgs" });
  });

  it("fit region: bytes + point + external buffers forwarded, fit posted", async () => {
    const seen: unknown[] = [];
    const posts: Array<{ type: string }> = [];
    const deps = {
      readSourceFile: async () => binaryStl(),
      gltfBuffers: async () => undefined,
      fitMeshRegion: async (_b: unknown, format: string, point: unknown, external: unknown) => {
        seen.push(format, point, external);
        return { ok: true };
      },
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runFitRegion(deps as never, { requestId: "r1", format: "stl", point: [1, 2, 3] });
    expect(seen).toEqual(["stl", [1, 2, 3], undefined]);
    expect(posts.map((p) => p.type)).toEqual(["fitRegionResult"]);
  });
});

describe("selector handlers", () => {
  const bucket = (op: number) => ({ version: 1, source: { kind: "bucket", op, role: "operand" } }) as never;

  it("rebaseBucketQueryOf shifts bucket ops onto the tail and refuses outside it", () => {
    expect(rebaseBucketQueryOf(bucket(5), 2, 4)).toMatchObject({ source: { kind: "bucket", op: 3 } });
    const scene = { version: 1, source: { kind: "scene" } } as never;
    expect(rebaseBucketQueryOf(scene, 2, 4)).toBe(scene);
    expect(() => rebaseBucketQueryOf(bucket(1), 2, 4)).toThrow("Selector op 1 is outside the replayable edit tail.");
    expect(() => rebaseBucketQueryOf(bucket(9), 2, 4)).toThrow("Selector op 9 is outside the replayable edit tail.");
  });

  it("selectEntitiesOptionsOf maps grow/similar modes", () => {
    expect(selectEntitiesOptionsOf({ mode: "grow", entityId: "face-0", maxAngleDeg: 30 }))
      .toEqual({ growFrom: "face-0", maxAngleDeg: 30 });
    expect(selectEntitiesOptionsOf({ mode: "similar", entityId: "face-0" })).toEqual({ similarTo: "face-0" });
  });

  it("synthesize guards: count cap and baked-prefix op", () => {
    expect(selectorSynthesizeCountRefusal(0)).toContain("pick between 1 and 25");
    expect(selectorSynthesizeCountRefusal(26)).toContain("26 entities");
    expect(selectorSynthesizeCountRefusal(25)).toBeNull();
    expect(synthesizeReplayOpOf(5, 2, 4)).toBe(3);
    expect(() => synthesizeReplayOpOf(1, 2, 4)).toThrow("inside the baked prefix");
    expect(() => synthesizeReplayOpOf(9, 2, 4)).toThrow("inside the baked prefix");
  });

  it("synthesizeEntryOf stamps the producing kind only with a query", () => {
    expect(synthesizeEntryOf("face-0", { query: bucket(0), reason: "ok" }, "extrude"))
      .toMatchObject({ entityId: "face-0", kind: "extrude" });
    expect(synthesizeEntryOf("face-0", { query: null, reason: "no" }, "extrude"))
      .toMatchObject({ entityId: "face-0", kind: null, query: null });
  });

  function fakeSelectorDeps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; entityIds?: string[]; warnings?: string[]; results?: Array<{ entityId: string; kind: string | null }> }> = [];
    const base = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailState: () => ({ edits: [{}, {}, {}, {}] as never[], bakedThrough: 2 }),
      tailOps: () => [],
      post: (m: unknown) => { posts.push(m as never); },
      isCurrent: () => true,
    };
    return { base: { ...base, ...over }, posts };
  }

  it("resolve: warnings post, query rebased for the kernel, ids posted", async () => {
    const seen: unknown[] = [];
    const { base, posts } = fakeSelectorDeps({
      resolveBucketSelector: async (_b: unknown, _f: unknown, _o: unknown, query: unknown) => {
        seen.push(query);
        return { ids: ["face-1"] };
      },
    });
    await runResolveSelector(base as never, { requestId: "r1", query: bucket(4) });
    expect(seen[0]).toMatchObject({ source: { op: 2 } });
    expect(posts.map((p) => p.type)).toEqual(["status", "resolveSelectorResult"]);
    expect(posts[1].entityIds).toEqual(["face-1"]);
  });

  it("resolve: stale epoch after the kernel posts nothing more", async () => {
    const { base, posts } = fakeSelectorDeps({
      resolveBucketSelector: async () => ({ ids: ["face-1"] }),
      isCurrent: () => false,
    });
    await runResolveSelector(base as never, { requestId: "r1", query: bucket(4) });
    expect(posts.map((p) => p.type)).toEqual(["status"]);
  });

  it("selectEntities: warnings ride only when non-empty", async () => {
    const quiet = fakeSelectorDeps({ selectEntitiesBRep: async () => ({ entityIds: ["face-2"], warnings: [] }) });
    await runSelectEntities(quiet.base as never, { requestId: "r1", entityId: "face-0", mode: "similar" });
    const reply = quiet.posts[1] as { entityIds: string[]; warnings?: string[] };
    expect(reply.entityIds).toEqual(["face-2"]);
    expect("warnings" in reply).toBe(false);

    const loud = fakeSelectorDeps({ selectEntitiesBRep: async () => ({ entityIds: [], warnings: ["w"] }) });
    await runSelectEntities(loud.base as never, { requestId: "r1", entityId: "face-0", mode: "grow", maxAngleDeg: 10 });
    expect(loud.posts[1].warnings).toEqual(["w"]);
  });

  it("synthesize: per-id failures stay entries; count guard fires before reading", async () => {
    const { base, posts } = fakeSelectorDeps({
      synthesizeSelector: async (_b: unknown, _f: unknown, _o: unknown, _op: number, _role: string, entityId: string) => {
        if (entityId === "bad") throw new Error("boom");
        return { query: bucket(0), reason: "induced" };
      },
      producingKind: () => "extrude",
    });
    await runSelectorSynthesize(base as never, { requestId: "r1", entityIds: ["good", "bad"], op: 3, role: "operand" });
    const results = posts[1].results!;
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ entityId: "good", kind: "extrude" });
    expect(results[1]).toMatchObject({ entityId: "bad", kind: null, query: null, reason: "boom" });

    let reads = 0;
    const guarded = fakeSelectorDeps({
      readOcctSource: async () => { reads++; return { bytes: Buffer.from("S"), format: "step" }; },
    });
    await expect(runSelectorSynthesize(guarded.base as never, { requestId: "r1", entityIds: [], op: 3, role: "operand" }))
      .rejects.toThrow("pick between 1 and 25");
    expect(reads).toBe(0);
  });
});

describe("meshio ops + standard parts + text import", () => {
  it("meshioOps gates: meshio-only, OpenFOAM excluded, unknown ops refused", () => {
    expect(meshioOpsRouteRefusal(routeFile("/m/case.vtk"))).toBeNull();
    expect(meshioOpsRouteRefusal(routeFile("/m/case.stp"))).toBe(MESHIO_OPS_ROUTE_MESSAGE);
    expect(meshioOpsRouteRefusal(undefined)).toBe(MESHIO_OPS_ROUTE_MESSAGE);
    expect(meshioOpsRouteRefusal(routeFile("/m/case.foam"))).toBe(MESHIO_OPS_OPENFOAM_MESSAGE);
    expect(() => meshioOpsSpecsOf([])).toThrow(MESHIO_OPS_UNKNOWN_MESSAGE);
    expect(() => meshioOpsSpecsOf([{ bogus: true }])).toThrow(MESHIO_OPS_UNKNOWN_MESSAGE);
    expect(meshioOpsSpecsOf([{ op: "clean" }])).toHaveLength(1);
  });

  it("runMeshioOps: dismissed save flow posts nothing; a report posts steps+warnings", async () => {
    const posts: Array<{ type: string }> = [];
    const deps = {
      handleOps: async () => null,
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runMeshioOps(deps as never, { requestId: "r1", route: routeFile("/m/case.vtk"), ops: [{ op: "clean" }] });
    expect(posts).toEqual([]);

    const done = {
      ...deps,
      handleOps: async () => ({ steps: [{ op: "clean", applied: true, detail: "ok" }], warnings: ["w"] }),
    };
    await runMeshioOps(done as never, { requestId: "r1", route: routeFile("/m/case.vtk"), ops: [{ op: "clean" }] });
    expect(posts.map((p) => p.type)).toEqual(["meshioOpsResult"]);
  });

  it("standard-parts search: remembers the page map, posts the page; unavailable refuses", async () => {
    const remembered: Array<[string, Map<string, string>]> = [];
    const posts: Array<{ type: string; total?: number }> = [];
    const items = [{ id: "p1", pngUrl: "u1" }, { id: "p2" }] as never[];
    const deps = {
      search: async () => ({ available: true, value: { items, page: 1, totalPages: 4, total: 9 } }),
      rememberSearch: (requestId: string, pngById: Map<string, string>) => { remembered.push([requestId, pngById]); },
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runStandardPartsSearch(deps as never, { requestId: "r1", q: "bolt" });
    expect(remembered[0][0]).toBe("r1");
    expect(remembered[0][1].get("p1")).toBe("u1");
    expect(remembered[0][1].get("p2")).toBe("");
    expect(posts[0]).toMatchObject({ type: "standardPartsSearchResult", total: 9 });
    expect(standardPartsPngById(items as never).get("p1")).toBe("u1");
    expect(standardPartsSearchMessage("r", { items, page: 2, totalPages: 3, total: 5 } as never))
      .toMatchObject({ page: 2, totalPages: 3 });

    const down = { ...deps, search: async () => ({ available: false, reason: "catalog down" }) };
    await expect(runStandardPartsSearch(down as never, { requestId: "r1" })).rejects.toThrow("catalog down");
  });

  it("thumbs: stale page drops, cap applies, successes post only", async () => {
    const pngById = new Map([["a", "ua"], ["b", "ub"]]);
    expect(thumbIdsOf(["a", "zz", "b"], pngById)).toEqual(["a", "b"]);
    expect(STANDARD_PARTS_THUMB_LIMIT).toBe(25);

    const posts: Array<{ type: string; thumbs?: Array<{ id: string }> }> = [];
    const slot = { requestId: "s1", pngById };
    const deps = {
      capturedSearch: () => slot,
      fetchThumb: async (id: string, url: string) => (id === "b" ? null : { id, dataUrl: `data:${url}` }),
      stillCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runStandardPartsThumbs(deps as never, { searchId: "s1", ids: ["a", "b", "zz"] });
    expect(posts[0].thumbs?.map((t) => t.id)).toEqual(["a"]);

    posts.length = 0;
    await runStandardPartsThumbs(deps as never, { searchId: "other", ids: ["a"] });
    expect(posts).toEqual([]);

    const staleAfter = { ...deps, stillCurrent: () => false };
    await runStandardPartsThumbs(staleAfter as never, { searchId: "s1", ids: ["a"] });
    expect(posts).toEqual([]);
  });

  it("insert: declined dialog posts null path; chosen path writes and opens", async () => {
    const events: string[] = [];
    const posts: Array<{ type: string; path?: string | null }> = [];
    const base = {
      download: async () => ({ available: true, value: { bytes: Buffer.from("STEP"), pageUrl: "https://step.parts/p/1" } }),
      showSaveDialog: async () => "/parts/bolt.step",
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      onOpenRequest: (p: string) => { events.push(`open:${p}`); },
      post: (m: unknown) => { posts.push(m as never); },
    };
    const args = { requestId: "r1", id: "p1", docPath: "/models/case.stp", suggestedName: "bolt.step" };
    expect(standardPartsInsertDefaultPath(args.docPath, args.suggestedName)).toBe("/models/bolt.step");
    await runStandardPartsInsert(base as never, args);
    expect(events).toEqual(["write:/parts/bolt.step", "write:/parts/bolt.step.origin.json", "open:/parts/bolt.step"]);
    expect(posts[0].path).toBe("/parts/bolt.step");

    posts.length = 0; events.length = 0;
    await runStandardPartsInsert({ ...base, showSaveDialog: async () => undefined } as never, args);
    expect(posts[0]).toMatchObject({ path: null });
    expect(events).toEqual([]);
  });

  it("text import: dismissed dialog is quiet; chosen file posts its text", async () => {
    const posts: Array<{ type: string; text?: string }> = [];
    const deps = {
      openDialog: async () => "/art/part.svg",
      readText: async () => "<svg/>",
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runImportText(deps as never, { isSvg: true });
    expect(posts).toEqual([{ type: "importSvgResult", text: "<svg/>" }]);
    posts.length = 0;
    await runImportText({ ...deps, openDialog: async () => undefined } as never, { isSvg: false });
    expect(posts).toEqual([]);
  });
});

describe("op preview + macro run + mesh preset apply", () => {
  const brepResult = {
    groups: [{ id: "g1", faces: [{ faceId: "face-0", buffers: { positions: new Float32Array([0]), indices: new Uint32Array([0]) } }] }],
    edges: [{ edgeId: "edge-0", positions: new Float32Array([1]), smooth: true, detail: false }],
    points: [{ pointId: "pt-0", position: [1, 2, 3] }],
    opOutcomes: [{ op: "addBox", applied: true }],
    opBuckets: [{ op: 0, bucket: "solid" }],
  } as never;

  it("opPreviewMessage encodes meshes/edges/points and carries outcomes+buckets", () => {
    const msg = opPreviewMessage("r1", brepResult);
    expect(msg.type).toBe("opPreviewResult");
    expect(msg.meshes).toHaveLength(1);
    expect(msg.meshes[0]).toMatchObject({ groupId: "g1", faceId: "face-0" });
    expect(msg.edges[0]).toMatchObject({ edgeId: "edge-0", smooth: true, detail: false });
    expect(msg.points[0].pointId).toBe("pt-0");
    expect(msg.opOutcomes).toHaveLength(1);
    expect(msg.opBuckets).toHaveLength(1);
  });

  it("runOpPreview refuses an invalid draft before touching planes; a valid one previews tail+draft", async () => {
    let planeReads = 0;
    const seenOps: unknown[] = [];
    const deps = {
      readPlanes: async () => { planeReads++; return []; },
      tailOps: () => [{ op: "addBox", center: [0, 0, 0], size: [1, 1, 1] } as never],
      readSourceFile: async () => Buffer.from("STEP"),
      loadPreview: async (_b: unknown, ops: unknown[]) => { seenOps.push(...ops); return brepResult; },
      post: () => {},
    };
    await expect(runOpPreview(deps as never, { requestId: "r1", op: { bogus: true } }))
      .rejects.toThrow(OP_PREVIEW_INVALID_MESSAGE);
    expect(planeReads).toBe(0);

    await runOpPreview(deps as never, {
      requestId: "r1",
      op: { op: "translate", targets: ["solid-0"], vec: [1, 2, 3] },
    });
    expect(seenOps).toHaveLength(2);
    expect(seenOps[1]).toMatchObject({ op: "translate" });
  });

  it("macro helpers carry the exact sentences", () => {
    expect(macroNotFoundMessage("x")).toBe('No saved macro named "x".');
    expect(macroNoOpsMessage("x", undefined)).toBe('"x" compiled to no ops.');
    expect(macroNoOpsMessage("x", "issue-1")).toBe("issue-1");
    expect(macroRunStatusText("m", 2, [])).toBe('Ran "m" — 2 op(s).');
    expect(macroRunStatusText("m", 1, ["a", "b"])).toBe('Ran "m" — 1 op(s) (ignored unknown parameter(s): a, b).');
    expect(meshPresetNotFoundMessage("p")).toBe('No saved mesh preset named "p".');
    expect(meshPresetApplyStatusText("p", [])).toBe('Applied mesh preset "p".');
    expect(meshPresetApplyStatusText("p", ["w1"])).toBe('Applied mesh preset "p". (w1)');
  });

  it("runMacroRun: caller macro shadows bundled, compiles, posts ops + status", async () => {
    const posts: Array<{ type: string; ops?: unknown[]; text?: string }> = [];
    const script = { steps: [{ op: { op: "addBox", center: [0, 0, 0], size: [1, 1, 1] } }] };
    const deps = {
      readLibrary: async () => ({ m: { name: "m", script } }),
      readBundled: async () => ({ m: { name: "m", script: { steps: [] } } }),
      variables: () => [],
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runMacroRun(deps as never, { name: "m" });
    expect(posts.map((p) => p.type)).toEqual(["macroApplyOps", "status"]);
    expect(posts[0].ops).toHaveLength(1);
    expect(posts[1].text).toBe('Ran "m" — 1 op(s).');
    await expect(runMacroRun(deps as never, { name: "nope" })).rejects.toThrow('No saved macro named "nope".');
  });

  it("runMeshPresetApply: session copy set, options written, status posted", async () => {
    const events: string[] = [];
    const posts: Array<{ type: string }> = [];
    const deps = {
      readLibrary: async () => ({ p: { name: "p", options: {} } }),
      readBundled: async () => ({}),
      setCurrentOptions: () => { events.push("session"); },
      writePreset: async () => { events.push("write"); },
      post: (m: unknown) => { posts.push(m as never); events.push(`post:${(m as { type: string }).type}`); },
    };
    await runMeshPresetApply(deps as never, { name: "p" });
    expect(events).toEqual(["session", "write", "post:meshingOptions", "post:status"]);
    await expect(runMeshPresetApply(deps as never, { name: "nope" })).rejects.toThrow('No saved mesh preset named "nope".');
  });
});

describe("preset/macro library mutations", () => {
  it("helpers: entry builders, status wording, delete backstop, empty-stack gate", () => {
    const options = { engine: "gmsh", sizeMin: 2 } as never;
    expect(meshPresetEntryOf("p", options)).toMatchObject({
      name: "p", description: "Saved from current options", unit: "mm", engine: "gmsh",
    });
    expect(meshPresetSaveStatusText("p", false)).toBe('Saved mesh preset "p".');
    expect(meshPresetSaveStatusText("p", true)).toBe('Saved mesh preset "p" (replaced existing).');

    expect(namedLibraryDeleteRefusal({ p: {} }, {}, "p", "mesh preset")).toBeNull();
    expect(namedLibraryDeleteRefusal({}, { p: {} }, "p", "mesh preset"))
      .toBe('"p" is a bundled starter mesh preset and cannot be deleted — save your own mesh preset under a different name to override it.');
    expect(namedLibraryDeleteRefusal({}, {}, "p", "macro")).toBe('No saved macro named "p".');

    expect(macroSaveCurrentRefusal(0)).toBe("Nothing to save — apply some edits first.");
    expect(macroSaveCurrentRefusal(1)).toBeNull();

    const entry = macroRecordedEntry("m", [{ op: "addBox" } as never], [{ name: "w", expr: "3" } as never]);
    expect(entry).toMatchObject({
      name: "m",
      description: "Recorded from 1 op(s)",
      script: { variables: [{ name: "w", expr: "3" }], steps: [{ op: { op: "addBox" } }] },
    });
  });

  function fakeLibraryDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; text?: string }> = [];
    const base = {
      promptName: async () => "  my-name  ",
      currentOptions: async () => ({ engine: "gmsh" } as never),
      edits: () => [{ op: "addBox" } as never],
      variables: () => [],
      readLibrary: async () => ({} as Record<string, unknown>),
      readBundled: async () => ({} as Record<string, unknown>),
      writeLibrary: async () => { events.push("write"); },
      refresh: async () => { events.push("refresh"); },
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, events, posts };
  }

  it("preset save-current: trimmed name stored mm-native; dismissed prompt is quiet", async () => {
    const written: Array<Record<string, unknown>> = [];
    const { base, events, posts } = fakeLibraryDeps({
      writeLibrary: async (lib: Record<string, unknown>) => { written.push(lib); events.push("write"); },
    });
    await runMeshPresetSaveCurrent(base as never);
    expect(written[0]["my-name"]).toMatchObject({ name: "my-name", unit: "mm" });
    expect(events).toEqual(["write", "refresh"]);
    expect(posts[0].text).toBe('Saved mesh preset "my-name".');

    const dismissed = fakeLibraryDeps({ promptName: async () => "   " });
    await runMeshPresetSaveCurrent(dismissed.base as never);
    expect(dismissed.events).toEqual([]);
    expect(dismissed.posts).toEqual([]);
  });

  it("preset/macro delete: own entry deletes; bundled and unknown refuse by kind", async () => {
    const own = fakeLibraryDeps({ readLibrary: async () => ({ p: {} }) });
    await runMeshPresetDelete(own.base as never, { name: "p" });
    expect(own.events).toEqual(["write", "refresh"]);
    expect(own.posts[0].text).toBe('Deleted mesh preset "p".');

    const bundled = fakeLibraryDeps({
      readLibrary: async () => ({}),
      readBundled: async () => ({ p: {} }),
    });
    await expect(runMeshPresetDelete(bundled.base as never, { name: "p" }))
      .rejects.toThrow("bundled starter mesh preset");
    await expect(runMacroDelete(bundled.base as never, { name: "p" }))
      .rejects.toThrow("bundled starter macro");

    const unknown = fakeLibraryDeps();
    await expect(runMacroDelete(unknown.base as never, { name: "nope" }))
      .rejects.toThrow('No saved macro named "nope".');
    // The bundled library is only read on the refusal path.
    let bundledReads = 0;
    const lazy = fakeLibraryDeps({
      readLibrary: async () => ({ p: {} }),
      readBundled: async () => { bundledReads++; return {}; },
    });
    await runMacroDelete(lazy.base as never, { name: "p" });
    expect(bundledReads).toBe(0);
  });

  it("macro save-current: empty stack refuses before the prompt; recording writes the entry", async () => {
    let prompts = 0;
    const empty = fakeLibraryDeps({
      edits: () => [],
      promptName: async () => { prompts++; return "m"; },
    });
    await expect(runMacroSaveCurrent(empty.base as never)).rejects.toThrow("Nothing to save");
    expect(prompts).toBe(0);

    const written: Array<Record<string, unknown>> = [];
    const full = fakeLibraryDeps({
      promptName: async () => "rec",
      variables: () => [{ name: "w", expr: "2" } as never],
      writeLibrary: async (lib: Record<string, unknown>) => { written.push(lib); },
    });
    await runMacroSaveCurrent(full.base as never);
    expect(written[0]["rec"]).toMatchObject({ description: "Recorded from 1 op(s)" });
    expect(full.posts[0].text).toBe('Saved macro "rec".');
  });
});

describe("turntable + draft + curvature", () => {
  it("turntable helpers: extension, default path, sentences", () => {
    expect(turntableExtensionOf("video/mp4")).toBe("mp4");
    expect(turntableExtensionOf("video/webm")).toBe("webm");
    expect(turntableDefaultPath("/m/case.stp", "webm")).toBe("/m/case-turntable.webm");
    expect(turntableDefaultPath("/m/case.stp", "mp4", "explode")).toBe("/m/case-explode.mp4");
    expect(turntableDefaultPath("/m/case.stp", "webm", "configuration-sweep")).toBe("/m/case-config-sweep.webm");
    expect(turntableSavedText("/o.webm")).toBe("Turntable saved to /o.webm");
    expect(turntableFailedText("disk full")).toBe("Turntable save failed: disk full");
  });

  it("runRecordTurntable: discard and same-path are status lines; success writes decoded bytes", async () => {
    const posts: Array<{ text?: string }> = [];
    const events: string[] = [];
    const base = {
      showSaveDialog: async () => "/out/case-turntable.webm",
      decodeBase64: (b64: string) => Buffer.from(b64, "base64"),
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      post: (m: unknown) => { posts.push(m as never); },
    };
    const args = { docPath: "/m/case.stp", mime: "video/webm", dataB64: Buffer.from("MOVIE").toString("base64") };
    await runRecordTurntable(base as never, args);
    expect(events).toEqual(["write:/out/case-turntable.webm"]);
    expect(posts[0].text).toBe("Turntable saved to /out/case-turntable.webm");

    posts.length = 0; events.length = 0;
    await runRecordTurntable({ ...base, showSaveDialog: async () => undefined } as never, args);
    expect(posts[0].text).toBe(TURNTABLE_DISCARDED_MESSAGE);
    expect(events).toEqual([]);

    await runRecordTurntable({ ...base, showSaveDialog: async () => "/m/case.stp" } as never, args);
    expect(posts[posts.length - 1].text).toBe(TURNTABLE_SAME_PATH_MESSAGE);

    const failing = { ...base, writeFile: async () => { throw new Error("disk full"); } };
    await runRecordTurntable(failing as never, args);
    expect(posts[posts.length - 1].text).toBe("Turntable save failed: disk full");

    posts.length = 0; events.length = 0;
    const explodeDeps = { ...base, showSaveDialog: async (p: string) => p };
    await runRecordTurntable(explodeDeps as never, { ...args, kind: "explode" });
    expect(events).toEqual(["write:/m/case-explode.webm"]);
    expect(posts[0].text).toBe("Explode saved to /m/case-explode.webm");
    posts.length = 0;
    const sweepDeps = { ...base, showSaveDialog: async () => undefined };
    await runRecordTurntable(sweepDeps as never, { ...args, kind: "configuration-sweep" });
    expect(posts[0].text).toBe("Configuration sweep recording discarded (no save path chosen).");
  });

  function fakeDraftDeps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; text?: string }> = [];
    const seen: { source?: unknown; options?: unknown } = {};
    const base = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      checkDraft: async (source: unknown, options: unknown) => {
        seen.source = source; seen.options = options;
        return { report: { ok: 1 }, overlay: { positions: new Float32Array([0]), values: new Float32Array([1]) } };
      },
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, posts, seen };
  }

  it("draft: occt source replays the tail; mesh source uses the viewer's STL; 3MF uses the viewer's STL too", async () => {
    const occt = fakeDraftDeps();
    await runDraft(occt.base as never, { requestId: "r1", route: routeFile("/m/case.stp"), pull: "z" as never });
    expect(occt.seen.source).toMatchObject({ kind: "brep", format: "step" });
    expect(occt.seen.options).toMatchObject({ pull: "z", overlay: true });
    expect(occt.posts.map((p) => p.type)).toEqual(["status", "draftResult"]);

    const mesh = fakeDraftDeps();
    await runDraft(mesh.base as never, {
      requestId: "r1", route: routeFile("/m/case.vtk"), stl: Buffer.from("STL").toString("base64"), pull: "y" as never,
    });
    expect(mesh.seen.source).toEqual({ kind: "stl", bytes: Buffer.from("STL") });

    const noStl = fakeDraftDeps();
    await expect(runDraft(noStl.base as never, { requestId: "r1", route: routeFile("/m/case.vtk"), pull: "y" as never }))
      .rejects.toThrow("missing STL data");

    const threeMf = fakeDraftDeps();
    await runDraft(threeMf.base as never, {
      requestId: "r1", route: routeFile("/m/case.3mf"), stl: Buffer.from("STL").toString("base64"), pull: "y" as never,
    });
    expect(threeMf.seen.source).toEqual({ kind: "stl", bytes: Buffer.from("STL") });

    const noRoute = fakeDraftDeps();
    await expect(runDraft(noRoute.base as never, { requestId: "r1", route: undefined, pull: "y" as never }))
      .rejects.toThrow("Unsupported file type.");

    expect(draftMessage("r", { report: {}, overlay: { positions: new Float32Array(), values: new Float32Array() } } as never))
      .toMatchObject({ type: "draftResult", requestId: "r" });
  });

  it("curvature: B-rep gate, scad then kernel warnings, overlay fields optional", async () => {
    const posts: Array<{ type: string; text?: string; positions?: unknown }> = [];
    const deps = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      computeCurvature: async () => ({
        faces: [], warnings: ["kern-warn"],
        overlay: { positions: new Float32Array([0]), gaussian: new Float32Array(), mean: new Float32Array(), max: new Float32Array(), min: new Float32Array() },
      }),
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
    };
    await runCurvature(deps as never, { requestId: "r1", route: routeFile("/m/case.stp") });
    expect(posts.map((p) => p.type)).toEqual(["status", "status", "curvatureResult"]);
    expect(posts[2].positions).toBeDefined();
    await expect(runCurvature(deps as never, { requestId: "r1", route: routeFile("/m/case.vtk") }))
      .rejects.toThrow(CURVATURE_ROUTE_MESSAGE);

    const bare = curvatureMessage("r", { faces: [], warnings: [] } as never);
    expect(bare.positions).toBeUndefined();
    expect(bare.isoLines).toBeUndefined();
  });
});

describe("sheet + symmetry + printability", () => {
  function fakeOcctPanelDeps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; text?: string }> = [];
    const base = {
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, posts };
  }

  it("sheet: supported facts mapped; unsupported carries reason; mesh route refused", async () => {
    const supported = fakeOcctPanelDeps({
      unfoldSheetMetal: async () => ({
        supported: true, warnings: ["sheet-warn"],
        facts: {
          thicknessMm: 2, flangeCount: 3, flatLengthMm: 100, flatWidthMm: 50,
          bends: [{ innerRadiusMm: 2, outerRadiusMm: 4, angleDeg: 90, extra: "dropped" }],
        },
        outline: [[0, 0]], bendLines: [],
      }),
    });
    await runSheet(supported.base as never, { requestId: "r1", route: routeFile("/m/case.stp"), kFactor: 0.4 });
    expect(supported.posts.map((p) => p.type)).toEqual(["status", "status", "sheetResult"]);
    const msg = supported.posts[2] as never as { facts: { bends: Array<Record<string, unknown>> }; kFactor: number };
    expect(msg.kFactor).toBe(0.4);
    expect(msg.facts.bends).toEqual([{ innerRadiusMm: 2, outerRadiusMm: 4, angleDeg: 90 }]);

    const unsupported = fakeOcctPanelDeps({
      unfoldSheetMetal: async () => ({ supported: false, reason: "not sheet", warnings: [] }),
    });
    await runSheet(unsupported.base as never, { requestId: "r1", route: routeFile("/m/case.stp"), kFactor: 0.5 });
    expect(unsupported.posts[1]).toMatchObject({ type: "sheetResult", supported: false, reason: "not sheet" });

    await expect(runSheet(supported.base as never, { requestId: "r1", route: routeFile("/m/case.vtk"), kFactor: 0.5 }))
      .rejects.toThrow(SHEET_ROUTE_MESSAGE);
    expect(sheetMessage("r", { supported: false, reason: "x" } as never, 0.5))
      .toMatchObject({ type: "sheetResult", supported: false });
  });

  it("symmetry: planes mapped (eigenvalue dropped); mesh route refused", async () => {
    const { base, posts } = fakeOcctPanelDeps({
      computeSymmetry: async () => ({
        supported: true, warnings: [], volumeMm3: 12, centreOfMass: [1, 2, 3],
        planes: [{ normal: [1, 0, 0], point: [0, 0, 0], commonRatio: 0.99, eigenvalueMm5: 42 }],
      }),
    });
    await runSymmetry(base as never, { requestId: "r1", route: routeFile("/m/case.stp") });
    const msg = posts[1] as never as { planes: Array<Record<string, unknown>>; volumeMm3: number };
    expect(msg.volumeMm3).toBe(12);
    expect(msg.planes).toEqual([{ normal: [1, 0, 0], point: [0, 0, 0], commonRatio: 0.99 }]);

    await expect(runSymmetry(base as never, { requestId: "r1", route: routeFile("/m/case.vtk") }))
      .rejects.toThrow(SYMMETRY_ROUTE_MESSAGE);
    expect(symmetryMessage("r", { supported: false, reason: "x", warnings: [] } as never))
      .toMatchObject({ type: "symmetryResult", supported: false, reason: "x" });
  });

  it("printability: occt, STL and 3MF sources, up carried in the post", async () => {
    const seen: { source?: unknown; options?: { overlayUp?: string; process?: unknown } } = {};
    const { base, posts } = fakeOcctPanelDeps({
      processLibrary: async () => ({ processes: {}, plates: {} }),
      checkPrintability: async (source: unknown, options: { overlayUp?: string }) => {
        seen.source = source; seen.options = options;
        return { report: { ok: 1 }, overlay: { positions: new Float32Array([0]), values: new Float32Array([1]) } };
      },
    });
    await runPrintability(base as never, { requestId: "r1", route: routeFile("/m/case.stp"), up: "+Z" as never });
    expect(seen.source).toMatchObject({ kind: "brep", format: "step" });
    expect(seen.options?.overlayUp).toBe("+Z");
    expect(posts.map((p) => p.type)).toEqual(["status", "printabilityResult"]);
    expect((posts[1] as never as { up: string }).up).toBe("+Z");

    await runPrintability(base as never, {
      requestId: "r1", route: routeFile("/m/case.vtk"), stl: Buffer.from("STL").toString("base64"), up: "-Y" as never,
    });
    expect(seen.source).toEqual({ kind: "stl", bytes: Buffer.from("STL") });

    await runPrintability(base as never, {
      requestId: "r1", route: routeFile("/m/case.3mf"), stl: Buffer.from("3MF").toString("base64"), up: "+Z" as never,
    });
    expect(seen.source).toEqual({ kind: "stl", bytes: Buffer.from("3MF") });

    expect(printabilityMessage("r", { report: {}, overlay: { positions: new Float32Array(), values: new Float32Array() } } as never, "+X" as never))
      .toMatchObject({ type: "printabilityResult", up: "+X" });
  });
});

describe("runSketchSolve", () => {
  const result = (over: Record<string, unknown> = {}) => ({
    supported: true,
    ops: [{ op: "addBox" }],
    report: { status: 0, conflicts: [], fullyConstrained: true },
    skipped: [],
    ...over,
  } as never);

  function fakeSketchDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; text?: string }> = [];
    const sketchStates: Array<string | undefined> = [];
    const base = {
      solveSketch: async () => { events.push("solve"); return result(); },
      rememberReport: () => { events.push("remember"); },
      persistCleanSolve: async () => { events.push("persist"); },
      describeConstraint: (i: number) => `constraint-${i}`,
      isCurrent: () => true,
      postSketchState: (m?: string) => { sketchStates.push(m); },
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, events, posts, sketchStates };
  }

  it("cleanliness predicate: supported + status 0/1 + no conflicts", () => {
    expect(sketchSolveClean(result())).toBe(true);
    expect(sketchSolveClean(result({ supported: false }))).toBe(false);
    expect(sketchSolveClean(result({ report: { status: 2, conflicts: [], fullyConstrained: false } }))).toBe(false);
    expect(sketchSolveClean(result({ report: { status: 1, conflicts: [], fullyConstrained: false } }))).toBe(true);
    expect(sketchSolveClean(result({ report: { status: 0, conflicts: [1], fullyConstrained: false } }))).toBe(false);
    expect(sketchSolvedText(true)).toContain("fully constrained");
    expect(sketchSolvedText(false)).toContain("under-constrained");
    expect(sketchConflictText([0, 2], (i) => `c${i}`))
      .toBe("Sketch NOT solved — conflicting constraint(s): 0 (c0), 2 (c2). Numbers unchanged.");
  });

  it("clean solve persists and posts; conflicted solve posts state + conflict line, numbers untouched", async () => {
    const clean = fakeSketchDeps();
    await runSketchSolve(clean.base as never);
    expect(clean.events).toEqual(["solve", "remember", "persist"]);
    expect(clean.posts[0].text).toContain("fully constrained");

    const conflicted = fakeSketchDeps({
      solveSketch: async () => result({ report: { status: 0, conflicts: [1], fullyConstrained: false } }),
    });
    await runSketchSolve(conflicted.base as never);
    expect(conflicted.events).toEqual(["remember"]); // override bypasses the event push
    expect(conflicted.sketchStates).toEqual([undefined]);
    expect(conflicted.posts[0].text).toContain("conflicting constraint(s): 1 (constraint-1)");

    const unsupported = fakeSketchDeps({
      solveSketch: async () => result({ supported: false, reason: "no solver", report: { status: 0, conflicts: [], fullyConstrained: false } }),
    });
    await runSketchSolve(unsupported.base as never);
    expect(unsupported.sketchStates).toEqual(["no solver"]);
    expect(unsupported.posts).toEqual([]);
  });

  it("stale epoch after the solve remembers and posts nothing", async () => {
    const stale = fakeSketchDeps({ isCurrent: () => false });
    await runSketchSolve(stale.base as never);
    expect(stale.events).toEqual(["solve"]);
    expect(stale.posts).toEqual([]);
  });
});

describe("promote to B-rep + robust repair", () => {
  function fakePromoteDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const errors: string[] = [];
    const base = {
      pickFormat: async () => { events.push("pickFormat"); return { format: "step" } as never; },
      pickUnit: async () => { events.push("pickUnit"); return "mm" as never; },
      promptSaveAndWrite: async (ext: string, _label: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/promoted.${ext}`);
        return `/out/promoted.${ext}`;
      },
      readSource: async () => { events.push("read"); return Buffer.from("STL"); },
      gltfBuffers: async () => { events.push("gltf"); return undefined; },
      promote: async (_b: unknown, _sf: unknown, _tf: unknown, _u: unknown, _e: unknown, options?: unknown) => {
        events.push(`promote:${options ? "merge" : "plain"}`);
        return { bytes: Buffer.from("BREP") };
      },
      repair: async () => { events.push("repair"); return { stlBytes: Buffer.from("FIXED") }; },
      postError: (m: string) => { errors.push(m); },
      ...over,
    };
    return { base, events, errors };
  }

  it("promote: refusal by name on occt routes; plain promote passes no options, merge passes cad's", async () => {
    const refused = fakePromoteDeps();
    await runPromoteToBrep(refused.base as never, { route: routeFile("/m/case.step")! });
    expect(refused.errors).toHaveLength(1);
    expect(refused.events).toEqual([]);

    const plain = fakePromoteDeps();
    await runPromoteToBrep(plain.base as never, { route: routeFile("/m/case.stl")! });
    expect(plain.events).toEqual(["pickFormat", "pickUnit", "prompt:step", "read", "gltf", "promote:plain"]);

    const merged = fakePromoteDeps();
    await runPromoteToBrep(merged.base as never, { route: routeFile("/m/case.stl")!, mergeFacets: true });
    expect(merged.events).toContain("promote:merge");

    const declined = fakePromoteDeps({ pickFormat: async () => undefined });
    await runPromoteToBrep(declined.base as never, { route: routeFile("/m/case.stl")! });
    expect(declined.events).toEqual([]);
  });

  it("repair: comparable-mesh refusal by name; otherwise writes the repaired STL", async () => {
    const refused = fakePromoteDeps();
    await runRepairMesh(refused.base as never, { route: routeFile("/m/case.step")! });
    expect(refused.errors[0]).toContain("Repair (robust)");

    const ok = fakePromoteDeps();
    await runRepairMesh(ok.base as never, { route: routeFile("/m/case.stl")! });
    expect(ok.events).toEqual(["prompt:stl", "read", "gltf", "repair"]);
    expect(ok.errors).toEqual([]);
  });
});

describe("surface tools + fit to CAD", () => {
  function fakeSurfaceDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const posts: Array<{ type: string; message?: string; cancelled?: boolean; tool?: string; written?: string }> = [];
    const base = {
      readFile: async (p: string) => { events.push(`read:${p}`); return Buffer.from("BYTES"); },
      pickMeshFile: async () => { events.push("pickMesh"); return "/meshes/skin.vtk"; },
      showSaveDialog: async (a: { defaultPath: string }) => { events.push(`save:${a.defaultPath}`); return "/out/result.vtu"; },
      projectMeshToCad: async (_m: unknown, _mf: unknown, _c: unknown, _cf: unknown, ext: string, options: { maxDistance?: number }) => {
        events.push(`project:${ext}:${options.maxDistance ?? 0}`);
        return { outputBytes: Buffer.from("OUT"), report: { warnings: ["pw"] } };
      },
      growPrismLayers: async (_s: unknown, ext: string) => {
        events.push(`prism:${ext}`);
        return { outputBytes: Buffer.from("OUT"), report: { warnings: [] }, numSurfaceTriangles: 7 };
      },
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, events, posts };
  }

  const stArgs = { requestId: "r1", modelPath: "/models/case.step", route: routeFile("/models/case.step")! };

  it("project: pick → save → kernel → write → result with rows", async () => {
    const { base, events, posts } = fakeSurfaceDeps();
    await runSurfaceTool(base as never, { ...stArgs, tool: "projectToCad", maxDistance: 2.5 });
    expect(events).toContain("pickMesh");
    expect(events.some((e) => e.startsWith("save:/models/case-projected.vtu"))).toBe(true);
    expect(events).toContain("project:.vtu:2.5");
    expect(posts[0]).toMatchObject({ type: "surfaceToolResult", tool: "projectToCad", written: "/out/result.vtu" });
  });

  it("project: cancelled picks post cancelled errors; non-mesh pick refuses", async () => {
    const noPick = fakeSurfaceDeps({ pickMeshFile: async () => undefined });
    await runSurfaceTool(noPick.base as never, { ...stArgs, tool: "projectToCad", maxDistance: 0 });
    expect(noPick.posts[0]).toMatchObject({ type: "surfaceToolError", message: SURFACE_TOOL_CANCELLED_MESSAGE, cancelled: true });

    const notMesh = fakeSurfaceDeps({ pickMeshFile: async () => "/meshes/notes.txt" });
    await runSurfaceTool(notMesh.base as never, { ...stArgs, tool: "projectToCad", maxDistance: 0 });
    expect(notMesh.posts[0]).toMatchObject({ message: SURFACE_TOOL_NOT_MESH_MESSAGE });

    const noSave = fakeSurfaceDeps({ showSaveDialog: async () => undefined });
    await runSurfaceTool(noSave.base as never, { ...stArgs, tool: "prismLayers", targetSize: 1, firstHeight: 1, numLayers: 2, growth: 1.2, reverse: false });
    expect(noSave.posts[0]).toMatchObject({ message: SURFACE_TOOL_CANCELLED_MESSAGE, cancelled: true });
  });

  it("prism: save → kernel → write → result; mesh route refuses up front", async () => {
    const { base, events, posts } = fakeSurfaceDeps();
    await runSurfaceTool(base as never, {
      ...stArgs, tool: "prismLayers", targetSize: 1, firstHeight: 1, numLayers: 2, growth: 1.2, reverse: true,
    });
    expect(events).toContain("prism:.vtu");
    expect(posts[0]).toMatchObject({ type: "surfaceToolResult", tool: "prismLayers" });

    const meshRoute = fakeSurfaceDeps();
    await runSurfaceTool(meshRoute.base as never, {
      requestId: "r1", tool: "prismLayers", modelPath: "/m/case.vtk", route: routeFile("/m/case.vtk")!,
      targetSize: 1, firstHeight: 1, numLayers: 2, growth: 1.2, reverse: false,
    });
    expect(meshRoute.posts[0].type).toBe("surfaceToolError");
    expect(meshRoute.events).toEqual([]);
  });

  it("fit: refusal by name, dismissed level writes nothing, outcome post carries the report", async () => {
    const events: string[] = [];
    const posts: Array<{ type: string }> = [];
    const errors: string[] = [];
    const base = {
      pickLevel: async () => ({ options: {} } as never),
      showSaveDialog: async (p: string) => { events.push(`save:${p}`); return "/out/case.step"; },
      readSource: async () => Buffer.from("STL"),
      gltfBuffers: async () => undefined,
      fit: async () => ({
        stepBytes: Buffer.from("STEP"),
        report: { valid: true, numFaces: 2, numPlane: 2, numCylinder: 0, numSphere: 0, numCone: 0, numTorus: 0, volumeRatio: 1, maxDeviation: 0.01 },
      }),
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      post: (m: unknown) => { posts.push(m as never); },
      postError: (m: string) => { errors.push(m); },
    };
    await runFitMeshToCad(base as never, { route: routeFile("/m/case.step")!, docPath: "/m/case.step" });
    expect(errors).toHaveLength(1);
    expect(events).toEqual([]);

    await runFitMeshToCad({ ...base, pickLevel: async () => undefined } as never, { route: routeFile("/m/case.stl")!, docPath: "/m/case.stl" });
    expect(events).toEqual([]);

    await runFitMeshToCad(base as never, { route: routeFile("/m/case.stl")!, docPath: "/m/case.stl" });
    expect(events).toEqual(["save:/m/case.step", "write:/out/case.step"]);
    expect(posts).toHaveLength(1);
    expect(posts[0].type).toBe("status");
  });
});

describe("decompose export + save-macro", () => {
  const emission = (ops: unknown[]) => ({ ops, variables: [], warnings: ["emit-warn"] }) as never;

  function fakeDecomposeDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const statuses: string[] = [];
    const errors: string[] = [];
    const base = {
      pickFormat: async () => ({ format: "step" } as never),
      pickUnit: async () => "mm" as never,
      promptSaveAndWrite: async (ext: string, _l: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/x.${ext}`);
        return `/out/x.${ext}`;
      },
      recognizeAndEmit: async () => { events.push("emit"); return emission([{ op: "addBox", center: [0, 0, 0], size: [1, 1, 1] }]); },
      buildPrimitivesFile: async () => { events.push("build"); return { bytes: Buffer.from("BREP"), warnings: ["build-warn"] }; },
      promptName: async () => "recognized-1",
      readLibrary: async () => ({} as Record<string, unknown>),
      writeLibrary: async () => { events.push("writeLib"); },
      refresh: async () => { events.push("refresh"); },
      postStatus: (t: string) => { statuses.push(t); },
      postError: (m: string) => { errors.push(m); },
      ...over,
    };
    return { base, events, statuses, errors };
  }

  it("export: refused off B-rep; zero ops throws the nothing-to-export sentence; warnings post in order", async () => {
    const refused = fakeDecomposeDeps();
    await runDecomposeExport(refused.base as never, { route: routeFile("/m/case.stl")! });
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors[0]).toContain("B-rep");

    const empty = fakeDecomposeDeps({ recognizeAndEmit: async () => emission([]) });
    await expect(runDecomposeExport(empty.base as never, { route: routeFile("/m/case.step")! }))
      .rejects.toThrow(DECOMPOSE_NO_PRIMITIVES_EXPORT_MESSAGE);

    const ok = fakeDecomposeDeps();
    await runDecomposeExport(ok.base as never, { route: routeFile("/m/case.step")! });
    expect(ok.events).toEqual(["prompt:step", "emit", "build"]);
    expect(ok.statuses).toEqual(["emit-warn", "build-warn"]);
  });

  it("save-macro: zero ops refuses before prompting; dry-compile probe gates the library write", async () => {
    let prompts = 0;
    const empty = fakeDecomposeDeps({
      recognizeAndEmit: async () => emission([]),
      promptName: async () => { prompts++; return "x"; },
    });
    await expect(runDecomposeSaveMacro(empty.base as never, { route: routeFile("/m/case.step")! }))
      .rejects.toThrow(DECOMPOSE_NO_PRIMITIVES_SAVE_MESSAGE);
    expect(prompts).toBe(0);

    const broken = fakeDecomposeDeps({
      recognizeAndEmit: async () => emission([{ op: "addBox" }]), // missing center/size: dry-compile rejects
    });
    await expect(runDecomposeSaveMacro(broken.base as never, { route: routeFile("/m/case.step")! }))
      .rejects.toThrow('Refusing to save "recognized-1": the emitted script compiled to no ops.');

    const ok = fakeDecomposeDeps();
    await runDecomposeSaveMacro(ok.base as never, { route: routeFile("/m/case.step")! });
    expect(ok.events).toEqual(["emit", "writeLib", "refresh"]);
    expect(ok.statuses).toEqual(['Saved macro "recognized-1".']);
  });
});

describe("runExportSilhouette", () => {
  function fakeSilhouetteDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const statuses: string[] = [];
    const errors: string[] = [];
    const seen: { source?: unknown; options?: { title?: string; format?: string; hiddenLines?: boolean } } = {};
    const base = {
      pickView: async () => { events.push("pickView"); return { direction: [0, 0, 1], up: [0, 1, 0], label: "Front" } as never; },
      pickLayersFilter: async () => { events.push("layers"); return undefined; },
      pickUnit: async () => { events.push("unit"); return "mm"; },
      promptSaveAndWrite: async (ext: string, _l: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/x.${ext}`);
        return `/out/x.${ext}`;
      },
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      gltfBuffers: async () => undefined,
      exportSilhouette: async (source: unknown, options: { title?: string; format?: string; hiddenLines?: boolean }) => {
        seen.source = source; seen.options = options;
        events.push("export");
        return options.format === "dxf" ? { svg: "SVG", dxf: "DXF", warnings: ["export-warn"] } : { svg: "SVG", warnings: [] };
      },
      annotations: () => [],
      postStatus: (t: string) => { statuses.push(t); },
      postError: (m: string) => { errors.push(m); },
      ...over,
    };
    return { base, events, statuses, errors, seen };
  }

  it("occt flow: view → layers → unit → prompt → export with titled brep source", async () => {
    const { base, events, statuses, seen } = fakeSilhouetteDeps();
    await runExportSilhouette(base as never, { docPath: "/m/case.stp", route: routeFile("/m/case.stp")!, format: "svg", hiddenLines: true });
    expect(events).toEqual(["pickView", "layers", "unit", "prompt:svg", "export"]);
    expect(seen.source).toMatchObject({ kind: "brep", format: "step" });
    expect(seen.options).toMatchObject({ title: "case.stp — Front", format: "svg", hiddenLines: true });
    expect(statuses).toEqual(["scad-warn"]);
    expect(silhouetteTitleOf("/a/b.stp", "ISO")).toBe("b.stp — ISO");
  });

  it("dismissed view pick and refused layer filter both write nothing", async () => {
    const noView = fakeSilhouetteDeps({ pickView: async () => undefined });
    await runExportSilhouette(noView.base as never, { docPath: "/m/case.stp", route: routeFile("/m/case.stp")!, format: "svg", hiddenLines: false });
    expect(noView.events).toEqual([]);

    const noLayers = fakeSilhouetteDeps({ pickLayersFilter: async () => null });
    await runExportSilhouette(noLayers.base as never, { docPath: "/m/case.stp", route: routeFile("/m/case.stp")!, format: "dxf", hiddenLines: false });
    expect(noLayers.events).toEqual(["pickView"]);
  });

  it("mesh route uses the stl source kind; refusal posts the error sentence", async () => {
    const mesh = fakeSilhouetteDeps();
    await runExportSilhouette(mesh.base as never, { docPath: "/m/case.stl", route: routeFile("/m/case.stl")!, format: "dxf", hiddenLines: false });
    expect(mesh.seen.source).toMatchObject({ kind: "stl" });

    const refused = fakeSilhouetteDeps();
    await runExportSilhouette(refused.base as never, { docPath: "/m/case.3mf", route: routeFile("/m/case.3mf")!, format: "svg", hiddenLines: false });
    expect(refused.errors).toHaveLength(1);
    expect(refused.events).toEqual([]);
  });
});

describe("compareSourceOf + runExportSheet", () => {
  it("compareSourceOf picks brep/gltf/mesh kinds", () => {
    const bytes = Buffer.from("S");
    expect(compareSourceOf(routeFile("/m/case.stp")!, bytes, "step", [])).toMatchObject({ kind: "brep", format: "step" });
    expect(compareSourceOf(routeFile("/m/case.gltf")!, bytes, "gltf", [], undefined)).toMatchObject({ kind: "gltf" });
    expect(compareSourceOf(routeFile("/m/case.stl")!, bytes, "stl", [])).toMatchObject({ kind: "stl" });
  });

  function fakeSheetDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const statuses: string[] = [];
    const errors: string[] = [];
    const seen: { options?: { sections?: unknown; layerFilter?: unknown; holeCallouts?: boolean; date?: string } } = {};
    const base = {
      pickFormat: async () => { events.push("format"); return { format: "svg" as never }; },
      pickPaper: async () => { events.push("paper"); return { paper: "a3" } as never; },
      pickSectionChoice: async () => { events.push("sectionChoice"); return { section: false }; },
      pickSectionParent: async () => { events.push("parent"); return { view: "front" as never }; },
      pickSectionAxis: async () => { events.push("axis"); return { normal: [-4, 0, 0] as [number, number, number] }; },
      promptOffset: async () => { events.push("offset"); return "0"; },
      promptLabel: async () => { events.push("label"); return "A"; },
      pickLayersFilter: async () => { events.push("layers"); return undefined; },
      pickHoleCallouts: async () => { events.push("holes"); return { holeCallouts: true }; },
      promptSaveAndWrite: async (ext: string, _l: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/x.${ext}`);
        return `/out/x.${ext}`;
      },
      readOcctSource: async (warnings: string[]) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      gltfBuffers: async () => undefined,
      exportDrawingSheet: async (_s: unknown, options: { sections?: unknown; layerFilter?: unknown; holeCallouts?: boolean; date?: string }) => {
        seen.options = options;
        events.push("export");
        return { content: "SHEET", warnings: ["sheet-warn"], views: [1], scaleLabel: "1:1" };
      },
      annotations: () => [],
      today: () => "2026-12-15",
      postStatus: (t: string) => { statuses.push(t); },
      postError: (m: string) => { errors.push(m); },
      ...over,
    };
    return { base, events, statuses, errors, seen };
  }

  const sheetArgs = () => ({ modelPath: "/m/case.stp", route: routeFile("/m/case.stp")! });

  it("plain sheet: format → paper → no section → layers → holes → export with today's date", async () => {
    const { base, events, statuses, seen } = fakeSheetDeps();
    await runExportSheet(base as never, sheetArgs());
    expect(events).toEqual(["format", "paper", "sectionChoice", "layers", "holes", "prompt:svg", "export"]);
    expect(seen.options?.date).toBe("2026-12-15");
    expect(seen.options?.holeCallouts).toBe(true);
    expect(statuses).toContain("scad-warn");
    expect(statuses).toContain("sheet-warn");
  });

  it("section path: skips the layer pick, posts the cannot-combine note, sections reach the kernel", async () => {
    const { base, events, statuses, seen } = fakeSheetDeps({
      pickSectionChoice: async () => ({ section: true }),
    });
    await runExportSheet(base as never, sheetArgs());
    expect(events).not.toContain("layers");
    expect(statuses).toContain(SHEET_SECTION_LAYER_NOTE);
    expect(seen.options?.sections).toHaveLength(1);
  });

  it("dismissed picks write nothing; bad offset refuses with the core sentence", async () => {
    const noPaper = fakeSheetDeps({ pickPaper: async () => undefined });
    await runExportSheet(noPaper.base as never, sheetArgs());
    expect(noPaper.events).toEqual(["format"]);

    const badOffset = fakeSheetDeps({
      pickSectionChoice: async () => ({ section: true }),
      promptOffset: async () => "abc",
    });
    await runExportSheet(badOffset.base as never, sheetArgs());
    expect(badOffset.errors).toHaveLength(1);
    expect(badOffset.events).not.toContain("export");
  });
});

describe("export model / blank model / selector heal / preprocess archives", () => {
  it("helpers keep their sentences and JSON equality", () => {
    expect(blankModelFailedText("boom")).toBe("New blank model failed: boom");
    expect(preprocessSavedText("/o.zip")).toBe("Saved preprocess archive to /o.zip");
    expect(savePreprocessDefaultPath("/m/sub/case.stp")).toBe("/m/sub/case.preprocess.zip");
    expect(loadPreprocessFailedText("boom")).toBe("Load preprocess failed: boom");
    expect(partsEqualByJson([{ a: 1 }], [{ a: 1 }])).toBe(true);
    expect(partsEqualByJson([{ a: 1 }], [{ a: 2 }])).toBe(false);
  });

  it("export model: brep target goes to the kernel; mesh target relays through the view", async () => {
    const events: string[] = [];
    const deps = {
      pickTarget: async () => ({ format: "step" } as never),
      pickUnitFor: async (f: string) => { events.push(`unit:${f}`); return "mm"; },
      promptSaveAndWrite: async (ext: string, _l: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/x.${ext}`);
        return `/out/x.${ext}`;
      },
      readOcctSource: async (w: string[]) => { w.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      exportBRep: async () => { events.push("brep"); return Buffer.from("BREP"); },
      requestMeshFromView: async () => { events.push("view"); return { data: "MESH", binary: false }; },
      postStatus: (t: string) => { events.push(`status:${t}`); },
    };
    await runExportModel(deps as never, { modelPath: "/m/case.stp", route: routeFile("/m/case.stp")! });
    expect(events).toEqual(["unit:step", "prompt:step", "status:scad-warn", "brep"]);

    events.length = 0;
    const meshDeps = { ...deps, pickTarget: async () => ({ format: "stl" } as never) };
    await runExportModel(meshDeps as never, { modelPath: "/m/case.stp", route: routeFile("/m/case.stp")! });
    expect(events).toEqual(["unit:stl", "prompt:stl", "view"]);

    const none = { ...deps, pickTarget: async () => undefined };
    await runExportModel(none as never, { modelPath: "/m/case.stp", route: routeFile("/m/case.stp")! });
    expect(events).toEqual(["unit:stl", "prompt:stl", "view"]); // unchanged

    // XAO and VRML are kernel writers too, and the open file is never the destination.
    for (const format of ["xao", "wrl"]) {
      events.length = 0;
      await runExportModel({ ...deps, pickTarget: async () => ({ format } as never) } as never, { modelPath: "/m/case.xao", route: routeFile("/m/case.xao")! });
      expect(events.at(-1)).toBe("brep");
    }
    events.length = 0;
    await expect(runExportModel({ ...deps, pickTarget: async () => ({ format: "xao" } as never) } as never, { modelPath: "/out/x.xao", route: routeFile("/out/x.xao")! })).rejects.toThrow(EXPORT_OVER_SOURCE_MESSAGE);
    expect(events).not.toContain("brep");
  });

  it("blank model: existing destination refuses by name; fresh path builds and opens", async () => {
    const errors: string[] = [];
    const events: string[] = [];
    const base = {
      showSaveDialog: async () => "/models/new.brep",
      defaultPath: () => "/models/new.brep",
      exists: async () => true,
      buildEmpty: async () => Buffer.from("EMPTY"),
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      allowRootDir: (d: string) => { events.push(`root:${d}`); },
      onOpenRequest: (p: string) => { events.push(`open:${p}`); },
      postStatus: (t: string) => { events.push(`status:${t}`); },
      postError: (m: string) => { errors.push(m); },
    };
    await runNewBlankModel(base as never);
    expect(errors).toHaveLength(1);
    expect(events).toEqual([]);

    await runNewBlankModel({ ...base, exists: async () => false } as never);
    expect(events).toEqual(["write:/models/new.brep", "root:/models", `status:${BLANK_MODEL_CREATED_MESSAGE}`, "open:/models/new.brep"]);
  });

  it("heal selectors: persists only on value change; stale epoch drops quietly", async () => {
    const events: string[] = [];
    const errors: string[] = [];
    const deps = {
      readOcctSource: async (w: string[]) => { w.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      tailOps: () => [],
      resolveSelectors: async () => ({ parts: [{ name: "P", surfaces: ["face-1"] }], warnings: ["heal-warn"] }),
      currentParts: () => [{ name: "P", surfaces: ["old"] }],
      applyHealedParts: async () => { events.push("apply"); },
      isCurrent: () => true,
      postStatus: (t: string) => { events.push(`status:${t}`); },
      postError: (m: string) => { errors.push(m); },
    };
    await runHealPartSelectors(deps as never);
    expect(events).toEqual(["status:scad-warn", "apply", "status:heal-warn"]);

    events.length = 0;
    await runHealPartSelectors({ ...deps, resolveSelectors: async () => ({ parts: [{ name: "P", surfaces: ["old"] }], warnings: [] }) } as never);
    expect(events).toEqual(["status:scad-warn"]);

    events.length = 0;
    await runHealPartSelectors({ ...deps, isCurrent: () => false } as never);
    expect(events).toEqual(["status:scad-warn"]); // warnings posted before the kernel; nothing after
    expect(errors).toEqual([]);
  });

  it("save preprocess: existence-driven members; declined dialog writes nothing", async () => {
    const events: string[] = [];
    const statuses: string[] = [];
    const deps = {
      showSaveDialog: async (p: string) => { events.push(`dialog:${p}`); return "/out/case.preprocess.zip"; },
      readSource: async () => Buffer.from("SRC"),
      readOptionalSidecar: async (key: string) => (key === "parts" ? "PARTS" : undefined),
      writeFile: async (p: string) => { events.push(`write:${p}`); },
      postStatus: (t: string) => { statuses.push(t); },
      postError: () => {},
    };
    await runSavePreprocess(deps as never, { modelPath: "/m/case.stp" });
    expect(events).toEqual(["dialog:/m/case.preprocess.zip", "write:/out/case.preprocess.zip"]);
    expect(statuses).toEqual(["Saved preprocess archive to /out/case.preprocess.zip"]);
  });

  it("load preprocess: mismatched destination extension refuses before writing", async () => {
    const events: string[] = [];
    const errors: string[] = [];
    const contents = {
      manifest: { source: "case.stp" }, source: Buffer.from("SRC"), parts: "PARTS",
    };
    const deps = {
      pickArchive: async () => "/in/case.preprocess.zip",
      readFile: async () => contents,
      showSaveDialog: async () => "/out/restored.stl",
      writeSource: async () => { events.push("writeSource"); },
      allowRootDir: () => {},
      writePartsSidecar: async () => { events.push("parts"); },
      writeLayersSidecar: async () => {},
      writeAnnotationsSidecar: async () => {},
      writeEditsSidecar: async () => {},
      writeMeshOptionsSidecar: async () => {},
      writeScadOverridesSidecar: async () => {},
      onOpenRequest: () => {},
      postError: (m: string) => { errors.push(m); },
    };
    // readFile returns the contents stub; readPreprocessZip is the real parser, so feed a real zip shape is overkill —
    // instead assert the refusal path via a stubbed archive through the real zip builder.
    const { buildPreprocessZip } = await import("../cad/src/preprocessArchive");
    const zip = buildPreprocessZip({ sourceName: "case.stp", source: Buffer.from("SRC"), parts: "PARTS" });
    await runLoadPreprocess({ ...deps, readFile: async () => zip } as never);
    expect(errors).toHaveLength(1);
    expect(events).toEqual([]);
    expect(contents).toBeTruthy();
  });
});

describe("runMeshioOpsSaveFlow", () => {
  function fakeSaveFlow(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const statuses: string[] = [];
    const base = {
      promptSaveAndWrite: async (ext: string, _l: string, getBytes: (p: string) => Promise<Uint8Array>) => {
        events.push(`prompt:${ext}`);
        await getBytes(`/out/x.${ext}`);
        return `/out/x.${ext}`;
      },
      readSource: async () => { events.push("read"); return Buffer.from("SRC"); },
      runOps: async (_b: unknown, format: string, _o: unknown, ext: string) => {
        events.push(`ops:${format}:${ext}`);
        return {
          bytes: Buffer.from("OUT"),
          steps: [{ op: "clean", applied: true, detail: "removed 2" }],
          warnings: ["step-warn"],
        };
      },
      postStatus: (t: string) => { statuses.push(t); },
      ...over,
    };
    return { base, events, statuses };
  }

  it("runs ops, posts step + warning lines, returns the report", async () => {
    const { base, events, statuses } = fakeSaveFlow();
    const report = await runMeshioOpsSaveFlow(base as never, {
      modelPath: "/m/case.vtk", route: routeFile("/m/case.vtk")!, ops: [{ op: "clean" } as never],
    });
    expect(events).toEqual(["prompt:vtk", "read", "ops:vtk:vtk"]);
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toContain("clean");
    expect(statuses[1]).toBe("step-warn");
    expect(report?.steps).toHaveLength(1);
  });

  it("compound GiD names fall back to the bare route extension", async () => {
    const { base, events } = fakeSaveFlow();
    await runMeshioOpsSaveFlow(base as never, {
      modelPath: "/m/case.post.msh", route: routeFile("/m/case.post.msh")!, ops: [{ op: "clean" } as never],
    });
    expect(events[0]).toBe("prompt:gid"); // compound post.msh key → bare route format
  });

  it("dismissed save dialog returns null and never runs the ops", async () => {
    const { base, events } = fakeSaveFlow({
      promptSaveAndWrite: async () => undefined,
    });
    const report = await runMeshioOpsSaveFlow(base as never, {
      modelPath: "/m/case.vtk", route: routeFile("/m/case.vtk")!, ops: [{ op: "clean" } as never],
    });
    expect(report).toBeNull();
    expect(events).toEqual([]);
  });
});

describe("document load pipelines (runHandleBRep / runHandleMeshio)", () => {
  const brepLoad = {
    groups: [{ id: "g1", faces: [{ faceId: "face-0", buffers: { positions: new Float32Array([0]), indices: new Uint32Array([0]) } }] }],
    edges: [], points: [], tree: { id: "root" },
    opOutcomes: [{ op: "addBox", status: "applied" }], opBuckets: [{ op: 0, bucket: "solid" }],
    guideIds: [], sketchEntities: [], queryWarnings: ["qw"], warnings: ["kw"],
    assemblyPending: false, csgColors: [{ name: "c1" }],
  } as never;

  function fakeBrepDeps(over: Record<string, unknown> = {}) {
    const posts: Array<{ type: string; text?: string }> = [];
    const events: string[] = [];
    const base = {
      readOcctSource: async (w: string[]) => { w.push("scad-warn"); return { bytes: Buffer.from("STEP"), format: "step" }; },
      loadBRep: async () => { events.push("load"); return brepLoad; },
      bakedThrough: () => 0,
      bakedPrefixKinds: () => [],
      rememberOpOutcomes: () => { events.push("remember"); },
      resolveAssemblyTree: async () => null,
      stepColourGate: () => ({ readEnabled: false, wanted: true, bakedThisSession: false }),
      readStepFaceColours: async () => { events.push("colours"); return { colours: [{ faceId: "face-0" }] }; },
      readStepPmiFacts: async () => { events.push("pmi"); return { dims: [] }; },
      partsSidecarEmpty: async () => true,
      readStepLayerFacts: async () => { events.push("layers"); return { layers: [] }; },
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
      ...over,
    };
    return { base, posts, events };
  }

  it("brep: status → warnings → geometry → tree → colour clear; facts returned", async () => {
    const { base, posts, events } = fakeBrepDeps();
    const facts = await runHandleBRep(base as never, { format: "step", ops: [] });
    expect(facts?.csgColors).toEqual([{ name: "c1" }]);
    expect(facts?.stepLayerFacts).toEqual({ layers: [] });
    expect(posts.map((p) => p.type)).toEqual(["status", "status", "status", "status", "status", "geometry", "tree", "faceColours", "stepPmi"]);
    expect(posts[0].text).toContain("Loading STEP");
    expect(events).toContain("remember");
    expect(events).toContain("layers");
  });

  it("brep: stale epoch after tessellation posts nothing more and returns undefined", async () => {
    const { base, posts } = fakeBrepDeps({ isCurrent: () => false });
    const facts = await runHandleBRep(base as never, { format: "step", ops: [] });
    expect(facts).toBeUndefined();
    expect(posts.map((p) => p.type)).toEqual(["status", "status"]);
  });

  it("brep: kernel failure posts the prefixed error once", async () => {
    const { base, posts } = fakeBrepDeps({
      loadBRep: async () => { throw new Error("OCCT died"); },
    });
    const facts = await runHandleBRep(base as never, { format: "iges", ops: [] });
    expect(facts).toBeUndefined();
    const err = posts.find((p) => p.type === "error") as never as { message: string };
    expect(err.message).toBe("IGES error: OCCT died");
  });

  it("meshio: boundary post + parts return; regions auto-create and persist when sidecar empty", async () => {
    const posts: Array<{ type: string; text?: string }> = [];
    const events: string[] = [];
    const deps = {
      readSourceFile: async () => Buffer.from("VTK"),
      convertBoundary: async () => ({ stlBytes: Buffer.from("STL"), regions: { regionNames: ["A"], triangleRegion: new Int32Array([0, 0, 0]) } }),
      readMetadata: async () => ({ regions: [], pointDataNames: [], cellDataNames: [], fieldDataNames: [] }),
      readProvenance: async () => ({ lines: ["src: unit test"] }),
      readExistingParts: async () => [],
      buildParts: async () => [{ name: "A" }],
      writeParts: async () => { events.push("persist"); },
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
    };
    const parts = await runHandleMeshio(deps as never, { format: "vtk" as never });
    expect(parts).toEqual([{ name: "A" }]);
    expect(events).toEqual(["persist"]);
    expect(posts.map((p) => p.type)).toEqual(["status", "loadMeshBytes", "status", "parts"]);
    expect(posts[2].text).toContain("Provenance:");

    const stale = { ...deps, readExistingParts: async () => [{ name: "keep" }], isCurrent: () => false };
    const staleParts = await runHandleMeshio(stale as never, { format: "vtk" as never });
    expect(staleParts).toEqual([]);
  });

  it("brep: mid-surface facts re-base by bakedThrough and the latest tail fact is returned", async () => {
    const fact = { op: 0, groups: [{ thicknessMm: 2, faces: ["face-0"] }], faceThickness: { "face-0": 2 } };
    const { base, posts } = fakeBrepDeps({
      bakedThrough: () => 3,
      bakedPrefixKinds: () => ["addBox", "addBox", "addBox"],
      loadBRep: async () => ({ ...(brepLoad as object), midSurfaceFacts: [fact] }),
    });
    const facts = await runHandleBRep(base as never, { format: "step", ops: [{ op: "midSurface" }] as never });
    expect(facts?.midSurfaceFact).toEqual(fact);
    const geometry = posts.find((p) => p.type === "geometry") as never as { midSurfaceFacts?: Array<{ op: number }> };
    expect(geometry.midSurfaceFacts).toEqual([{ ...fact, op: 3 }]);
  });
});

describe("load dispatch + Parts auto-create + rebind", () => {
  it("runLoadModel dispatches three/meshio/brep routes", async () => {
    const events: string[] = [];
    const deps = {
      postLoadUrl: (p: string, f: string) => { events.push(`url:${p}:${f}`); },
      handleMeshio: async (f: string) => { events.push(`meshio:${f}`); return [{ name: "P" }]; },
      setCurrentParts: (parts: unknown[]) => { events.push(`setParts:${parts.length}`); },
      handleBRep: async () => { events.push("brep"); return { csgColors: [{ name: "c" }], stepLayerFacts: null }; },
      planeResolvedTailOps: () => { events.push("tail"); return []; },
      autoCreateCsg: async (g: unknown) => { events.push(`csg:${JSON.stringify(g)}`); },
      autoCreateStepLayer: async () => { events.push("layers"); },
      autoCreateMidSurface: async (f: unknown) => { events.push(`mid:${f ? "fact" : "none"}`); },
    };
    runLoadModel(deps as never, { route: routeFile("/m/case.3mf")!, docPath: "/m/case.3mf" });
    expect(events).toEqual(["url:/m/case.3mf:3mf"]);

    events.length = 0;
    runLoadModel(deps as never, { route: routeFile("/m/case.vtk")!, docPath: "/m/case.vtk" });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["meshio:vtk", "setParts:1"]);

    events.length = 0;
    runLoadModel(deps as never, { route: routeFile("/m/case.stp")!, docPath: "/m/case.stp", autoFit: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["tail", "brep", 'csg:[{"name":"c"}]', "layers", "mid:none"]);
  });

  it("auto-create mid-surface: creates thicknessMm Parts only when Parts are empty", async () => {
    const applied: Array<Array<{ name: string; thicknessMm?: number; surfaces: string[] }>> = [];
    const statuses: string[] = [];
    const base = {
      tailLength: () => 0,
      currentPartsCount: () => 0,
      readPartsOnDisk: async () => [],
      applyParts: async (p: unknown) => { applied.push(p as never); },
      postStatus: (t: string) => { statuses.push(t); },
    };
    const fact = { op: 0, groups: [{ thicknessMm: 2, faces: ["face-0"] }], faceThickness: { "face-0": 2 } };
    await runAutoCreateMidSurfaceParts(base as never, { fact });
    expect(applied).toHaveLength(1);
    expect(applied[0][0]).toMatchObject({ name: "Mid-surface 2 mm", thicknessMm: 2, surfaces: ["face-0"] });
    expect(statuses[0]).toContain("mid-surface Part");
    applied.length = 0; statuses.length = 0;
    await runAutoCreateMidSurfaceParts({ ...base, readPartsOnDisk: async () => [{ name: "mine" }] } as never, { fact });
    expect(applied).toEqual([]);
    await runAutoCreateMidSurfaceParts(base as never, { fact: undefined });
    expect(applied).toEqual([]);
  });

  it("auto-create csg: guards (tail non-empty, parts exist on disk) and happy path", async () => {
    const applied: unknown[] = [];
    const statuses: string[] = [];
    const base = {
      tailLength: () => 0,
      currentPartsCount: () => 0,
      readPartsOnDisk: async () => [],
      applyParts: async (p: unknown) => { applied.push(p); },
      postStatus: (t: string) => { statuses.push(t); },
    };
    const groups = [{ color: "#ff0000", solidIds: ["solid-0"] }] as never;
    await runAutoCreateCsgColorParts(base as never, { groups });
    expect(applied).toHaveLength(1);
    expect(statuses).toHaveLength(1);

    applied.length = 0; statuses.length = 0;
    await runAutoCreateCsgColorParts({ ...base, tailLength: () => 2 } as never, { groups });
    expect(applied).toEqual([]);

    await runAutoCreateCsgColorParts(base as never, { groups: undefined });
    expect(applied).toEqual([]);
  });

  it("auto-create step layers: empty report and on-disk parts both skip", async () => {
    const applied: unknown[] = [];
    const base = {
      tailLength: () => 0,
      currentPartsCount: () => 0,
      readPartsOnDisk: async () => [],
      applyParts: async (p: unknown) => { applied.push(p); },
      postStatus: () => {},
    };
    await runAutoCreateStepLayerParts(base as never, { report: { solids: [], faces: [] } as never });
    expect(applied).toEqual([]);
    await runAutoCreateStepLayerParts({ ...base, readPartsOnDisk: async () => [{ name: "x" }] } as never, {
      report: { solids: [{ id: "s" }], faces: [], unmatchedShapes: 0 } as never,
    });
    expect(applied).toEqual([]);
  });

  it("rebind: stats gate, selector pass, per-family persists; no-op tails skip the kernel", async () => {
    expect(rebindStatsChanged({ rebound: 1, dropped: 0 })).toBe(true);
    expect(rebindStatsChanged({ rebound: 0, dropped: 0 })).toBe(false);

    const events: string[] = [];
    const posts: Array<{ type: string }> = [];
    let state = { parts: [{ name: "P" }] as never[], annotations: [] as never[], layers: [] as never[], layersNextId: 3 };
    const deps = {
      readOcctSource: async (w: string[]) => { w.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
      rebind: async () => ({
        parts: [{ name: "P2" }], annotations: [], layers: [],
        stats: { rebound: 1, dropped: 0 }, annotationStats: { rebound: 0, dropped: 0 }, layerStats: { rebound: 0, dropped: 0 },
      }),
      resolveSelectors: async () => ({ parts: [{ name: "P2" }], warnings: ["sel-warn"] }),
      currentState: () => state,
      applyRebind: (change: { parts?: unknown[] }) => { if (change.parts) state = { ...state, parts: change.parts as never[] }; },
      applySelectedParts: (parts: unknown[]) => { state = { ...state, parts: parts as never[] }; },
      writeParts: async () => { events.push("writeParts"); },
      writeAnnotations: async () => { events.push("writeAnnotations"); },
      writeLayers: async () => { events.push("writeLayers"); },
      isCurrent: () => true,
      post: (m: unknown) => { posts.push(m as never); },
    };
    const op = (n: string) => ({ op: n }) as never;
    await runRebindPartsOnChange(deps as never, { previousOps: [op("a")], newOps: [op("b")], bakedThrough: 0 });
    expect(events).toEqual(["writeParts"]);
    expect(posts.map((p) => p.type)).toEqual(["status", "status", "parts"]);

    events.length = 0; posts.length = 0;
    await runRebindPartsOnChange(deps as never, { previousOps: [op("a")], newOps: [op("a")], bakedThrough: 0 });
    expect(events).toEqual([]);
    expect(posts).toEqual([]);
  });
});

describe("partitioned MDPA text", () => {
  it("derives stems (last extension only; .mdpa case-insensitively)", () => {
    expect(baseStemOf(join("models", "case.post.msh"))).toBe("case.post");
    expect(baseStemOf(join("models", "block.stp"))).toBe("block");
    expect(partitionStemOf(join("out", "case.mdpa"))).toBe("case");
    expect(partitionStemOf(join("out", "case.MDPA"))).toBe("case");
    expect(partitionStemOf(join("out", "case.post.mdpa"))).toBe("case.post");
  });

  it("formats the status line from the partition report", () => {
    const report = {
      ranks: 4, method: "sfc", methodUsed: "sfc", seed: 1, volumeCells: 100,
      balanceMaxOverMean: 1.042, emptyRanks: [], interfaceNodes: 37, interfaceFraction: 0.125,
    } as unknown as PartitionReport;
    expect(partitionStatusText(report, "case")).toBe(
      "Exported 4 rank files (case_0.mdpa … case_3.mdpa) and case.partition.json — SFC, balance 1.042, 37 interface nodes (12.5 %).",
    );
  });

  it("pluralizes the overwrite prompt", () => {
    expect(overwriteExistingMessage(["case_0.mdpa"])).toBe("1 existing file would be replaced: case_0.mdpa");
    expect(overwriteExistingMessage(["a.mdpa", "b.mdpa"])).toBe("2 existing files would be replaced: a.mdpa, b.mdpa");
  });
});
