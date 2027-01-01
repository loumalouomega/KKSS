import { exportSimulation } from "../../../problemtypes/cad/storage.js";
/**
 * Pure text/path fix-ups of the CAD meshing-export flows, extracted from
 * cadHost's meshingExport branch (roadmap item 36): companion-file naming
 * and reference rewriting for the geoUnrolled (.xao) and XDMF (.h5)
 * exports, partitioned-MDPA stem/status text, and the overwrite prompt
 * wording. The partition naming/manifest/warnings themselves stay cad's
 * (mdpaPartition.ts); only the KKSS-side assembly lives here.
 */
import * as path from "node:path";
import { partitionManifestJson, partitionManifestName, partitionWarnings, PARTITION_LAYOUT_NOTE, rankFileName, type PartitionReport } from "../../../cad/src/mdpaPartition";
import { meshExportFormat, constraintExportWarning } from "../../../cad/src/meshExportFormats";
import { encodeBuffer, type HostToWebview, type Layer, type SketchOpEntities } from "../../../cad/src/protocol";
import type { BRepResult } from "../../../cad/src/occtService";
import { validateEditOp, type EditOp, type OpOutcome } from "../../../cad/src/editOps";
import { resolvePlaneRefs } from "../../../cad/src/planeRefs";
import type { ConstructionPlane } from "../../../cad/src/protocol";
import type { MidSurfaceOpFact } from "../../../cad/src/midSurface";
import { mergeScriptLibraries } from "../../../cad/src/starterMacros";
import { mergeScriptOverrides, type ScriptLibrary, type ScriptLibraryEntry } from "../../../cad/src/scriptLibrary";
import { compileParametricScript } from "../../../cad/src/parametricScript";
import { evaluateVariables, type ParamVariable } from "../../../cad/src/editVariables";
import { effectivePresetOptions, mergePresetLibraries, type MeshPreset, type MeshPresetLibrary } from "../../../cad/src/meshPresets";
import type { DeviationReference, MeshDeviationResult } from "../../../cad/src/meshDeviationHost";
import type { FlowVolumeOptions, FlowVolumeResult } from "../../../cad/src/flowVolume";
import type {
  BucketSelectorResult, EntityFacts, ExactMeasureKind, ExactMeasureResult, InterferenceAllOptions, InterferenceAllSummary, InterferencePairResult, InterferenceResult,
  SelectEntitiesOptions, SelectEntitiesResult, SynthesizeResult,
} from "../../../cad/src/entityFacts";
import type { SelectorQuery } from "../../../cad/src/selectorQuery";
import type { SelectorSynthesizeResultEntry } from "../../../cad/src/protocol";
import {
  AUTO_DECIMATE_TARGET_TRIANGLES, decimatedInfo, describeMeshioFieldFailure, isHealableSizeError, isMeshioFieldFailure, stlBytesForHeal,
  type MeshioFieldFailure, type MeshioFieldValues,
} from "../../../cad/src/meshioService";
import type { MassProperties } from "../../../cad/src/massProperties";
import type { MeshHealthReport } from "../../../cad/src/meshHeal";
import type { CoarsenStlResult } from "../../../cad/src/mmgCoarsen";
import type { GltfExternalBuffers } from "../../../cad/src/gltfParser";
import type { MeshRegionFit } from "../../../cad/src/meshRegionFit";
import { validateMeshioOpSpec, type MeshioOpSpec } from "../../../cad/src/meshioOps";
import type {
  DownloadedPart, PartSearchResult, ServiceResult, StandardPart,
} from "../../../cad/src/stepPartsService";

/** The mesh-operations report the host's save flow hands back. */
export interface MeshioOpsStepReport {
  steps: Array<{ op: string; applied: boolean; detail: string }>;
  warnings: string[];
}
import type { BomRow } from "../../../cad/src/bomExport";
import type { HoleTableRow } from "../../../cad/src/holeTable";
import type { PrimitiveReport } from "../../../cad/src/primitiveReport";
import type { PrimitiveEmission } from "../../../cad/src/primitiveEmit";
import type { DrawingSheetResult, SvgSilhouetteOptions, SvgSilhouetteResult } from "../../../cad/src/svgSilhouetteHost";
import type { BrepHealthReport } from "../../../cad/src/brepHealthReport";
import type { PassageAnalysisResult } from "../../../cad/src/passageAnalysisHost";
import { SIZE_MAX_SENTINEL } from "../../../cad/src/meshOptions";
import type { QualityGateResult } from "../../../cad/src/meshQualityGate";
import type { OpBucket } from "../../../cad/src/opBuckets";
import { SWEEP_NOTE, sweepOutputName, type MeshSweepOutcome } from "../../../cad/src/meshSweep";
import { DISPLAY_UNITS, UNIT_LABELS, type DisplayUnit } from "../../../cad/src/lengthUnits";
import type { remeshMesh, MeshioCompanion, MeshioMetadataSummary, MeshioRegionAssignment } from "../../../cad/src/meshioService";
import { remeshedParts } from "../../../cad/src/mmgParts";
import type { MmgOptions } from "../../../cad/src/mmgOptions";
import { formatPmiDimension, type XcafPmiReport } from "../../../cad/src/xcafPmi";
import { FIT_TO_CAD_LEVELS, type FitToCadLevel } from "../../../cad/src/fitToCadLevels";
import type { FitMeshToCadReport } from "../../../cad/src/meshFitCad";
import { mdpaConstraintSummary, type MdpaConstraintLinks } from "../../../cad/src/mdpaConstraints";
import { exportTargetsFor, isBRepExportTarget, EXPORT_EXTENSION, EXPORT_LABEL, type BRepExportFormat } from "../../../cad/src/exportTargets";
import { COMPARABLE_MESH_FORMATS, DISPLAY_ONLY_MESH_FORMATS, displayOnlyMeshMessage, matchExtension, routeFile, type CadFormat, type FileRoute, type MeshParseFormat } from "../../../cad/src/fileRouter";
import { buildPreprocessZip, readPreprocessZip } from "../../../cad/src/preprocessArchive";
import type { CheckDraftOptions, DraftResult } from "../../../cad/src/draftAnalysisHost";
import type { CompareSource } from "../../../cad/src/modelDiffHost";
import type { CurvatureResult } from "../../../cad/src/curvature";
import type { SheetUnfoldResult } from "../../../cad/src/sheetMetal";
import type { SymmetryResult } from "../../../cad/src/massProperties";
import type { CheckPrintabilityOptions, PrintabilityResult } from "../../../cad/src/printabilityHost";
import type { Axis, BuildPlate } from "../../../cad/src/printability";
import { resolvePlate, resolveProcess, type ProcessLimitsLibrary } from "../../../cad/src/processLimits";
import type { SketchSolveResult } from "../../../cad/src/sketchSolver";
import { SVG_VIEWS } from "../../../cad/src/svgSilhouette";
import type { DrawingSheetOptions, DrawingSheetView } from "../../../cad/src/svgSilhouetteHost";
import type { DimensionSource } from "../../../cad/src/svgSilhouette";
import type { PaperSize } from "../../../cad/src/drawingSheet";
import type { LayerDrawSubset } from "../../../cad/src/layersSidecar";
import type { SectionSpec } from "../../../cad/src/drawingSection";
import { BREP_FORMATS } from "./cadConfigState";

type RemeshOutcome = Awaited<ReturnType<typeof remeshMesh>>;
import type { MeshGenerationInput, MeshResult } from "../../../cad/src/gmshService";
import type { cadCompute } from "../cadComputeClient";
import type { MeshOptions } from "../../../cad/src/meshOptions";
import type { Part } from "../../../cad/src/protocol";

/**
 * The export-unit quick-pick choices: every display unit, with `mm`
 * labelled as the native (unconverted) default. Declining the pick falls
 * back to `mm` in the caller, never cancels the export.
 */
export function exportUnitChoices(): Array<{ unit: DisplayUnit; label: string }> {
  return DISPLAY_UNITS.map((unit) => ({
    unit,
    label: unit === "mm" ? "Native (mm) — no conversion" : UNIT_LABELS[unit],
  }));
}

/** Default save path for a promptSaveAndWrite export: `<stem>.<ext>` beside the model, never the model itself. */
export function exportDefaultPathOf(modelPath: string, ext: string): string {
  const beside = path.join(path.dirname(modelPath), `${baseStemOf(modelPath)}.${ext}`);
  return beside === modelPath ? path.join(path.dirname(modelPath), `${baseStemOf(modelPath)}-export.${ext}`) : beside;
}

/** The `.xao` companion written beside a geoUnrolled save path. */
export function xaoCompanionName(savePath: string): string {
  return `${path.basename(savePath)}.xao`;
}

/** Point the geoUnrolled Merge stub at the companion actually written. */
export function fixupGeoUnrolledXao(text: string, xaoName: string): string {
  return text.replace(/Merge "[^"]*\.xao";/, `Merge "${xaoName}";`);
}

/** The `.h5` companion written beside an XDMF save path (same stem). */
export function h5CompanionName(savePath: string): string {
  return `${path.basename(savePath).replace(/\.[^.]+$/, "")}.h5`;
}

/** Rewrite every embedded reference to a companion by its written name. */
export function rewriteCompanionReference(text: string, from: string, to: string): string {
  return text.split(from).join(to);
}

/** File basename minus its last extension (`case.post.msh` -> `case.post`). */
export function baseStemOf(filePath: string): string {
  return path.basename(filePath).replace(/\.[^.]+$/, "");
}

/** Partition stem from the save-dialog path (drops a trailing `.mdpa`). */
export function partitionStemOf(saveDialogPath: string): string {
  return path.basename(saveDialogPath).replace(/\.mdpa$/i, "");
}

/** The partitioned-export overwrite prompt (the dialog named only the stem). */
export function overwriteExistingMessage(names: string[]): string {
  return `${names.length} existing file${names.length === 1 ? "" : "s"} would be replaced: ${names.join(", ")}`;
}

/** The one-line status posted after a partitioned MDPA export lands. */
export function partitionStatusText(report: PartitionReport, stem: string): string {
  return `Exported ${report.ranks} rank files (${rankFileName(stem, 0)} … ${rankFileName(stem, report.ranks - 1)}) and ${partitionManifestName(stem)} — ${report.methodUsed.toUpperCase()}, balance ${report.balanceMaxOverMean.toFixed(3)}, ${report.interfaceNodes} interface nodes (${(report.interfaceFraction * 100).toFixed(1)} %).`;
}

/**
 * The `meshingResult` post after a generate: buffers base64-encoded, the
 * optional engine fact blocks forwarded only when the kernel produced them
 * (the panel renders whichever block is present). Field-for-field the
 * assembly cadHost posted inline, including its version notes: boundary
 * layers (cad 3.26.0, 2-D B-rep only), crinkle-cut tet data (cad 4.0.0),
 * octree/octreeMesh facts (cad 3.30.0), meshcad facts and hanging-node
 * constraint links (cad 3.31/3.32), meshiopp facts (cad 3.43.0).
 */
export function meshingResultMessage(
  result: MeshResult,
  requestId: string,
  elapsedMs: number,
): Extract<HostToWebview, { type: "meshingResult" }> {
  return {
    type: "meshingResult",
    requestId,
    positions: encodeBuffer(result.positions),
    indices: encodeBuffer(result.indices),
    edges: encodeBuffer(result.edges),
    elementGroups: result.elementGroups,
    nodeCount: result.nodeCount,
    elementCount: result.elementCount,
    elapsedMs,
    quality: result.quality,
    ...(result.boundaryLayers ? { boundaryLayers: result.boundaryLayers } : {}),
    ...(result.tetIndices ? { tetIndices: encodeBuffer(result.tetIndices) } : {}),
    ...(result.tetQualities ? { tetQualities: encodeBuffer(result.tetQualities) } : {}),
    ...(result.octree ? { octree: result.octree } : {}),
    ...(result.octreeMesh ? { octreeMesh: result.octreeMesh } : {}),
    meshcad: result.meshcad,
    meshiopp: result.meshiopp,
    constraintLinks: result.constraintLinks ? encodeBuffer(result.constraintLinks) : undefined,
    worstElements: result.worstElements && {
      indices: encodeBuffer(result.worstElements.indices),
      threshold: result.worstElements.threshold,
      shownCount: result.worstElements.shownCount,
      belowThresholdCount: result.worstElements.belowThresholdCount,
    },
  };
}

/** Effects of one meshing-generate run, injected (cadHost wires the real ones). */
export interface MeshingGenerateDeps {
  resolveInput: () => Promise<MeshGenerationInput | undefined>;
  resolvePartsAndOptions: (input: MeshGenerationInput) => Promise<{ parts: Part[]; options: MeshOptions }>;
  generate: (input: MeshGenerationInput, options: MeshOptions, parts: Part[]) => Promise<MeshResult>;
  setLastMshText: (text: string | null) => void;
  log: (message: string) => void;
  postResult: (msg: Extract<HostToWebview, { type: "meshingResult" }>) => void;
  now?: () => number;
}

/**
 * One FE-mesh generate, in cadHost's original order: resolve input (missing
 * geometry throws the caller's sentence), resolve parts/options, clear the
 * last-mesh text BEFORE generating (a failed generate leaves no stale mesh
 * for the quality gate), generate, remember the MSH text, log the counts
 * with elapsed seconds, then post the result. The job wrapping, error post
 * and settled post stay with the caller.
 */
export async function runMeshingGenerate(deps: MeshingGenerateDeps, requestId: string): Promise<void> {
  const now = deps.now ?? Date.now;
  const input = await deps.resolveInput();
  if (!input) throw new Error("No mesh geometry available: missing STL data.");
  const { parts, options } = await deps.resolvePartsAndOptions(input);
  const startedAt = now();
  deps.setLastMshText(null);
  const result = await deps.generate(input, options, parts);
  deps.setLastMshText(result.mshText);
  deps.log(`Mesh generated: ${result.nodeCount} nodes, ${result.elementCount} elements (${((now() - startedAt) / 1000).toFixed(1)} s)`);
  deps.postResult(meshingResultMessage(result, requestId, now() - startedAt));
}

/** Worst finite deviation distance, floored at the caller's tolerance. */
export function deviationMaxOf(distances: ArrayLike<number>, floor: number): number {
  let max = floor;
  for (let i = 0; i < distances.length; i++) {
    const distance = distances[i];
    if (Number.isFinite(distance) && distance > max) max = distance;
  }
  return max;
}

/**
 * The `meshSweepResult` post, singular and cancelled paths alike: a partial
 * sweep on cancel is a normal result upstream, so the cancelled path passes
 * the completed rows with `cancelled: true` forced.
 */
export function meshSweepResultMessage(
  requestId: string,
  outcome: MeshSweepOutcome | undefined,
  cancelled: boolean,
  warnings: readonly string[],
  outputDir: string | null,
): Extract<HostToWebview, { type: "meshSweepResult" }> {
  return {
    type: "meshSweepResult",
    requestId,
    runs: outcome?.runs ?? [],
    cancelled,
    warnings: [...warnings],
    note: SWEEP_NOTE,
    outputDir,
  };
}

/**
 * New Blank Model dialog decisions (provider.newBlankModelDialog): the
 * default path (beside the current document, else the effective project
 * root, else a bare name), the route cross-check (the dialog filter is
 * advisory on some platforms), and the refuse-to-overwrite message —
 * blanking an existing model would leave its own `.edits.json` replaying
 * against an empty base, so it refuses and names the fix.
 */
export function blankModelDefaultPath(docDir: string | undefined, effectiveRoot: string | undefined): string {
  const dir = docDir ?? effectiveRoot;
  return dir ? path.join(dir, "untitled.brep") : "untitled.brep";
}

export function blankModelRouteRefusal(route: { strategy: string; format: string } | undefined, destPath: string): string | null {
  if (!route || route.strategy !== "occt" || route.format !== "brep") {
    return `A blank model must be created as a .brep file — "${path.basename(destPath)}" is not one.`;
  }
  return null;
}

export function blankModelExistsMessage(destPath: string): string {
  return `"${path.basename(destPath)}" already exists. New Blank Model only creates new files — use File ▸ Open… to open the existing one.`;
}

export const BLANK_MODEL_CREATED_MESSAGE =
  "Blank model created — build it with the Edits panel. Your geometry lives in the " +
  ".edits.json sidecar beside it, so keep the pair together, or use File ▸ Export… / " +
  "Save Preprocess… to produce a standalone file.";

/** Default remesh save path: `<stem>-remeshed.med` beside the source. */
export function remeshDefaultPath(docPath: string): string {
  return path.join(path.dirname(docPath), `${baseStemOf(docPath)}-remeshed.med`);
}

/**
 * MMG remesh always writes a NEW .med (named regions survive only there):
 * refuse the source path itself and any non-.med target. Returns the
 * refusal sentence, or null when the target is acceptable.
 */
export function remeshTargetRefusal(sourcePath: string, savePath: string): string | null {
  if (path.resolve(savePath) === path.resolve(sourcePath)) {
    return "MMG always writes a new file; choose a path different from the source";
  }
  if (!savePath.toLowerCase().endsWith(".med")) {
    return "MMG output must be .med to preserve named regions";
  }
  return null;
}

/** Every file a remesh would create: the mesh and its Parts sidecar. */
export function remeshTargets(savePath: string): string[] {
  return [savePath, `${savePath}.parts.json`];
}

/** The `remeshResult` post after a landed remesh (adapt facts when present). */
export function remeshResultMessage(
  requestId: string,
  result: RemeshOutcome,
  written: string,
  warnings: readonly string[],
): Extract<HostToWebview, { type: "remeshResult" }> {
  return {
    type: "remeshResult",
    requestId,
    report: result.report,
    adapt: "adapt" in result ? result.adapt : undefined,
    written,
    warnings: [...warnings],
  };
}

/** The dialog-dismissed remesh post (cancelled, nothing written). */
export function remeshCancelledMessage(requestId: string): Extract<HostToWebview, { type: "remeshResult" }> {
  return { type: "remeshResult", requestId, cancelled: true, warnings: [] };
}

/**
 * Re-base the kernel's sketch-entity rows onto full-history indices: the
 * kernel replays only the unbaked tail, so its `op` indices are
 * tail-relative — like the op outcomes, they shift by `bakedThrough`.
 * Absent stays absent; the caller omits an empty list from the post.
 */
export function rebaseSketchEntities(
  entities: SketchOpEntities[] | undefined,
  bakedThrough: number,
): SketchOpEntities[] | undefined {
  return bakedThrough > 0 && entities
    ? entities.map((s) => ({ ...s, op: s.op + bakedThrough }))
    : entities;
}

/** Re-base per-op mid-surface facts from replay-tail indices to full-history rows (cad 4.5.0). */
export function rebaseMidSurfaceFacts(
  facts: MidSurfaceOpFact[] | undefined,
  bakedThrough: number,
): MidSurfaceOpFact[] | undefined {
  return bakedThrough > 0 && facts
    ? facts.map((f) => ({ ...f, op: f.op + bakedThrough }))
    : facts;
}

/**
 * The `geometry` post after a B-rep load: tessellation buffers encoded,
 * patch-seam edge classification forwarded, per-op outcomes/buckets and
 * guide ids rebased by the caller. `sketchEntities` is omitted (not posted
 * empty) when the kernel reported none — the webview treats absent and
 * empty alike, and the provider does the same.
 */
export function geometryMessage(args: {
  autoFit: boolean;
  opOutcomes: OpOutcome[];
  opBuckets: OpBucket[];
  guideIds: string[];
  groups: BRepResult["groups"];
  edges: BRepResult["edges"];
  points: BRepResult["points"];
  sketchEntities?: SketchOpEntities[];
  midSurfaceFacts?: MidSurfaceOpFact[];
}): Extract<HostToWebview, { type: "geometry" }> {
  return {
    type: "geometry",
    autoFit: args.autoFit,
    opOutcomes: args.opOutcomes,
    guideIds: args.guideIds,
    opBuckets: args.opBuckets,
    ...(args.midSurfaceFacts && args.midSurfaceFacts.length > 0 ? { midSurfaceFacts: args.midSurfaceFacts } : {}),
    ...(args.sketchEntities && args.sketchEntities.length > 0 ? { sketchEntities: args.sketchEntities } : {}),
    meshes: args.groups.flatMap((g) =>
      g.faces.map((f) => ({
        positions: encodeBuffer(f.buffers.positions),
        indices: encodeBuffer(f.buffers.indices),
        groupId: g.id,
        faceId: f.faceId,
      })),
    ),
    edges: args.edges.map((e) => ({
      positions: encodeBuffer(e.positions),
      edgeId: e.edgeId,
      // cad 1.2.6 classifies patch-seam edges so the viewer can hide them;
      // cad 4.2.0 adds the small-detail display flag.
      smooth: e.smooth,
      detail: e.detail,
    })),
    points: args.points.map((p) => ({
      position: encodeBuffer(new Float32Array(p.position)),
      pointId: p.pointId,
    })),
  };
}

/**
 * The `stepPmi` post: dimension facts rendered to one-line texts, datum
 * labels and counts passed through. A null/absent report (or an edited
 * document, whose caller passes null) clears the list — the empty shape.
 */
export function stepPmiMessage(report: XcafPmiReport | null | undefined): Extract<HostToWebview, { type: "stepPmi" }> {
  return {
    type: "stepPmi",
    dimensions: (report?.dimensions ?? []).map((d) => ({ text: formatPmiDimension(d) })),
    datums: report?.datums ?? [],
    datumCount: report?.datumCount ?? 0,
    geometricToleranceCount: report?.geometricToleranceCount ?? 0,
  };
}

/**
 * The `loadMeshBytes` post for a meshio++ source: the STL boundary surface
 * base64'd, metadata only when the source declares something, region
 * assignment when correlation succeeded, and the hanging-node constraint
 * summary (cad's one-liner plus notes plus any interface-drop note).
 */
export function loadMeshBytesMessage(args: {
  sourceFormat: CadFormat;
  stlBytes: Uint8Array;
  metadata: MeshioMetadataSummary;
  regions?: MeshioRegionAssignment;
  constraintLinks?: MdpaConstraintLinks;
  interfaceNote?: string;
}): Extract<HostToWebview, { type: "loadMeshBytes" }> {
  const { metadata } = args;
  const hasMetadata =
    metadata.regions.length > 0 ||
    metadata.pointDataNames.length > 0 ||
    metadata.cellDataNames.length > 0 ||
    metadata.fieldDataNames.length > 0;
  return {
    type: "loadMeshBytes",
    sourceFormat: args.sourceFormat,
    dataBase64: Buffer.from(args.stlBytes).toString("base64"),
    meshioMetadata: hasMetadata ? metadata : undefined,
    regionAssignment: args.regions
      ? {
          regionNames: args.regions.regionNames,
          triangleRegionIndex: encodeBuffer(args.regions.triangleRegion),
        }
      : undefined,
    meshConstraints: args.constraintLinks
      ? {
          points: encodeBuffer(args.constraintLinks.points),
          indices: encodeBuffer(args.constraintLinks.indices),
          constraintCount: args.constraintLinks.constraintCount,
          slaveCount: args.constraintLinks.slaveCount,
          variables: args.constraintLinks.variables,
          truncated: args.constraintLinks.truncated,
          summary: [
            mdpaConstraintSummary(args.constraintLinks),
            ...args.constraintLinks.notes,
            ...(args.interfaceNote ? [args.interfaceNote] : []),
          ].join(" · "),
        }
      : undefined,
  };
}

/**
 * Auto-create-Parts gates (provider.autoCreateCsgColorParts /
 * autoCreateStepLayerParts), the session-side half: only with an
 * edit-free replay tail (colours/facts name base shapes a replayed op
 * could renumber) and no Parts yet in session (the host then also checks
 * the on-disk sidecar before creating). Input presence is the caller's
 * first check, folded in here for the two shapes separately.
 */
export function shouldConsiderCsgColorParts(
  groups: readonly unknown[] | undefined,
  tailLength: number,
  sessionPartsCount: number,
): boolean {
  return !!groups && groups.length > 0 && tailLength === 0 && sessionPartsCount === 0;
}

export function shouldConsiderStepLayerParts(
  report: { solids: unknown[]; faces: unknown[] } | null | undefined,
  tailLength: number,
  sessionPartsCount: number,
): boolean {
  return !!report && (report.solids.length > 0 || report.faces.length > 0) && tailLength === 0 && sessionPartsCount === 0;
}

/** Status note when the hanging-node interfaces stay in the displayed surface. */
export const INTERFACE_DROP_DECLINED_NOTE =
  "the model is too large to take the hanging-node interfaces out of the displayed surface — they are drawn as internal walls";

/**
 * The display-boundary decision after `dropInterfaceFacets`: declined
 * (too many facet/quad pairs) keeps the surface and explains why; an
 * applied drop filters the per-triangle region assignment by the keep
 * mask so it still aligns with the trimmed STL. The caller swaps the STL
 * bytes when `applied` (the dropped text rides the cad result).
 */
export function applyInterfaceDrop(
  regions: MeshioRegionAssignment | undefined,
  dropped: { keep: boolean[]; dropped: number; declined: boolean },
): { applied: boolean; regions: MeshioRegionAssignment | undefined; note: string | undefined } {
  if (dropped.declined) return { applied: false, regions, note: INTERFACE_DROP_DECLINED_NOTE };
  if (dropped.dropped === 0) return { applied: false, regions, note: undefined };
  return {
    applied: true,
    regions: regions
      ? { regionNames: regions.regionNames, triangleRegion: Int32Array.from(regions.triangleRegion.filter((_, i) => dropped.keep[i])) }
      : regions,
    note: undefined,
  };
}

/**
 * STEP per-face-colour gate (cad 3.47.0, display-only): read only for an
 * UNEDITED STEP document (a replayed op renumbers `face-N`), when the
 * setting wants colours, and never on the reload after a File ▸ Save bake
 * (a second STEPCAF read in the same OCCT instance right after the save's
 * STEP write is the known kernel SIGSEGV — CI cad-save). Any gate closed
 * posts the empty list to clear whatever was shown before.
 */
export function stepFaceColoursAction(args: {
  readEnabled: boolean;
  wanted: boolean;
  opsLength: number;
  bakedThisSession: boolean;
}): "read" | "clear" {
  return args.readEnabled && args.wanted && args.opsLength === 0 && !args.bakedThisSession ? "read" : "clear";
}

/**
 * handleMeshio's parts round-trip decision: regions correlated onto the
 * boundary auto-create one Part each ONLY into a still-empty sidecar, and
 * the built list is persisted (best-effort, caller-side) only when it
 * produced something — an existing authored grouping always wins.
 */
export function meshioPartsOutcome<T>(existingParts: T[], builtParts: T[]): { parts: T[]; persist: boolean } {
  return builtParts.length > 0
    ? { parts: builtParts, persist: true }
    : { parts: existingParts, persist: false };
}

/**
 * Write a companion file beside the chosen save path and return the main
 * file's bytes with its embedded reference rewritten to the written name —
 * the geoUnrolled (.xao) and XDMF (.h5) pattern, differing only in the
 * rewrite. The write is injected so the ordering (companion first, then
 * the fixed bytes to the caller's promptSaveAndWrite) stays testable.
 */
export async function writeCompanionFixup(args: {
  saveDir: string;
  companionName: string;
  companionBytes: Uint8Array;
  text: string;
  fixup: (text: string, companionName: string) => string;
  writeFile: (path: string, bytes: Uint8Array) => Promise<void>;
}): Promise<Buffer> {
  await args.writeFile(path.join(args.saveDir, args.companionName), args.companionBytes);
  return Buffer.from(args.fixup(args.text, args.companionName), "utf8");
}

/** Every file a partitioned export writes: one per rank plus the manifest. */
export function partitionOutputsOf(
  dir: string,
  stem: string,
  files: readonly { rank: number; text: string }[],
  manifestJson: string,
): Array<{ file: string; bytes: Buffer }> {
  return [
    ...files.map((f) => ({ file: path.join(dir, rankFileName(stem, f.rank)), bytes: Buffer.from(f.text, "utf8") })),
    { file: path.join(dir, partitionManifestName(stem)), bytes: Buffer.from(manifestJson, "utf8") },
  ];
}

/** Quick-pick rows for File ▸ Export…: cad's targets for the route, labelled. */
export function exportTargetChoices(route: FileRoute): Array<{ label: string; description: string; format: CadFormat }> {
  return exportTargetsFor(route).map((format) => ({
    label: EXPORT_LABEL[format],
    description: `.${EXPORT_EXTENSION[format]}`,
    format,
  }));
}

/**
 * Load Preprocess cross-check: the destination must route to the archive
 * source's own format (the dialog filter is extension-based; a mismatched
 * destination would restore bytes under the wrong name). Returns the
 * refusal sentence, or null when the destination matches.
 */
export function preprocessRouteRefusal(
  sourceName: string,
  sourceRoute: { format: string } | undefined,
  destPath: string,
  destRoute: { format: string } | undefined,
): string | null {
  if (!destRoute || !sourceRoute || destRoute.format !== sourceRoute.format) {
    return (
      `Cannot restore "${sourceName}" (${sourceRoute?.format ?? "unrecognized"}) to ` +
      `"${path.basename(destPath)}" (${destRoute?.format ?? "unrecognized"}) — the destination ` +
      `file extension doesn't match the archive's source format.`
    );
  }
  return null;
}

/**
 * Drawing-sheet source gate: OCCT sources and comparable meshes pass;
 * display-only three-format sources are refused by name (cad's
 * displayOnlyMeshMessage), anything else with the generic sentence.
 */
export function drawingSheetRefusal(route: FileRoute): string | null {
  if (route.strategy === "occt" || COMPARABLE_MESH_FORMATS.has(route.format)) return null;
  return route.strategy === "three"
    ? displayOnlyMeshMessage(route.format, "a drawing sheet export")
    : "Drawing sheet export requires a STEP/IGES/BREP/CSG/SCAD or STL/OBJ/PLY/glTF source.";
}

/** Drawing-sheet format quick-pick rows (SVG/DXF). */
export function drawingSheetFormatChoices(): Array<{ label: string; description: string; format: "svg" | "dxf" | "pdf" }> {
  return [
    { label: "SVG", description: "vector drawing, prints at the sheet's physical size", format: "svg" },
    { label: "DXF", description: "layers 0 / HIDDEN / DIMENSIONS / BORDER / TITLE", format: "dxf" },
    { label: "PDF", description: "one vector page at the sheet's true size", format: "pdf" },
  ];
}

/** Drawing-sheet paper quick-pick rows (`fit` is labelled as 1:1). */
export function drawingPaperChoices<P extends string>(papers: readonly P[]): Array<{ label: string; description: string; paper: P }> {
  return papers.map((paper) =>
    paper === "fit"
      ? { label: "Fit (1:1)", description: "sheet sized to the views at full scale", paper }
      : { label: paper, description: "landscape — largest standard scale that fits", paper },
  );
}

/** Section-view quick-pick rows for the drawing-sheet flow. */
export function drawingSectionChoices(): Array<{ label: string; description: string; section: boolean }> {
  return [
    { label: "No section views", description: "draw the four views uncut", section: false },
    { label: "Add a section view…", description: "cut one parent view along a plane", section: true },
  ];
}

/** Parent views a section can cut. */
export function drawingSectionParentChoices(): Array<{ label: string; view: "front" | "top" | "right" | "iso-ftr" }> {
  return (["front", "top", "right", "iso-ftr"] as const).map((view) => ({ label: view, view }));
}

/** Cutting-plane axis choices (unit normals). */
export function drawingSectionAxisChoices(): Array<{ label: string; normal: [number, number, number] }> {
  return [
    { label: "X plane (normal +X)", normal: [1, 0, 0] },
    { label: "Y plane (normal +Y)", normal: [0, 1, 0] },
    { label: "Z plane (normal +Z)", normal: [0, 0, 1] },
  ];
}

/** Hole-callout quick-pick rows (offered for B-rep sources only). */
export function holeCalloutChoices(): Array<{ label: string; description: string; holeCallouts: boolean }> {
  return [
    { label: "No hole callouts", description: "draw the sheet without centre marks", holeCallouts: false },
    { label: "Hole callouts", description: "centre marks and Ø callouts for cylindrical holes", holeCallouts: true },
  ];
}

/** Parse the section offset text; null when it is not a number. */
export function parseSectionOffset(text: string): number | null {
  const offset = Number(text);
  return Number.isFinite(offset) ? offset : null;
}

export function sectionOffsetRefusal(text: string): string {
  return `Section offset "${text}" is not a number — export cancelled.`;
}

/** Section label: trimmed input, defaulting to "A". */
export function sectionLabelOf(text: string): string {
  return text.trim() || "A";
}

export interface SheetSectionSpec {
  id: string;
  label: string;
  view: string;
  origin: [number, number, number];
  normal: [number, number, number];
  flip?: boolean;
}

/** Assemble the one-element section list: id slugified, origin on the plane. */
export function sheetSectionOf(args: {
  labelText: string;
  view: SheetSectionSpec["view"];
  normal: [number, number, number];
  offset: number;
}): SheetSectionSpec[] {
  const label = sectionLabelOf(args.labelText);
  const [nx, ny, nz] = args.normal;
  const at = (n: number): number => (n * args.offset === 0 ? 0 : n * args.offset);
  return [{
    id: label.replace(/\s+/g, "-"),
    label,
    view: args.view,
    origin: [at(nx), at(ny), at(nz)],
    normal: args.normal,
  }];
}

/** The four drawing-sheet views with cad's per-view direction/up tables. */
export function drawingSheetViews(): DrawingSheetView[] {
  return (["front", "top", "right", "iso-ftr"] as const).map((view) => {
    const key = view === "iso-ftr" ? "ISO" : view.toUpperCase();
    return { name: view, ...SVG_VIEWS[key as keyof typeof SVG_VIEWS] };
  });
}

/**
 * Comparable-mesh source gate shared by the triangle-dependent operations
 * (promote, repair): comparable meshes pass; display-only three-format
 * sources are refused by name (cad's displayOnlyMeshMessage with `what` =
 * the operation), everything else with the caller's generic sentence.
 */
export function comparableMeshRefusal(route: FileRoute, what: string, generic: string): string | null {
  if (COMPARABLE_MESH_FORMATS.has(route.format)) return null;
  return route.strategy === "three" ? displayOnlyMeshMessage(route.format, what) : generic;
}

/** Promote-to-B-rep source gate (see comparableMeshRefusal). */
export function promoteRefusal(route: FileRoute): string | null {
  return comparableMeshRefusal(route, "Promote to B-rep", "Promote to B-rep requires an STL/OBJ/PLY/glTF source.");
}

/** Promote-to-B-rep output-format quick-pick rows (the B-rep targets). */
export function promoteFormatChoices(): Array<{ label: string; description: string; format: Extract<CadFormat, "step" | "iges" | "brep"> }> {
  return [...BREP_FORMATS].map((format) => ({
    label: EXPORT_LABEL[format],
    description: `.${EXPORT_EXTENSION[format]}`,
    format: format as Extract<CadFormat, "step" | "iges" | "brep">,
  }));
}

/** Surface Tools need a STEP/IGES source (exact NURBS faces); refusal sentence or null. */
export function surfaceToolRefusal(route: FileRoute): string | null {
  return route.format !== "step" && route.format !== "iges"
    ? "Surface tools need a STEP or IGES source (they read its exact NURBS faces)."
    : null;
}

/** Surface-tool overwrite refusal: neither input is ever written over. */
export function surfaceToolOverwriteRefusal(savePath: string, protectedPaths: readonly string[]): string | null {
  return protectedPaths.includes(savePath) ? "Choose a new file — neither input is overwritten." : null;
}

/** Prism-layer overwrite refusal: the CAD source is never written. */
export function prismLayerOverwriteRefusal(savePath: string, modelPath: string): string | null {
  return savePath === modelPath ? "Choose a new file — the CAD source is never overwritten." : null;
}

/** Default surface-tool save path: `<stem>-<suffix>` beside the model. */
export function surfaceToolDefaultPath(modelPath: string, suffix: string): string {
  return path.join(path.dirname(modelPath), `${baseStemOf(modelPath)}-${suffix}`);
}

/** Compact number rendering for report rows (4 significant digits, n/a when not finite). */
export function sigNumber(n: number): string {
  return Number.isFinite(n) ? Number(n.toPrecision(4)).toString() : "n/a";
}

export interface ProjectToCadReportLike {
  numProjected: number;
  numOnEdges: number;
  numOnCurves: number;
  numCorners: number;
  numTooFar: number;
  numFailed: number;
  numOutsideTrim: number;
  maxMove: number;
  warnings: string[];
}

/** projectToCad result rows (label/value pairs for the result panel). */
export function projectToCadRows(r: ProjectToCadReportLike): Array<[string, string]> {
  return [
    ["Projected", String(r.numProjected)],
    ["On edges", `${r.numOnEdges} (${r.numOnCurves} on curves, ${r.numCorners} corners)`],
    ["Too far / failed", `${r.numTooFar} / ${r.numFailed}`],
    ["Outside trim", String(r.numOutsideTrim)],
    ["Max move", `${sigNumber(r.maxMove)} mm`],
  ];
}

export interface PrismLayerReportLike {
  numWedges: number;
  numShrunk: number;
  numCollapsed: number;
  minThickness: number;
  maxThickness: number;
  plannedThickness: number;
  minScaledJacobian: number;
  capClosed: boolean;
  warnings: string[];
}

/** growPrismLayers result rows. */
export function prismLayerRows(r: PrismLayerReportLike, numSurfaceTriangles: number): Array<[string, string]> {
  return [
    ["Wedges", `${r.numWedges} over ${numSurfaceTriangles} surface triangles`],
    ["Shrunk / collapsed", `${r.numShrunk} / ${r.numCollapsed}`],
    ["Thickness", `${sigNumber(r.minThickness)}–${sigNumber(r.maxThickness)} mm of ${sigNumber(r.plannedThickness)} planned`],
    ["Min scaled Jacobian", sigNumber(r.minScaledJacobian)],
    ["Cap closed", r.capClosed ? "yes" : "no"],
  ];
}

/** Fit-to-CAD quick-pick rows (label/detail from cad's level table). */
export function fitLevelChoices(): Array<{ label: string; detail: string }> {
  return FIT_TO_CAD_LEVELS.map((l) => ({ label: l.label, detail: l.detail }));
}

/** Resolve a picked label back to its level (a dismissed pick resolves to undefined). */
export function fitLevelByLabel(label: string | undefined): FitToCadLevel | undefined {
  return FIT_TO_CAD_LEVELS.find((l) => l.label === label);
}

/** Fit report one-liner: face-kind counts, volume ratio, max deviation. */
export function fitSummaryOf(r: FitMeshToCadReport): string {
  return (
    `${r.numFaces} faces (${r.numPlane} plane, ${r.numCylinder} cylinder, ${r.numSphere} sphere, ` +
    `${r.numCone} cone, ${r.numTorus} torus), volume ratio ${r.volumeRatio === null ? "n/a" : r.volumeRatio.toFixed(4)}, ` +
    `max deviation ${r.maxDeviation.toExponential(2)}`
  );
}

/** The fit outcome post: status when the B-rep check passed, error naming the save path when it did not. */
export function fitOutcomeMessage(
  report: FitMeshToCadReport,
  savePath: string,
): { type: "status"; text: string } | { type: "error"; message: string } {
  const summary = fitSummaryOf(report);
  return report.valid
    ? { type: "status", text: `Fitted to CAD: ${summary} — saved to ${savePath}` }
    : { type: "error", message: `The fitted solid failed OpenCASCADE's B-rep check (${summary}) — written to ${savePath}, but inspect it before relying on it.` };
}

/**
 * Primitive flows need a B-rep source (mesh surfaces have nothing to
 * classify): "export" for the decomposition file export, "macros" for the
 * save-as-macro variant — same sentence shape, different noun.
 */
export function primitiveExportRefusal(route: FileRoute, what: "export" | "macros"): string | null {
  if (route.strategy === "occt") return null;
  return what === "export"
    ? "Primitive export needs a B-rep source; mesh sources have no analytic surfaces to classify."
    : "Primitive macros need a B-rep source; mesh sources have no analytic surfaces to classify.";
}

/** Save-macro name prompt, counting what the emission produced. */
export function primitiveMacroNamePrompt(opsCount: number, variablesCount: number): string {
  return `Name for this macro (${opsCount} op(s), ${variablesCount} variable(s))`;
}

/** The macro script document: declared variables plus one step per emitted op. */
export function primitiveMacroScriptDoc<V, O>(variables: V[], ops: O[]): { variables: V[]; steps: Array<{ op: O }> } {
  return { variables, steps: ops.map((op) => ({ op })) };
}

/** Refusal when the emitted script dry-compiles to no ops. */
export function primitiveMacroProbeRefusal(name: string): string {
  return `Refusing to save "${name}": the emitted script compiled to no ops.`;
}

/** Saved-macro status (notes when an existing macro was replaced). */
export function savedMacroMessage(name: string, existed: boolean): string {
  return `Saved macro "${name}"${existed ? " (replaced existing)." : "."}`;
}

/** Mesh-ops output extension: the compound GiD key is not a bare extension. */
export function meshioOpsExtension(extKey: string, routeFormat: string): string {
  return extKey.includes(".") ? routeFormat : extKey;
}

/** Per-step status line for a meshio op (skipped steps say so). */
export function meshOpStepText(step: { op: string; applied: boolean; detail: string }): string {
  return `Mesh op ${step.op}: ${step.applied ? step.detail : `skipped — ${step.detail}`}`;
}

/** Remesh absent-target refusal naming the existing file. */
export function remeshAlreadyExistsMessage(target: string): string {
  return `MMG always writes new files; choose an unused output path. Already exists: ${target}`;
}

/**
 * DrawingSheetOptions assembly: first-angle projection always, optional
 * layer filter / sections / hole callouts spread only when present (an
 * absent key and an empty one are different inputs downstream).
 */
export function drawingSheetOptionsOf(args: {
  views: DrawingSheetView[];
  format: "svg" | "dxf" | "pdf";
  paper: PaperSize;
  annotations: DimensionSource[];
  layerFilter?: LayerDrawSubset[];
  sections?: SectionSpec[];
  holeCallouts?: boolean;
  title: string;
  date: string;
}): DrawingSheetOptions {
  return {
    views: args.views,
    format: args.format,
    paper: args.paper,
    projection: "first",
    annotations: args.annotations,
    ...(args.layerFilter ? { layerFilter: args.layerFilter } : {}),
    ...(args.sections ? { sections: args.sections } : {}),
    ...(args.holeCallouts ? { holeCallouts: true } : {}),
    title: args.title,
    date: args.date,
  };
}

/** The drawing-sheet completion status line. */
export function drawingSheetStatusText(result: { views: readonly unknown[]; scaleLabel: string }): string {
  return `Drawing sheet: ${result.views.length} views at ${result.scaleLabel}`;
}

/** Silhouette source gate: OCCT and comparable meshes pass; others refuse. */
export function silhouetteRefusal(route: FileRoute, format: "svg" | "dxf"): string | null {
  if (route.strategy === "occt" || COMPARABLE_MESH_FORMATS.has(route.format)) return null;
  return route.strategy === "three"
    ? displayOnlyMeshMessage(route.format, `a ${format.toUpperCase()} silhouette export`)
    : `Silhouette ${format.toUpperCase()} export requires a STEP/IGES/BREP/CSG/SCAD or STL/OBJ/PLY/glTF source.`;
}

export interface SilhouetteViewChoice {
  label: string;
  description?: string;
  direction: [number, number, number];
  up?: [number, number, number];
}

/**
 * Silhouette view quick-pick rows: the current camera first (when the
 * document has view state), then cad's named views capitalised with their
 * direction as the description.
 */
export function silhouetteViewChoices(
  currentViewState: { viewDirection: [number, number, number]; cameraUp: [number, number, number] } | undefined,
): SilhouetteViewChoice[] {
  const choices: SilhouetteViewChoice[] = [];
  if (currentViewState) {
    choices.push({
      label: "Current view",
      description: "as shown in the 3D view",
      direction: currentViewState.viewDirection,
      up: currentViewState.cameraUp,
    });
  }
  for (const [name, view] of Object.entries(SVG_VIEWS)) {
    choices.push({
      label: name.charAt(0) + name.slice(1).toLowerCase(),
      description: `[${view.direction.join(", ")}]`,
      ...view,
    });
  }
  return choices;
}

/** The silhouette payload for the chosen format (DXF falls back to SVG). */
export function silhouetteContentOf(result: { svg: string; dxf?: string }, format: "svg" | "dxf"): string {
  return format === "dxf" ? (result.dxf ?? result.svg) : result.svg;
}

/**
 * Layer-filter pick pieces for drawing exports (provider.pickLayersFilter):
 * with only the default layer and no members there is nothing to pick;
 * the choices are All / Visible / one per layer; a mesh source refuses an
 * explicit filter (B-rep only), and an empty match refuses the export.
 */
export function layerFilterOmitted(full: readonly Layer[]): boolean {
  const hasMembers = full.some((l) => l.volumes.length + l.surfaces.length + l.lines.length + l.points.length > 0);
  return full.length <= 1 && !hasMembers;
}

export function layerFilterChoices(full: readonly Layer[]): Array<{ label: string; description?: string; pick: string }> {
  return [
    { label: "All layers", description: "draw every layer", pick: "all" },
    { label: "Visible layers only", description: "draw each currently-visible layer", pick: "visible" },
    ...full.map((l) => ({ label: l.name, description: l.id, pick: l.id })),
  ];
}

export function layerFilterNames(pick: string, full: readonly Layer[]): string[] {
  return pick === "visible" ? full.filter((l) => l.visible).map((l) => l.id) : [pick];
}

export const LAYER_FILTER_BREP_ONLY_MESSAGE =
  "The layers filter in drawing exports is B-rep only in this version — mesh sources draw unfiltered.";

export const LAYER_FILTER_EMPTY_MESSAGE =
  "None of the picked layers matched — the drawing would be empty.";

/** Effects of one meshing-export run, injected (cadHost wires the real ones). */
export interface MeshingExportDeps {
  resolveInput: (unit: DisplayUnit) => Promise<MeshGenerationInput | undefined>;
  resolvePartsAndOptions: (input: MeshGenerationInput) => Promise<{ parts: Part[]; options: MeshOptions }>;
  generateMesh: (input: MeshGenerationInput, options: MeshOptions, parts: Part[]) => Promise<MeshResult>;
  exportGeoUnrolled: (input: MeshGenerationInput, options: MeshOptions, parts: Part[]) => Promise<{ text: string; xao: Uint8Array | null }>;
  exportMdpaPartitioned: (
    input: MeshGenerationInput, options: MeshOptions, parts: Part[], kind: "elements" | "geometries", stem: string,
  ) => Promise<{ files: Array<{ rank: number; text: string }>; report: PartitionReport }>;
  exportMdpa: (input: MeshGenerationInput, options: MeshOptions, parts: Part[], kind: "elements" | "geometries") => Promise<string>;
  exportViaMeshio: (mshText: string, target: Parameters<typeof cadCompute.exportViaMeshio>[1]) => Promise<{ bytes: Uint8Array; companion?: { name: string; bytes: Uint8Array } }>;
  exportMeshFormat: (input: MeshGenerationInput, options: MeshOptions, parts: Part[], target: Parameters<typeof cadCompute.exportMeshFormat>[4]) => Promise<string>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string,
    getBytes: (savePath: string) => Promise<Uint8Array>, beforeWrite?: () => void,
  ) => Promise<string | undefined>;
  showPartitionDialog: (args: { defaultPath: string; filterLabel: string; extension: string }) => Promise<string | undefined>;
  confirmOverwrite: (message: string) => Promise<boolean>;
  exists: (file: string) => boolean;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  assertJobActive: () => void;
  post: (msg: HostToWebview) => void;
  toastWarning: (text: string) => void;
  onMeshExported: (savedPath: string) => void;
}

/**
 * One FE-mesh export by target (extracted from cadHost's meshingExport
 * branch): resolve input/parts, dispatch per target (MSH text, geoUnrolled
 * with its .xao companion, partitioned MDPA behind a stem dialog +
 * overwrite confirm, single MDPA, the meshio++ bridge for med/cgns/xdmf
 * with its .h5 companion, or a kernel mesh format), then the hanging-node
 * loss warning and the pre→post sync hook. The job wrapping and the
 * error/settled posts stay with the caller.
 */
export async function runMeshingExport(
  deps: MeshingExportDeps,
  args: { target: string; unit?: DisplayUnit; docPath: string; stl?: string; options: MeshOptions },
): Promise<void> {
  const unit = args.unit ?? "mm";
  const input = await deps.resolveInput(unit);
  if (!input) throw new Error("No mesh geometry available: missing STL data.");
  const { parts, options } = await deps.resolvePartsAndOptions(input);
  const { assertJobActive } = deps;
  let savedPath: string | undefined;
  if (args.target === "msh") {
    const result = await deps.generateMesh(input, options, parts);
    savedPath = await deps.promptSaveAndWrite("msh", "GMSH Mesh", async () => {
      assertJobActive();
      return Buffer.from(result.mshText, "utf8");
    }, assertJobActive);
  } else if (args.target === "geoUnrolled") {
    const geo = await deps.exportGeoUnrolled(input, options, parts);
    savedPath = await deps.promptSaveAndWrite("geo_unrolled", "GMSH Unrolled Geometry", async (savePath) => {
      assertJobActive();
      if (!geo.xao) return Buffer.from(geo.text, "utf8");
      // B-rep geometry can't be textually unrolled — write the XAO
      // companion beside the chosen path and point the Merge stub at it
      // (same fix-up as provider.ts).
      return writeCompanionFixup({
        saveDir: path.dirname(savePath),
        companionName: xaoCompanionName(savePath),
        companionBytes: geo.xao,
        text: geo.text,
        fixup: fixupGeoUnrolledXao,
        writeFile: deps.writeFile,
      });
    }, assertJobActive);
  } else if ((args.target === "mdpaElements" || args.target === "mdpaGeometries") && (options.mdpaRanks ?? 1) >= 2) {
    // cad 3.31.0: one MDPA per MPI rank plus a manifest. The save dialog
    // names the STEM; the files are `<stem>_<rank>.mdpa` beside it, so ask
    // first and mesh only once the user has committed (provider.ts).
    const format = meshExportFormat(args.target)!;
    const saveDialogPath = await deps.showPartitionDialog({
      defaultPath: path.join(path.dirname(args.docPath), `${baseStemOf(args.docPath)}.${format.extension}`),
      filterLabel: `${format.filterLabel} — one file per rank`,
      extension: format.extension,
    });
    if (saveDialogPath) {
      const stem = partitionStemOf(saveDialogPath);
      const split = await deps.exportMdpaPartitioned(
        input, options, parts,
        args.target === "mdpaElements" ? "elements" : "geometries",
        stem,
      );
      assertJobActive();
      const dir = path.dirname(saveDialogPath);
      const outputs = partitionOutputsOf(dir, stem, split.files, partitionManifestJson(split.report, { source: path.basename(args.docPath), format: args.target }));
      // The dialog only confirmed ONE name; the siblings must not be replaced unasked.
      const existing = outputs.filter((o) => deps.exists(o.file)).map((o) => path.basename(o.file));
      let go = true;
      if (existing.length > 0) {
        go = await deps.confirmOverwrite(overwriteExistingMessage(existing));
      }
      if (go) {
        for (const o of outputs) await deps.writeFile(o.file, o.bytes);
        const r = split.report;
        deps.post({ type: "status", text: partitionStatusText(r, stem) });
        for (const w of [...partitionWarnings(r), PARTITION_LAYOUT_NOTE]) deps.post({ type: "status", text: w });
        savedPath = saveDialogPath;
      }
    }
  } else if (args.target === "mdpaElements" || args.target === "mdpaGeometries") {
    const format = meshExportFormat(args.target)!;
    const text = await deps.exportMdpa(input, options, parts, args.target === "mdpaElements" ? "elements" : "geometries");
    savedPath = await deps.promptSaveAndWrite(format.extension, format.filterLabel, async () => {
      assertJobActive();
      return Buffer.from(text, "utf8");
    }, assertJobActive);
    if (savedPath && args.target === "mdpaElements") {
      try {
        const file = exportSimulation(args.docPath, savedPath, parts);
        if (file) deps.post({ type: "status", text: "Created " + file });
      } catch (e) { deps.toastWarning("Mesh saved without a new simulation case. " + String(e)); }
    }
  } else if (args.target === "med" || args.target === "cgns" || args.target === "xdmf") {
    // meshio++ bridge — Gmsh's own writers can't produce these; re-encode
    // generateMesh's MSH 4.1 text via exportViaMeshio.
    const format = meshExportFormat(args.target)!;
    const meshed = await deps.generateMesh(input, options, parts);
    const { bytes, companion } = await deps.exportViaMeshio(meshed.mshText, args.target as Parameters<typeof cadCompute.exportViaMeshio>[1]);
    savedPath = await deps.promptSaveAndWrite(format.extension, format.filterLabel, async (savePath) => {
      assertJobActive();
      if (!companion) return Buffer.from(bytes);
      // xdmf's HDF5 companion — same "write beside the chosen save path
      // and rewrite the embedded reference" pattern as geoUnrolled's .xao.
      return writeCompanionFixup({
        saveDir: path.dirname(savePath),
        companionName: h5CompanionName(savePath),
        companionBytes: companion.bytes,
        text: Buffer.from(bytes).toString("utf8"),
        fixup: (text, name) => rewriteCompanionReference(text, companion.name, name),
        writeFile: deps.writeFile,
      });
    }, assertJobActive);
  } else {
    const format = meshExportFormat(args.target);
    if (!format) throw new Error(`Unknown mesh export format: ${args.target}`);
    const text = await deps.exportMeshFormat(input, options, parts, args.target as Parameters<typeof cadCompute.exportMeshFormat>[4]);
    savedPath = await deps.promptSaveAndWrite(format.extension, format.filterLabel, async () => {
      assertJobActive();
      return Buffer.from(text, "utf8");
    }, assertJobActive);
  }
  // A hanging-node octree's constraints exist only in MDPA: any other
  // format is a non-conforming mesh — say so after the write, never drop
  // them silently (provider.ts).
  const lossFormat = meshExportFormat(args.target);
  const lossWarning = lossFormat && savedPath ? constraintExportWarning(options, lossFormat) : null;
  if (lossWarning) {
    deps.post({ type: "status", text: lossWarning });
    deps.toastWarning(lossWarning);
  }
  // Pre → post sync: a written mesh may be openable in post mode. The
  // router (in index.ts) decides whether this format actually is.
  if (savedPath) deps.onMeshExported(savedPath);
}

/** Per-run status line while a mesh sweep sizes through its list. */
export function sweepRunStartText(index: number, size: number, total: number): string {
  return `Sweep: meshing at size ${size} (${index + 1}/${total})…`;
}

export interface MeshingSweepBodyDeps {
  resolveInput: () => Promise<MeshGenerationInput | undefined>;
  resolvePartsAndOptions: (input: MeshGenerationInput) => Promise<{ parts: Part[]; options: MeshOptions }>;
  generate: (runOptions: MeshOptions, input: MeshGenerationInput, parts: Part[]) => Promise<MeshResult>;
  runSweep: (
    sizes: number[],
    options: MeshOptions,
    generate: (runOptions: MeshOptions) => Promise<MeshResult>,
    hooks: {
      warnings: string[];
      isCancelled: () => boolean;
      onRunStart: (index: number, size: number) => void;
      writeOutputs?: (size: number, runOptions: MeshOptions, result: MeshResult) => Promise<string[]>;
    },
  ) => Promise<MeshSweepOutcome>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  isJobCancelled: () => boolean;
  post: (msg: HostToWebview) => void;
}

export interface MeshingSweepCompleted {
  outcome: MeshSweepOutcome;
  warnings: string[];
  outputDir: string | null;
}

/**
 * The sweep job body (inside cadHost's runOwnedJob): resolve input and
 * parts/options, run each size through the sweep loop posting per-run
 * status, optionally writing each run's .msh beside the chosen folder.
 * Missing geometry throws the shared meshing sentence; the caller's catch
 * turns a cancelled job with rows into the partial result.
 */
export async function runMeshingSweepBody(
  deps: MeshingSweepBodyDeps,
  args: { sizes: number[]; outputDir?: string; docPath: string },
): Promise<MeshingSweepCompleted> {
  const input = await deps.resolveInput();
  if (!input) throw new Error("No mesh geometry available: missing STL data.");
  const { parts, options } = await deps.resolvePartsAndOptions(input);
  const warnings: string[] = [];
  const baseName = baseStemOf(args.docPath);
  const outcome = await deps.runSweep(
    args.sizes,
    options,
    (runOptions) => deps.generate(runOptions, input, parts),
    {
      warnings,
      isCancelled: deps.isJobCancelled,
      onRunStart: (index, size) => {
        deps.post({ type: "status", text: sweepRunStartText(index, size, args.sizes.length) });
      },
      writeOutputs: args.outputDir
        ? async (size, _runOptions, result) => {
            const target = path.join(args.outputDir!, sweepOutputName(baseName, size, "msh"));
            await deps.writeFile(target, Buffer.from(result.mshText, "utf8"));
            return [target];
          }
        : undefined,
    },
  );
  return { outcome, warnings, outputDir: args.outputDir ?? null };
}

export const REMESH_ADAPT_GENERATED_MESSAGE =
  "Adapting to a field needs the original FE mesh file — a freshly generated mesh carries no result fields";
export const REMESH_FILE_MODE_MESSAGE = "File mode requires a meshio-readable triangle/tetra FE mesh";
export const REMESH_NO_GEOMETRY_MESSAGE = "No geometry to generate a mesh from";
export const REMESH_UNBAKED_WARNING =
  "File mode remeshes the original FE mesh; display edits are not baked in. Use generated mode for edited geometry.";

/** File-mode remesh needs a meshio-readable FE document (OpenFOAM excluded). */
export function remeshFileModeRefusal(route: FileRoute | undefined): string | null {
  return !route || route.strategy !== "meshio" || route.format === "openfoam" ? REMESH_FILE_MODE_MESSAGE : null;
}

/** Effects of one remesh job body, injected (cadHost wires the real ones). */
export interface RemeshJobBodyDeps {
  resolveMeshInput: () => Promise<MeshGenerationInput | undefined>;
  resolveMeshPartsAndOptions: (input: MeshGenerationInput) => Promise<{ parts: Part[]; options: MeshOptions }>;
  generateMesh: (input: MeshGenerationInput, options: MeshOptions, parts: Part[]) => Promise<MeshResult>;
  readSourceFile: (file: string) => Promise<Uint8Array>;
  resolveCompanions: (file: string, format: string, bytes: Uint8Array) => Promise<MeshioCompanion[] | undefined>;
  remeshMesh: (
    bytes: Uint8Array, format: string, options: MmgOptions, name?: string, companions?: readonly MeshioCompanion[],
  ) => Promise<RemeshOutcome>;
  convertBoundary: (bytes: Uint8Array, format: string) => Promise<{ stlBytes: Uint8Array; regions?: MeshioRegionAssignment }>;
  buildParts: (stlBytes: Uint8Array, regions: MeshioRegionAssignment) => Promise<Part[]>;
  assertJobActive: () => void;
  assertTargetsAbsent: (savePath: string) => Promise<void>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  writeParts: (savePath: string, parts: Part[]) => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/**
 * The remesh job body (inside cadHost's runOwnedJob): adapt-field/generated
 * and file-mode route refusals keep the submodule wording, generated mode
 * freshly meshes the edited geometry, file mode reads the original FE
 * bytes (+ companions) with the not-baked warning when edits are unbaked,
 * then MMG → region Parts rebind → recheck targets absent → write mesh +
 * sidecar → post. Dialog, options validation and error/settled posts stay
 * with the caller.
 */
export async function runRemeshJobBody(
  deps: RemeshJobBodyDeps,
  args: {
    requestId: string;
    source: "file" | "generated";
    options: MmgOptions;
    meshOptions?: MeshOptions;
    savePath: string;
    docPath: string;
    route: FileRoute | undefined;
    hasUnbakedEdits: boolean;
    currentParts: Part[];
  },
): Promise<void> {
  const warnings: string[] = [];
  let bytes: Uint8Array;
  let format: string;
  let name: string | undefined;
  let companions: MeshioCompanion[] | undefined;
  // cad 3.21.0: adapting to a field reads the source mesh's result fields,
  // so a freshly generated mesh (which carries none) is refused with the
  // submodule's own wording rather than rebuilt fieldless.
  if (args.options.adaptField && args.source === "generated") {
    throw new Error(REMESH_ADAPT_GENERATED_MESSAGE);
  }
  if (args.source === "generated") {
    const input = await deps.resolveMeshInput();
    if (!input) throw new Error(REMESH_NO_GEOMETRY_MESSAGE);
    const resolved = await deps.resolveMeshPartsAndOptions(input);
    const generated = await deps.generateMesh(input, resolved.options, resolved.parts);
    bytes = Buffer.from(generated.mshText, "utf8");
    format = "gmsh";
    warnings.push(...(generated.warnings ?? []));
  } else {
    const refusal = remeshFileModeRefusal(args.route);
    if (refusal) throw new Error(refusal);
    bytes = await deps.readSourceFile(args.docPath);
    name = path.basename(args.docPath);
    format = args.route!.format;
    companions = await deps.resolveCompanions(args.docPath, format, bytes);
    if (args.hasUnbakedEdits) warnings.push(REMESH_UNBAKED_WARNING);
  }
  const result = await deps.remeshMesh(bytes, format, args.options, name, companions);
  const boundary = await deps.convertBoundary(result.bytes, "med");
  const built = boundary.regions ? await deps.buildParts(boundary.stlBytes, boundary.regions) : [];
  const rebound = remeshedParts(built, args.currentParts, result.regionNames);
  deps.assertJobActive();
  // Remeshing can take minutes. Recheck after it, so a file created while
  // the worker ran is not mistaken for our unused save path.
  await deps.assertTargetsAbsent(args.savePath);
  await deps.writeFile(args.savePath, result.bytes);
  await deps.writeParts(args.savePath, rebound.parts);
  deps.post(remeshResultMessage(args.requestId, result, args.savePath, [...warnings, ...result.warnings, ...rebound.warnings]));
}


export const DECOMPOSE_NO_PRIMITIVES_EXPORT_MESSAGE = "No primitives recognized — nothing to export.";
export const DECOMPOSE_NO_PRIMITIVES_SAVE_MESSAGE = "No primitives recognized — nothing to save.";

/** Effects of the decompose-file export, injected (cadHost owns dialogs + recognition). */
export interface DecomposeExportDeps {
  pickFormat: () => Promise<{ format: Extract<CadFormat, "step" | "iges" | "brep"> } | undefined>;
  pickUnit: () => Promise<DisplayUnit>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  recognizeAndEmit: () => Promise<PrimitiveEmission>;
  buildPrimitivesFile: (ops: EditOp[], format: Extract<CadFormat, "step" | "iges" | "brep">, unit: DisplayUnit) => Promise<{ bytes: Uint8Array; warnings: string[] }>;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * Primitives panel, export variant (extracted from cadHost's handle*): a
 * ONE-SHOT export — recognize each solid, emit parametric creation ops,
 * write a brand-new STEP/IGES/BREP the user opens separately. Emission is
 * computed fresh here, never trusting a client snapshot; zero recognized
 * solids refuses rather than writing an empty file.
 */
export async function runDecomposeExport(
  deps: DecomposeExportDeps,
  args: { route: FileRoute },
): Promise<void> {
  const refusal = primitiveExportRefusal(args.route, "export");
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const picked = await deps.pickFormat();
  if (!picked) return;
  const unit = await deps.pickUnit();
  await deps.promptSaveAndWrite(EXPORT_EXTENSION[picked.format], EXPORT_LABEL[picked.format], async () => {
    const emission = await deps.recognizeAndEmit();
    if (emission.ops.length === 0) {
      throw new Error(DECOMPOSE_NO_PRIMITIVES_EXPORT_MESSAGE);
    }
    const build = await deps.buildPrimitivesFile(emission.ops, picked.format, unit);
    for (const w of [...emission.warnings, ...build.warnings]) deps.postStatus(w);
    return build.bytes;
  });
}

/** Effects of the decompose save-macro variant, injected. */
export interface DecomposeSaveMacroDeps {
  recognizeAndEmit: () => Promise<PrimitiveEmission>;
  promptName: (opsCount: number, variablesCount: number) => Promise<string | undefined>;
  readLibrary: () => Promise<ScriptLibrary>;
  writeLibrary: (library: ScriptLibrary) => Promise<void>;
  refresh: () => Promise<void>;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * Primitives panel, save-macro variant (extracted from cadHost's handle*):
 * the same emission saved as a reusable parameterized macro into the
 * folder library (the file macroSaveCurrent writes, so it is runnable by
 * an agent and vice versa). The emitted script is dry-compiled against its
 * own declared defaults before saving — a broken macro never enters the
 * library silently. The caller posts the prefixed error on throw.
 */
export async function runDecomposeSaveMacro(
  deps: DecomposeSaveMacroDeps,
  args: { route: FileRoute },
): Promise<void> {
  const refusal = primitiveExportRefusal(args.route, "macros");
  if (refusal) throw new Error(refusal);
  const emission = await deps.recognizeAndEmit();
  if (emission.ops.length === 0) {
    throw new Error(DECOMPOSE_NO_PRIMITIVES_SAVE_MESSAGE);
  }
  const name = await deps.promptName(emission.ops.length, emission.variables.length);
  if (name === undefined || name.trim() === "") return; // dismissed — a quiet no-op
  const trimmed = name.trim();
  const scriptDoc: Record<string, unknown> = primitiveMacroScriptDoc(emission.variables, emission.ops);
  const probe = compileParametricScript(scriptDoc, {});
  if (probe.ops.length === 0) {
    throw new Error(primitiveMacroProbeRefusal(trimmed));
  }
  const library = await deps.readLibrary();
  const existed = Object.prototype.hasOwnProperty.call(library, trimmed);
  library[trimmed] = { name: trimmed, script: scriptDoc };
  await deps.writeLibrary(library);
  await deps.refresh();
  deps.postStatus(savedMacroMessage(trimmed, existed));
}

/** The silhouette drawing title (`<file> — <view label>`). */
export function silhouetteTitleOf(docPath: string, viewLabel: string): string {
  return `${path.basename(docPath)} — ${viewLabel}`;
}

/** Effects of the silhouette/technical-drawing export, injected. */
export interface ExportSilhouetteDeps {
  pickView: () => Promise<SilhouetteViewChoice | undefined>;
  pickLayersFilter: (route: FileRoute) => Promise<unknown> | unknown;
  pickUnit: () => Promise<DisplayUnit>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  exportSilhouette: (source: CompareSource, options: SvgSilhouetteOptions) => Promise<SvgSilhouetteResult>;
  annotations: () => unknown;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * File ▸ Export Silhouette SVG/DXF… and Export Technical Drawing…
 * (extracted from cadHost's handleExportSilhouette; the drawing variant
 * shares this flow — the pipeline solves hidden-line removal rather than
 * tracing an outline). View pick, layer filter and unit pick precede the
 * save prompt; a dismissed view pick cancels the export entirely.
 */
export async function runExportSilhouette(
  deps: ExportSilhouetteDeps,
  args: { docPath: string; route: FileRoute; format: "svg" | "dxf"; hiddenLines: boolean },
): Promise<void> {
  const refusal = silhouetteRefusal(args.route, args.format);
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const picked = await deps.pickView();
  if (!picked) return; // the primary choice — Escape cancels the export
  const layerFilter = await deps.pickLayersFilter(args.route);
  if (layerFilter === null) return;
  const unit = await deps.pickUnit();
  await deps.promptSaveAndWrite(args.format, args.format === "dxf" ? "DXF Drawing" : "SVG Drawing", async () => {
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    for (const w of scadWarnings) deps.postStatus(w);
    const bytes = src.bytes;
    const source = compareSourceOf(
      args.route, bytes, src.format, deps.tailOps(),
      args.route.format === "gltf" ? await deps.gltfBuffers(bytes) : undefined,
    );
    const result = await deps.exportSilhouette(source, {
      direction: picked.direction,
      up: picked.up,
      unit,
      title: silhouetteTitleOf(args.docPath, picked.label),
      format: args.format,
      annotations: deps.annotations() as SvgSilhouetteOptions["annotations"],
      hiddenLines: args.hiddenLines,
      ...(layerFilter ? { layerFilter: layerFilter as SvgSilhouetteOptions["layerFilter"] } : {}),
    });
    for (const warning of result.warnings) deps.postStatus(warning);
    return Buffer.from(silhouetteContentOf(result, args.format), "utf8");
  });
}

/**
 * The kernel compare-source for a drawing export: B-rep sources replay the
 * tail; glTF carries its external buffers; other mesh formats pass through
 * as their own kind. `external` is resolved by the caller (glTF only).
 */
export function compareSourceOf(
  route: FileRoute,
  bytes: Uint8Array,
  srcFormat: string,
  ops: EditOp[],
  external?: GltfExternalBuffers,
): CompareSource {
  return route.strategy === "occt"
    ? { kind: "brep", bytes, format: srcFormat as Extract<CompareSource, { kind: "brep" }>["format"], ops }
    : route.format === "gltf"
      ? { kind: "gltf", bytes, externalBuffers: external }
      : { kind: route.format as "stl" | "obj" | "ply", bytes };
}

export const SHEET_SECTION_LAYER_NOTE = "Section views cannot combine with a layer filter — drawing unfiltered.";

/** Effects of the drawing-sheet export, injected (cadHost owns the picks). */
export interface ExportSheetDeps {
  pickFormat: () => Promise<{ format: "svg" | "dxf" | "pdf" } | undefined>;
  pickPaper: () => Promise<{ paper: PaperSize } | undefined>;
  pickSectionChoice: () => Promise<{ section: boolean } | undefined>;
  pickSectionParent: () => Promise<{ view: "front" | "top" | "right" | "iso-ftr" } | undefined>;
  pickSectionAxis: () => Promise<{ normal: [number, number, number] } | undefined>;
  promptOffset: () => Promise<string | undefined>;
  promptLabel: () => Promise<string | undefined>;
  pickLayersFilter: (route: FileRoute) => Promise<unknown> | unknown;
  pickHoleCallouts: () => Promise<{ holeCallouts: boolean } | undefined>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  exportDrawingSheet: (source: CompareSource, options: DrawingSheetOptions) => Promise<DrawingSheetResult>;
  annotations: () => DimensionSource[];
  today: () => string;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * File ▸ Export Drawing Sheet… (extracted from cadHost's handleExportSheet):
 * format → paper → optional section (parent/axis/offset/label; sections
 * skip the layer filter, which the kernel refuses to combine) → hole
 * callouts (B-rep only) → save prompt → sheet. Deliberately no unit pick
 * (the scale ratio must stay in real mm). Any dismissed pick writes
 * nothing.
 */
export async function runExportSheet(
  deps: ExportSheetDeps,
  args: { modelPath: string; route: FileRoute },
): Promise<void> {
  const refusal = drawingSheetRefusal(args.route);
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const formatPick = await deps.pickFormat();
  if (!formatPick) return;
  const paperPick = await deps.pickPaper();
  if (!paperPick) return;
  const format = formatPick.format;
  const name = path.basename(args.modelPath);
  // cad 4.0.0's named section views (roadmap item 37a): one section per
  // export through native picks — parent view, cutting-plane axis and
  // offset. Sections cannot combine with a layer filter (the kernel
  // refuses), so choosing one skips the layer pick below.
  let sheetSections: SheetSectionSpec[] | undefined;
  const sectionPick = await deps.pickSectionChoice();
  if (!sectionPick) return;
  if (sectionPick.section) {
    const parentPick = await deps.pickSectionParent();
    if (!parentPick) return;
    const axisPick = await deps.pickSectionAxis();
    if (!axisPick) return;
    const offsetText = await deps.promptOffset();
    if (offsetText === undefined) return;
    const offset = parseSectionOffset(offsetText);
    if (offset === null) {
      deps.postError(sectionOffsetRefusal(offsetText));
      return;
    }
    const labelText = await deps.promptLabel();
    if (labelText === undefined) return;
    sheetSections = sheetSectionOf({ labelText, view: parentPick.view, normal: axisPick.normal, offset });
    deps.postStatus(SHEET_SECTION_LAYER_NOTE);
  }
  // Drawing sheets resolve the layer filter from the sheet form's layer
  // checkboxes upstream; KKSS's sheet flow has no such form, so offer the
  // same All/Visible/Named pick as the silhouette path.
  const sheetLayerFilter = sheetSections ? undefined : await deps.pickLayersFilter(args.route);
  if (sheetLayerFilter === null) return;
  // cad 3.28.0's hole callouts need the B-rep's cylindrical faces, so the
  // quick-pick is B-rep only (mesh sources keep the plain sheet path).
  const holePick =
    args.route.strategy === "occt" ? await deps.pickHoleCallouts() : undefined;
  if (args.route.strategy === "occt" && !holePick) return;
  await deps.promptSaveAndWrite(format, format === "dxf" ? "DXF Drawing" : format === "pdf" ? "PDF Drawing" : "SVG Drawing", async () => {
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    for (const w of scadWarnings) deps.postStatus(w);
    const bytes = src.bytes;
    const source = compareSourceOf(
      args.route, bytes, src.format, deps.tailOps(),
      args.route.format === "gltf" ? await deps.gltfBuffers(bytes) : undefined,
    );
    const result = await deps.exportDrawingSheet(source, drawingSheetOptionsOf({
      views: drawingSheetViews(),
      format,
      paper: paperPick.paper,
      annotations: deps.annotations(),
      layerFilter: sheetLayerFilter as LayerDrawSubset[] | undefined,
      sections: sheetSections,
      holeCallouts: holePick?.holeCallouts,
      title: name,
      date: deps.today(),
    }));
    for (const warning of result.warnings) deps.postStatus(warning);
    deps.postStatus(drawingSheetStatusText(result));
    return Buffer.from(result.content, "utf8");
  });
}

export const EXPORT_OVER_SOURCE_MESSAGE = "Choose another file name: this is the file you have open.";

/** Effects of the model export, injected (cadHost owns picks + the view relay). */
export interface ExportModelDeps {
  pickTarget: () => Promise<{ format: CadFormat } | undefined>;
  pickUnitFor: (format: CadFormat) => Promise<DisplayUnit>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  exportBRep: (
    bytes: Uint8Array, srcFormat: string, targetFormat: BRepExportFormat,
    ops: EditOp[], unit: DisplayUnit,
  ) => Promise<Uint8Array>;
  requestMeshFromView: (format: CadFormat, unit: DisplayUnit) => Promise<{ data: string; binary: boolean }>;
  postStatus: (text: string) => void;
}

/**
 * File ▸ Export Model… (extracted from cadHost's handleExport): format pick
 * (no targets = quiet no-op), unit pick only for unit-convertible targets,
 * then B-rep targets go through the kernel while mesh targets are
 * serialised in the webview and relayed back through the pending-export
 * round trip.
 */
export async function runExportModel(
  deps: ExportModelDeps,
  args: { modelPath: string; route: FileRoute },
): Promise<void> {
  const picked = await deps.pickTarget();
  if (!picked) return;
  const targetFormat = picked.format;
  const unit = await deps.pickUnitFor(targetFormat);
  await deps.promptSaveAndWrite(EXPORT_EXTENSION[targetFormat], EXPORT_LABEL[targetFormat], async (savePath) => {
    if (isBRepExportTarget(targetFormat)) {
      // The edits stay in the sidecar, so they would be applied again on top of themselves.
      if (path.resolve(savePath) === path.resolve(args.modelPath)) throw new Error(EXPORT_OVER_SOURCE_MESSAGE);
      const scadWarnings: string[] = [];
      const src = await deps.readOcctSource(scadWarnings);
      for (const w of scadWarnings) deps.postStatus(w);
      return deps.exportBRep(
        src.bytes, src.format,
        targetFormat,
        deps.tailOps(), unit,
      );
    }
    // Mesh targets are serialized in the webview (it holds the Three.js
    // model) and relayed back via exportResult/exportError.
    const result = await deps.requestMeshFromView(targetFormat, unit);
    return result.binary ? Buffer.from(result.data, "base64") : Buffer.from(result.data, "utf8");
  });
}

export const blankModelFailedText = (message: string): string => `New blank model failed: ${message}`;
export const savePreprocessDefaultPath = (modelPath: string): string =>
  path.join(path.dirname(modelPath), `${path.basename(modelPath).replace(/\.[^.]+$/, "")}.preprocess.zip`);
export const preprocessSavedText = (savePath: string): string => `Saved preprocess archive to ${savePath}`;
export const savePreprocessFailedText = (message: string): string => `Save preprocess failed: ${message}`;
export const loadPreprocessFailedText = (message: string): string => `Load preprocess failed: ${message}`;

/** Reference identity can't survive the worker RPC — compare parts by value. */
export function partsEqualByJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Effects of the blank-model creation, injected. */
export interface NewBlankModelDeps {
  showSaveDialog: (defaultPath: string) => Promise<string | undefined>;
  defaultPath: () => string;
  exists: (file: string) => Promise<boolean>;
  buildEmpty: () => Promise<Uint8Array>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  allowRootDir: (dir: string) => void;
  onOpenRequest: (path: string) => void;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * File ▸ New Blank Model… (extracted from cadHost's dialog): creates an
 * empty B-rep compound at a save-dialog path and opens it. The destination
 * extension must route, and an existing file is refused by name — blanking
 * a model would leave its edits replaying against an empty base.
 */
export async function runNewBlankModel(deps: NewBlankModelDeps): Promise<void> {
  try {
    const destPath = await deps.showSaveDialog(deps.defaultPath());
    if (!destPath) return;
    // The dialog's filter is advisory on some platforms, so verify the
    // extension actually routes.
    const routeRefusal = blankModelRouteRefusal(routeFile(destPath), destPath);
    if (routeRefusal) {
      deps.postError(routeRefusal);
      return;
    }
    if (await deps.exists(destPath)) {
      deps.postError(blankModelExistsMessage(destPath));
      return;
    }
    // The same pipeline function decompose_to_primitives goes through; an
    // empty op list is a supported input.
    const bytes = await deps.buildEmpty();
    await deps.writeFile(destPath, bytes);
    deps.allowRootDir(path.dirname(destPath));
    deps.postStatus(BLANK_MODEL_CREATED_MESSAGE);
    deps.onOpenRequest(destPath);
  } catch (err) {
    deps.postError(blankModelFailedText((err as Error).message));
  }
}

/** Effects of stored-selector healing, injected. */
export interface HealPartSelectorsDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  resolveSelectors: (
    bytes: Uint8Array, format: string, ops: EditOp[], parts: Part[],
  ) => Promise<{ parts: Part[]; warnings: string[] }>;
  currentParts: () => Part[];
  applyHealedParts: (parts: Part[]) => Promise<void>;
  isCurrent: () => boolean;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * Re-resolve stored Part selectors against the current model (extracted
 * from cadHost's on-open heal): a query that still hits gets exact ids
 * back; one whose producing op changed kind freezes on cached ids with a
 * status line. Persisted only when the healed parts differ by value. The
 * caller's catch shape (epoch-guarded prefixed error) stays here.
 */
export async function runHealPartSelectors(deps: HealPartSelectorsDeps): Promise<void> {
  try {
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    for (const w of scadWarnings) deps.postStatus(w);
    const selected = await deps.resolveSelectors(src.bytes, src.format, deps.tailOps(), deps.currentParts());
    if (!deps.isCurrent()) return; // document changed while resolving
    if (!partsEqualByJson(selected.parts, deps.currentParts())) {
      await deps.applyHealedParts(selected.parts);
    }
    for (const warning of selected.warnings) deps.postStatus(warning);
  } catch (err) {
    if (!deps.isCurrent()) return;
    deps.postError(`Could not resolve stored selectors: ${(err as Error).message}`);
  }
}

/** Effects of saving a preprocess archive, injected. */
export interface SavePreprocessDeps {
  showSaveDialog: (defaultPath: string) => Promise<string | undefined>;
  readSource: () => Promise<Uint8Array>;
  readOptionalSidecar: (key: "parts" | "layers" | "annotations" | "edits" | "meshOptions" | "scadOverrides") => Promise<string | undefined>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  postStatus: (text: string) => void;
  postError: (message: string) => void;
}

/**
 * File ▸ Save Preprocess… (extracted from cadHost's handle*): bundles the
 * source plus whichever sidecars exist into one `.zip`. Inclusion is
 * purely file-existence-driven — a sidecar never created is omitted, never
 * an error. Callers flush debounced sidecar writes first.
 */
export async function runSavePreprocess(
  deps: SavePreprocessDeps,
  args: { modelPath: string },
): Promise<void> {
  const sourceName = path.basename(args.modelPath);
  const savePath = await deps.showSaveDialog(savePreprocessDefaultPath(args.modelPath));
  if (!savePath) return;
  try {
    const [source, parts, layers, annotations, edits, meshOptions, scadOverrides] = await Promise.all([
      deps.readSource(),
      deps.readOptionalSidecar("parts"),
      deps.readOptionalSidecar("layers"),
      deps.readOptionalSidecar("annotations"),
      deps.readOptionalSidecar("edits"),
      deps.readOptionalSidecar("meshOptions"),
      // cad 3.16.0: the Customizer's defines travel with the archive, so a
      // restored `.scad` opens with the same geometry rather than reverting
      // to the authored defaults.
      deps.readOptionalSidecar("scadOverrides"),
    ]);
    const zipBytes = buildPreprocessZip({
      sourceName, source, parts, layers, annotations, edits, meshOptions, scadOverrides,
    });
    await deps.writeFile(savePath, zipBytes);
    deps.postStatus(preprocessSavedText(savePath));
  } catch (err) {
    deps.postError(savePreprocessFailedText((err as Error).message));
  }
}

/** Effects of loading a preprocess archive, injected (cadHost owns sidecar IO). */
export interface LoadPreprocessDeps {
  pickArchive: () => Promise<string | undefined>;
  readFile: (file: string) => Promise<Uint8Array>;
  showSaveDialog: (args: { defaultPath: string; extension: string }) => Promise<string | undefined>;
  writeSource: (destPath: string, bytes: Uint8Array) => Promise<void>;
  allowRootDir: (dir: string) => void;
  writePartsSidecar: (destPath: string, partsText: string) => Promise<void>;
  writeLayersSidecar: (destPath: string, layersText: string) => Promise<void>;
  writeAnnotationsSidecar: (destPath: string, annotationsText: string) => Promise<void>;
  writeEditsSidecar: (destPath: string, editsText: string) => Promise<void>;
  writeMeshOptionsSidecar: (destPath: string, meshOptionsText: string) => Promise<void>;
  writeScadOverridesSidecar: (destPath: string, scadOverridesText: string) => Promise<void>;
  onOpenRequest: (path: string) => void;
  postError: (message: string) => void;
}

/**
 * File ▸ Load Preprocess… (extracted from cadHost's dialog): restores a
 * `.zip` next to a chosen destination and opens it. The destination
 * extension is checked against the archive's own source format — the save
 * dialog's filter is advisory on some platforms.
 */
export async function runLoadPreprocess(deps: LoadPreprocessDeps): Promise<void> {
  const zipPath = await deps.pickArchive();
  if (!zipPath) return;
  try {
    const contents = readPreprocessZip(await deps.readFile(zipPath));
    const sourceName = contents.manifest.source;
    const ext = sourceName.slice(sourceName.lastIndexOf(".") + 1);
    const destPath = await deps.showSaveDialog({
      defaultPath: path.join(path.dirname(zipPath), sourceName),
      extension: ext,
    });
    if (!destPath) return;
    const routeRefusal = preprocessRouteRefusal(sourceName, routeFile(sourceName), destPath, routeFile(destPath));
    if (routeRefusal) {
      deps.postError(routeRefusal);
      return;
    }
    await deps.writeSource(destPath, contents.source);
    deps.allowRootDir(path.dirname(destPath));
    if (contents.parts !== undefined) await deps.writePartsSidecar(destPath, contents.parts);
    if ((contents as { layers?: string }).layers !== undefined) {
      await deps.writeLayersSidecar(destPath, (contents as { layers: string }).layers);
    }
    if (contents.annotations !== undefined) await deps.writeAnnotationsSidecar(destPath, contents.annotations);
    if (contents.edits !== undefined) await deps.writeEditsSidecar(destPath, contents.edits);
    if (contents.meshOptions !== undefined) await deps.writeMeshOptionsSidecar(destPath, contents.meshOptions);
    // cad 3.16.0: rehydrate the Customizer defines, parsed through the
    // sidecar's own validator so a hand-edited archive cannot inject a
    // non-ScadValue or an unknown parameter name.
    if (contents.scadOverrides !== undefined) await deps.writeScadOverridesSidecar(destPath, contents.scadOverrides);
    deps.onOpenRequest(destPath);
  } catch (err) {
    deps.postError(loadPreprocessFailedText((err as Error).message));
  }
}

/** Effects of the mesh-operations save flow, injected. */
export interface MeshioOpsSaveFlowDeps {
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readSource: () => Promise<Uint8Array>;
  runOps: (bytes: Uint8Array, format: string, ops: MeshioOpSpec[], ext: string) => Promise<{
    bytes: Uint8Array;
    steps: Array<{ op: string; applied: boolean; detail: string }>;
    warnings: string[];
  }>;
  postStatus: (text: string) => void;
}

/**
 * The mesh-operations save flow (extracted from cadHost's handleMeshioOps):
 * runs the validated ops over the source and writes the result to a NEW
 * file at a save-dialog-chosen path in the source's own extension family
 * (compound `.post.msh` falls back to the bare route format). The source
 * is never modified. Returns the per-step report, or null when the save
 * dialog was dismissed (a quiet no-op, never an error).
 */
export async function runMeshioOpsSaveFlow(
  deps: MeshioOpsSaveFlowDeps,
  args: { modelPath: string; route: FileRoute; ops: MeshioOpSpec[] },
): Promise<MeshioOpsStepReport | null> {
  const extKey = matchExtension(args.modelPath) ?? args.route.format;
  const ext = meshioOpsExtension(extKey, args.route.format);
  let report: MeshioOpsStepReport | null = null;
  await deps.promptSaveAndWrite(ext, `${args.route.format.toUpperCase()} Mesh`, async () => {
    const sourceBytes = await deps.readSource();
    const result = await deps.runOps(sourceBytes, args.route.format, args.ops, ext);
    report = { steps: result.steps, warnings: result.warnings };
    for (const step of result.steps) deps.postStatus(meshOpStepText(step));
    for (const warning of result.warnings) deps.postStatus(warning);
    return result.bytes;
  });
  return report;
}

/** Panel handlers live in cadPanels.ts (split at the module-size ceiling). */
export * from "./cadPanels";
/** Document-load pipelines live in cadLoaders.ts. */
export * from "./cadLoaders";