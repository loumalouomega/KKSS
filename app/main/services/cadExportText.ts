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
import { exportTargetsFor, EXPORT_EXTENSION, EXPORT_LABEL } from "../../../cad/src/exportTargets";
import { COMPARABLE_MESH_FORMATS, DISPLAY_ONLY_MESH_FORMATS, displayOnlyMeshMessage, type CadFormat, type FileRoute, type MeshParseFormat } from "../../../cad/src/fileRouter";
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

/** Default save path for a promptSaveAndWrite export: `<stem>.<ext>` beside the model. */
export function exportDefaultPathOf(modelPath: string, ext: string): string {
  return path.join(path.dirname(modelPath), `${baseStemOf(modelPath)}.${ext}`);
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
}): Extract<HostToWebview, { type: "geometry" }> {
  return {
    type: "geometry",
    autoFit: args.autoFit,
    opOutcomes: args.opOutcomes,
    guideIds: args.guideIds,
    opBuckets: args.opBuckets,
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
      // cad 1.2.6 classifies patch-seam edges so the viewer can hide them.
      smooth: e.smooth,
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
export function drawingSheetFormatChoices(): Array<{ label: string; description: string; format: "svg" | "dxf" }> {
  return [
    { label: "SVG", description: "vector drawing, prints at the sheet's physical size", format: "svg" },
    { label: "DXF", description: "layers 0 / HIDDEN / DIMENSIONS / BORDER / TITLE", format: "dxf" },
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
  format: "svg" | "dxf";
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

export const MESH_DEVIATION_UNSUPPORTED_MESSAGE = "Unsupported file type.";
export const MESH_DEVIATION_NO_INPUT_MESSAGE = "No mesh geometry available: missing STL data.";
export const MESH_DEVIATION_NO_REFERENCE_MESSAGE = "No reference surface available for this source.";
export const MESH_DEVIATION_NO_CORNERS_MESSAGE = "The deviation worker returned no per-corner boundary data.";

/** The `meshDeviationResult` post (caller guarantees corners are present). */
export function meshDeviationMessage(
  requestId: string,
  result: MeshDeviationResult,
  tolerance: number,
): Extract<HostToWebview, { type: "meshDeviationResult" }> {
  const corners = result.corners!;
  return {
    type: "meshDeviationResult",
    requestId,
    report: result.report,
    positions: encodeBuffer(corners.positions),
    distances: encodeBuffer(corners.distances),
    max: deviationMaxOf(corners.distances, tolerance),
  };
}

/** Effects of one mesh-deviation request, injected (cadHost wires the real ones). */
export interface MeshDeviationDeps {
  resolveInput: () => Promise<MeshGenerationInput | undefined>;
  resolvePartsAndOptions: (input: MeshGenerationInput) => Promise<{ parts: Part[]; options: MeshOptions }>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  measureDeviation: (
    reference: DeviationReference, input: MeshGenerationInput, options: MeshOptions, parts: Part[],
  ) => Promise<MeshDeviationResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One mesh-deviation request (extracted from cadHost's branch): resolve the
 * viewer mesh input, pick the reference surface (the B-rep source replayed
 * with its unbaked tail for OCCT documents, the STL itself for mesh
 * sources, refused otherwise), measure, then post warnings + the result.
 * The epoch guard is consulted at the original points; the error post
 * stays with the caller, which owns the epoch.
 */
export async function runMeshDeviation(
  deps: MeshDeviationDeps,
  args: { requestId: string; tolerance: number; route: FileRoute | undefined },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  const input = await deps.resolveInput();
  if (!deps.isCurrent()) return;
  if (!input) throw new Error(MESH_DEVIATION_NO_INPUT_MESSAGE);
  const { parts, options } = await deps.resolvePartsAndOptions(input);
  if (!deps.isCurrent()) return;

  const scadWarnings: string[] = [];
  let reference: DeviationReference;
  if (args.route.strategy === "occt") {
    const src = await deps.readOcctSource(scadWarnings);
    reference = {
      kind: "brep",
      bytes: src.bytes,
      format: src.format as Extract<DeviationReference, { kind: "brep" }>["format"],
      ops: deps.tailOps(),
    };
  } else if (input.kind === "stl") {
    reference = { kind: "stl", stlBytes: input.stlBytes };
  } else {
    throw new Error(MESH_DEVIATION_NO_REFERENCE_MESSAGE);
  }
  const result = await deps.measureDeviation(reference, input, options, parts);
  if (!deps.isCurrent()) return;
  for (const warning of [...scadWarnings, ...result.warnings]) {
    deps.post({ type: "status", text: warning });
  }
  if (!result.corners) throw new Error(MESH_DEVIATION_NO_CORNERS_MESSAGE);
  deps.post(meshDeviationMessage(args.requestId, result, args.tolerance));
}

export const FLOW_VOLUME_ROUTE_MESSAGE = "Flow volume extraction needs a B-rep source.";
export const FLOW_VOLUME_SAME_PATH_MESSAGE =
  "Choose a different name — the flow volume is written as a new file, never over the source.";

/** Flow-volume extraction is B-rep only (the panel hides the row for mesh). */
export function flowVolumeRouteRefusal(route: FileRoute | undefined): string | null {
  return !route || route.strategy !== "occt" ? FLOW_VOLUME_ROUTE_MESSAGE : null;
}

/** The save dialog's default: `<stem>-flow-volume.step` beside the source. */
export function flowVolumeDefaultPath(docPath: string): string {
  return path.join(path.dirname(docPath), `${baseStemOf(docPath)}-flow-volume.step`);
}

/** The extracted volume is a NEW file — never over the source document. */
export function flowVolumeSamePathRefusal(savePath: string, docPath: string): string | null {
  return savePath === docPath ? FLOW_VOLUME_SAME_PATH_MESSAGE : null;
}

/** The completion status line (volume at 4 significant figures). */
export function flowVolumeStatusText(savePath: string, result: FlowVolumeResult): string {
  return `Flow volume (${result.facts.mode}) written to ${savePath} — ${result.parts.length} role-set Part(s), volume ${Number(result.facts.volume.toPrecision(4))} mm³.`;
}

/** Effects of one flow-volume extraction, injected (cadHost wires the real ones). */
export interface FlowVolumeExtractDeps {
  showSaveDialog: (defaultPath: string) => Promise<string | undefined>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  extract: (bytes: Uint8Array, format: string, ops: EditOp[], options: FlowVolumeOptions) => Promise<FlowVolumeResult>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  writeParts: (savePath: string, parts: Part[]) => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/**
 * One flow-volume extraction (extracted from cadHost's branch): B-rep gate,
 * save dialog (declining writes nothing), never-over-the-source refusal,
 * kernel extraction over the plane-resolved replay tail, then the STEP +
 * role-set Parts sidecar and the status posts. The error post stays with
 * the caller.
 */
export async function runFlowVolumeExtract(
  deps: FlowVolumeExtractDeps,
  args: { docPath: string; route: FileRoute | undefined; options: FlowVolumeOptions },
): Promise<void> {
  const refusal = flowVolumeRouteRefusal(args.route);
  if (refusal) throw new Error(refusal);
  const savePath = await deps.showSaveDialog(flowVolumeDefaultPath(args.docPath));
  if (!savePath) return;
  const samePath = flowVolumeSamePathRefusal(savePath, args.docPath);
  if (samePath) throw new Error(samePath);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  const result = await deps.extract(src.bytes, src.format, deps.tailOps(), args.options);
  await deps.writeFile(savePath, result.bytes);
  await deps.writeParts(savePath, result.parts);
  for (const w of [...scadWarnings, ...result.warnings]) deps.post({ type: "status", text: w });
  deps.post({ type: "status", text: flowVolumeStatusText(savePath, result) });
}

export const CLASH_ROUTE_MESSAGE =
  "Clash detection needs a B-rep source; mesh sources have no exact boolean geometry to intersect.";
export const CLASH_CLEARANCE_MESSAGE = "Clearance must be a number >= 0 (mm).";

/** Clash detection is an exact-boolean concept: B-rep sources only. */
export function clashRouteRefusal(route: FileRoute | undefined): string | null {
  return !route || route.strategy !== "occt" ? CLASH_ROUTE_MESSAGE : null;
}

/**
 * cad 3.16.0's clearance guard (provider.ts's own): an unusable value must
 * never reach the kernel as NaN — refused up front.
 */
export function clashClearanceRefusal(minClearance: number | undefined): string | null {
  return minClearance !== undefined && !(Number.isFinite(minClearance) && minClearance >= 0)
    ? CLASH_CLEARANCE_MESSAGE
    : null;
}

/**
 * One clash operand (mirrors checkInterferenceTool's resolveOperand):
 * volumes only; unknown or volume-less degrades to a warning, never a throw.
 */
export function clashOperandVolumes(
  parts: readonly Part[],
  label: "A" | "B",
  partName: string,
): { volumes: string[]; warning?: string } {
  const part = parts.find((p) => p.name === partName);
  if (!part) return { volumes: [], warning: `Part "${partName}" (operand ${label}) not found.` };
  if (part.volumes.length === 0) {
    return { volumes: [], warning: `Part "${partName}" (operand ${label}) has no assigned solids (volumes).` };
  }
  return { volumes: part.volumes };
}

/** The all-pairs gate: at least two Parts with assigned solids are needed. */
export function clashAllUsableRefusal(usableCount: number): string | null {
  if (usableCount === 0) return "No Parts with assigned solids — assign solids to at least two Parts first.";
  if (usableCount === 1) return "Only one Part has assigned solids — at least two are needed to check for clashes.";
  return null;
}

/**
 * The bounded-run options object, present only when the caller named a
 * budget or a clearance (cad 2.5.0/3.16.0); pairs past the budget come back
 * `unchecked` and are never reported clash-free.
 */
export function clashAllOptionsOf(args: {
  maxPairs?: number;
  maxBooleans?: number;
  minClearance?: number;
}): InterferenceAllOptions | undefined {
  return args.maxPairs !== undefined || args.maxBooleans !== undefined || args.minClearance !== undefined
    ? {
        maxPairs: args.maxPairs,
        maxBooleans: args.maxBooleans,
        ...(args.minClearance !== undefined ? { minClearance: args.minClearance } : {}),
      }
    : undefined;
}

/** The pair-count guard sentence (one row per pair, checked or not). */
export function clashPairCountRefusal(partCount: number, actualPairs: number): string | null {
  const expected = (partCount * (partCount - 1)) / 2;
  return actualPairs !== expected
    ? `Interference pipeline returned ${actualPairs} pair(s) for ${partCount} part(s) — expected ${expected}.`
    : null;
}

/** Pair rows named in the kernel's i<j enumeration order. */
export function clashAllNamedPairs(
  pairs: readonly InterferencePairResult[],
  names: readonly string[],
): Array<InterferencePairResult & { partA: string; partB: string }> {
  const named: Array<InterferencePairResult & { partA: string; partB: string }> = [];
  for (let x = 0, n = 0; x < names.length; x++) {
    for (let y = x + 1; y < names.length; y++, n++) {
      named.push({ ...pairs[n], partA: names[x], partB: names[y] });
    }
  }
  return named;
}

/** The `clashCheckAllResult` post (partial iff the budget left pairs unchecked). */
export function clashAllMessage(
  requestId: string,
  result: InterferenceAllSummary,
  named: Array<InterferencePairResult & { partA: string; partB: string }>,
): Extract<HostToWebview, { type: "clashCheckAllResult" }> {
  return {
    type: "clashCheckAllResult",
    requestId,
    pairs: named,
    warnings: result.warnings,
    totalPairs: result.totalPairs,
    checkedPairs: result.checkedPairs,
    screenedPairs: result.screenedPairs,
    partial: result.uncheckedCount > 0,
  };
}

/** Effects of the single-pair clash check, injected (cadHost wires the real ones). */
export interface ClashCheckDeps {
  readParts: () => Promise<Part[]>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  checkInterference: (
    bytes: Uint8Array, format: string, ops: EditOp[], a: string[], b: string[], minClearance?: number,
  ) => Promise<InterferenceResult>;
  post: (msg: HostToWebview) => void;
}

/**
 * One single-pair clash check (extracted from cadHost's branch): B-rep +
 * clearance gates, operand resolution degrading to warnings + an empty
 * result, then the boolean over the replayed tail with unresolved-id
 * status lines. The error post stays with the caller.
 */
export async function runClashCheck(
  deps: ClashCheckDeps,
  args: { requestId: string; route: FileRoute | undefined; partA: string; partB: string; minClearance?: number },
): Promise<void> {
  const routeRefusal = clashRouteRefusal(args.route);
  if (routeRefusal) throw new Error(routeRefusal);
  const clearanceRefusal = clashClearanceRefusal(args.minClearance);
  if (clearanceRefusal) throw new Error(clearanceRefusal);

  const warnings: string[] = [];
  const resolveOperand = async (label: "A" | "B", partName: string): Promise<string[]> => {
    const { volumes, warning } = clashOperandVolumes(await deps.readParts(), label, partName);
    if (warning) warnings.push(warning);
    return volumes;
  };
  const [idsA, idsB] = await Promise.all([
    resolveOperand("A", args.partA),
    resolveOperand("B", args.partB),
  ]);
  if (idsA.length === 0 || idsB.length === 0) {
    for (const w of warnings) deps.post({ type: "status", text: w });
    deps.post({
      type: "clashCheckResult",
      requestId: args.requestId,
      result: { hasOverlap: false, overlapVolume: 0, unresolvedA: [], unresolvedB: [] },
    });
    return;
  }
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.checkInterference(
    src.bytes, src.format, deps.tailOps(), idsA, idsB,
    ...(args.minClearance !== undefined ? [args.minClearance] : []),
  );
  for (const w of warnings) deps.post({ type: "status", text: w });
  if (result.unresolvedA.length > 0) {
    deps.post({ type: "status", text: `Operand A: unresolved id(s) ${result.unresolvedA.join(", ")}.` });
  }
  if (result.unresolvedB.length > 0) {
    deps.post({ type: "status", text: `Operand B: unresolved id(s) ${result.unresolvedB.join(", ")}.` });
  }
  deps.post({ type: "clashCheckResult", requestId: args.requestId, result });
}

/** Effects of the all-pairs clash check, injected (cadHost wires the real ones). */
export interface ClashCheckAllDeps {
  readParts: () => Promise<Part[]>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  checkInterferenceAll: (
    bytes: Uint8Array, format: string, ops: EditOp[], groups: string[][], options?: InterferenceAllOptions,
  ) => Promise<InterferenceAllSummary>;
  post: (msg: HostToWebview) => void;
}

/**
 * The all-pairs clash check (extracted from cadHost's branch): same gates,
 * every Part with volumes, one parse/replay total, the pair-count guard,
 * then warnings and the named result. The error post stays with the caller.
 */
export async function runClashCheckAll(
  deps: ClashCheckAllDeps,
  args: { requestId: string; route: FileRoute | undefined; maxPairs?: number; maxBooleans?: number; minClearance?: number },
): Promise<void> {
  const routeRefusal = clashRouteRefusal(args.route);
  if (routeRefusal) throw new Error(routeRefusal);
  const clearanceRefusal = clashClearanceRefusal(args.minClearance);
  if (clearanceRefusal) throw new Error(clearanceRefusal);

  const parts = await deps.readParts();
  const usable = parts.filter((p) => p.volumes.length > 0);
  const usableRefusal = clashAllUsableRefusal(usable.length);
  if (usableRefusal) throw new Error(usableRefusal);

  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.checkInterferenceAll(
    src.bytes, src.format, deps.tailOps(),
    usable.map((p) => p.volumes),
    clashAllOptionsOf(args),
  );
  const countRefusal = clashPairCountRefusal(usable.length, result.pairs.length);
  if (countRefusal) throw new Error(countRefusal);
  for (const w of result.warnings) deps.post({ type: "status", text: w });
  deps.post(clashAllMessage(args.requestId, result, clashAllNamedPairs(result.pairs, usable.map((p) => p.name))));
}

/** The shared B-rep-only gate of the analytic panel handlers, refusal wording per handler. */
export function occtRouteRefusal(route: FileRoute | undefined, message: string): string | null {
  return !route || route.strategy !== "occt" ? message : null;
}

export const HOLE_TABLE_ROUTE_MESSAGE = "Hole tables enumerate analytic B-rep cylinder faces; mesh sources have none.";
export const MEASURE_EXACT_ROUTE_MESSAGE =
  "Exact measurement requires a B-rep source; mesh sources have no host-side geometry to re-derive it from.";
export const BOM_ROUTE_MESSAGE =
  "BOM rows are computed for B-rep sources on the host; mesh sources have no per-part rows to compute.";
export const BOM_NO_PARTS_WARNING = "No parts defined on this document.";

/** The `holeTableResult` post (source warnings ride along as well as posted). */
export function holeTableMessage(
  requestId: string,
  result: { rows: HoleTableRow[]; warnings: string[] },
  sourceWarnings: readonly string[],
): Extract<HostToWebview, { type: "holeTableResult" }> {
  return { type: "holeTableResult", requestId, rows: result.rows, warnings: [...sourceWarnings, ...result.warnings] };
}

/** The empty-parts `bomResult` short-circuit post. */
export function bomEmptyMessage(requestId: string): Extract<HostToWebview, { type: "bomResult" }> {
  return { type: "bomResult", requestId, rows: [], warnings: [BOM_NO_PARTS_WARNING] };
}

/** Effects of the hole-table handler's source read, injected. */
export interface OcctPanelDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  post: (msg: HostToWebview) => void;
}

/** Effects of the hole-table computation, injected (cadHost wires the real ones). */
export interface HoleTableDeps extends OcctPanelDeps {
  computeHoleTable: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<{ rows: HoleTableRow[]; warnings: string[] }>;
}

/**
 * One hole-table request (extracted from cadHost's branch): B-rep gate,
 * source warnings posted as status and merged into the result, rows from
 * the kernel over the replayed tail. The error post stays with the caller.
 */
export async function runHoleTable(
  deps: HoleTableDeps,
  args: { requestId: string; route: FileRoute | undefined },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, HOLE_TABLE_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const sourceWarnings: string[] = [];
  const source = await deps.readOcctSource(sourceWarnings);
  for (const warning of sourceWarnings) deps.post({ type: "status", text: warning });
  const result = await deps.computeHoleTable(source.bytes, source.format, deps.tailOps());
  deps.post(holeTableMessage(args.requestId, result, sourceWarnings));
}

/** Effects of the exact-measure computation, injected (cadHost wires the real ones). */
export interface MeasureExactDeps extends OcctPanelDeps {
  measureExact: (
    bytes: Uint8Array, format: string, ops: EditOp[], kind: ExactMeasureKind, entityIdA: string, entityIdB?: string,
  ) => Promise<ExactMeasureResult>;
}

/** One exact-measure request (extracted from cadHost's branch), same shape as the hole table. */
export async function runMeasureExact(
  deps: MeasureExactDeps,
  args: { requestId: string; route: FileRoute | undefined; kind: ExactMeasureKind; entityIdA: string; entityIdB?: string },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, MEASURE_EXACT_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.measureExact(src.bytes, src.format, deps.tailOps(), args.kind, args.entityIdA, args.entityIdB);
  deps.post({ type: "measureExactResult", requestId: args.requestId, result });
}

/** Effects of the BOM computation, injected (cadHost wires the real ones). */
export interface BomDeps extends OcctPanelDeps {
  readParts: () => Promise<Part[]>;
  computeBom: (bytes: Uint8Array, format: string, ops: EditOp[], parts: Part[]) => Promise<{ rows: BomRow[]; warnings: string[] }>;
}

/**
 * One BOM request (extracted from cadHost's branch): B-rep gate, the
 * no-parts short-circuit, then rows over the replayed tail with the scad
 * warnings posted as status and merged into the result. The error post
 * stays with the caller.
 */
export async function runBom(
  deps: BomDeps,
  args: { requestId: string; route: FileRoute | undefined },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, BOM_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const parts = await deps.readParts();
  if (parts.length === 0) {
    deps.post(bomEmptyMessage(args.requestId));
    return;
  }
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.computeBom(src.bytes, src.format, deps.tailOps(), parts);
  deps.post({
    type: "bomResult",
    requestId: args.requestId,
    rows: result.rows,
    warnings: [...scadWarnings, ...result.warnings],
  });
}

export const PRIMITIVE_ROUTE_MESSAGE =
  "Primitive recognition needs a B-rep source; mesh sources have no analytic surfaces to classify.";
export const BREP_HEALTH_ROUTE_MESSAGE = "B-rep Health needs a B-rep source; use Mesh Health for a mesh.";
export const PASSAGES_ROUTE_MESSAGE =
  "Passage analysis needs a B-rep source; a mesh has no analytic cylinders or planes to measure.";
export const QUALITY_GATE_NO_MESH_MESSAGE =
  "Generate a mesh first — the quality gate runs over the last generated mesh.";

/** The sampled self-intersection fact is opt-in and strictly `=== true` (the provider's rule). */
export function brepHealthOptionsOf(selfIntersection: unknown): { selfIntersection: boolean } {
  return { selfIntersection: selfIntersection === true };
}

/** The sentinel "unset" maximum size reads as no cap for passage analysis. */
export function passagesSizeMaxOf(sizeMax: number): number | null {
  return sizeMax >= SIZE_MAX_SENTINEL ? null : sizeMax;
}

/** Effects of the primitive-recognition computation, injected. */
export interface PrimitiveRecognizeDeps extends OcctPanelDeps {
  recognizePrimitives: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<PrimitiveReport>;
}

/** One primitive-recognition request (extracted from cadHost's branch). */
export async function runPrimitiveRecognize(
  deps: PrimitiveRecognizeDeps,
  args: { requestId: string; route: FileRoute | undefined },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, PRIMITIVE_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const report = await deps.recognizePrimitives(src.bytes, src.format, deps.tailOps());
  deps.post({ type: "primitiveRecognizeResult", requestId: args.requestId, report });
}

/** Effects of the B-rep-health computation, injected. */
export interface BrepHealthDeps extends OcctPanelDeps {
  checkBrepHealth: (
    bytes: Uint8Array, format: string, ops: EditOp[], options: { selfIntersection: boolean },
  ) => Promise<BrepHealthReport>;
  isCurrent: () => boolean;
}

/**
 * One B-rep-health request (extracted from cadHost's branch): the epoch is
 * re-checked after the kernel call, before any post — scad warnings and
 * then the report, or nothing when the document moved on.
 */
export async function runBrepHealth(
  deps: BrepHealthDeps,
  args: { requestId: string; route: FileRoute | undefined; selfIntersection?: unknown },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, BREP_HEALTH_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  const report = await deps.checkBrepHealth(src.bytes, src.format, deps.tailOps(), brepHealthOptionsOf(args.selfIntersection));
  if (!deps.isCurrent()) return;
  for (const warning of scadWarnings) deps.post({ type: "status", text: warning });
  deps.post({ type: "brepHealthResult", requestId: args.requestId, report });
}

/** Effects of the passage-analysis computation, injected. */
export interface PassagesDeps extends OcctPanelDeps {
  currentMeshOptions: () => Promise<{ sizeMax: number }>;
  parts: () => Part[];
  analyzePassages: (
    bytes: Uint8Array, format: string, ops: EditOp[],
    options: { targetCells?: number; sizeMax: number | null; parts: Part[] },
  ) => Promise<PassageAnalysisResult>;
  isCurrent: () => boolean;
}

/**
 * One passage-analysis request (extracted from cadHost's branch): the
 * current mesh options supply the size cap (sentinel = none), the epoch is
 * re-checked after the kernel call, and the result carries the cap used.
 */
export async function runPassages(
  deps: PassagesDeps,
  args: { requestId: string; route: FileRoute | undefined; targetCells?: number },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, PASSAGES_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  const options = await deps.currentMeshOptions();
  const sizeMax = passagesSizeMaxOf(options.sizeMax);
  const report = await deps.analyzePassages(src.bytes, src.format, deps.tailOps(), {
    targetCells: args.targetCells, sizeMax, parts: deps.parts(),
  });
  if (!deps.isCurrent()) return;
  for (const warning of scadWarnings) deps.post({ type: "status", text: warning });
  deps.post({ type: "passagesResult", requestId: args.requestId, report, sizeMax });
}

/** Effects of the FE-mesh quality gate, injected. */
export interface QualityGateDeps {
  lastMshText: () => string | null;
  checkMeshQuality: (text: string, spec: string) => Promise<QualityGateResult>;
  post: (msg: HostToWebview) => void;
}

/** One quality-gate request (extracted from cadHost's branch): over the last generated mesh. */
export async function runQualityGate(
  deps: QualityGateDeps,
  args: { requestId: string; requireText: string },
): Promise<void> {
  const text = deps.lastMshText();
  if (text === null) throw new Error(QUALITY_GATE_NO_MESH_MESSAGE);
  const result = await deps.checkMeshQuality(text, args.requireText.trim());
  deps.post({ type: "qualityGateResult", requestId: args.requestId, result });
}

export const COLOR_FIELD_ROUTE_MESSAGE =
  "Colour-by-field is only available for meshio++-imported sources (VTK/MED/CGNS/Exodus/XDMF/MDPA).";
export const ENTITY_FACTS_ROUTE_MESSAGE =
  "Geometry classification requires a B-rep source; a mesh has no analytic surface type.";

/** The null-result colour-field sentence (cad 1.7.0's typed failure supersedes it when present). */
export function colorFieldMissingMessage(field: string): string {
  return `Field "${field}" not found, not a plain scalar, or the boundary isn't pure triangles.`;
}

/** The `colorFieldResult` post. */
export function colorFieldMessage(
  requestId: string,
  result: MeshioFieldValues,
): Extract<HostToWebview, { type: "colorFieldResult" }> {
  return {
    type: "colorFieldResult",
    requestId,
    values: encodeBuffer(result.values),
    min: result.min,
    max: result.max,
  };
}

/** Effects of the colour-by-field read, injected (cadHost wires the real ones). */
export interface ColorFieldDeps {
  readSourceFile: () => Promise<Uint8Array>;
  readFieldValues: (
    bytes: Uint8Array, format: string, field: string, kind: "point" | "cell",
  ) => Promise<MeshioFieldValues | MeshioFieldFailure | null>;
  post: (msg: HostToWebview) => void;
}

/**
 * One colour-by-field request (extracted from cadHost's branch): meshio-only
 * gate, then the typed failure reasons are named rather than guessed
 * between. The error post stays with the caller.
 */
export async function runColorField(
  deps: ColorFieldDeps,
  args: { requestId: string; route: FileRoute | undefined; field: string; kind: "point" | "cell" },
): Promise<void> {
  if (!args.route || args.route.strategy !== "meshio") throw new Error(COLOR_FIELD_ROUTE_MESSAGE);
  const bytes = await deps.readSourceFile();
  const result = await deps.readFieldValues(bytes, args.route.format, args.field, args.kind);
  // cad 1.7.0 replaced the null return with a typed failure, so the three
  // reasons the old message had to guess between are now named.
  if (!result) throw new Error(colorFieldMissingMessage(args.field));
  if (isMeshioFieldFailure(result)) {
    throw new Error(describeMeshioFieldFailure(result.reason, args.field));
  }
  deps.post(colorFieldMessage(args.requestId, result));
}

/** Effects of the entity-facts computation, injected. */
export interface EntityFactsDeps extends OcctPanelDeps {
  getEntityFacts: (bytes: Uint8Array, format: string, ops: EditOp[], entityId: string) => Promise<EntityFacts>;
}

/** One entity-facts request (extracted from cadHost's branch; the B-rep guard stays with the caller). */
export async function runEntityFacts(
  deps: EntityFactsDeps,
  args: { requestId: string; entityId: string },
): Promise<void> {
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const facts = await deps.getEntityFacts(src.bytes, src.format, deps.tailOps(), args.entityId);
  deps.post({ type: "entityFactsResult", requestId: args.requestId, facts });
}

export const MASS_PROPERTIES_ROUTE_MESSAGE =
  "Mass properties are computed for B-rep sources on the host; mesh sources compute this client-side.";

/** Effects of the mass-properties computation, injected. */
export interface MassPropertiesDeps extends OcctPanelDeps {
  computeMassProperties: (bytes: Uint8Array, format: string, ops: EditOp[], entityId: string | null) => Promise<MassProperties>;
}

/** One mass-properties request (extracted from cadHost's branch). */
export async function runMassProperties(
  deps: MassPropertiesDeps,
  args: { requestId: string; route: FileRoute | undefined; entityId: string | null },
): Promise<void> {
  const refusal = occtRouteRefusal(args.route, MASS_PROPERTIES_ROUTE_MESSAGE);
  if (refusal) throw new Error(refusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const properties = await deps.computeMassProperties(src.bytes, src.format, deps.tailOps(), args.entityId);
  deps.post({ type: "massPropertiesResult", requestId: args.requestId, properties });
}

/** The decimated re-check report post body (facts plus the decimation record). */
export function meshHealDecimatedReport(
  report: MeshHealthReport,
  decimated: CoarsenStlResult,
  fromTriangles: number,
): MeshHealthReport {
  return { ...report, decimated: decimatedInfo(decimated, fromTriangles) };
}

/** Effects of the mesh-healability check, injected (cadHost wires the real ones). */
export interface MeshHealDeps {
  readSourceFile: () => Promise<Uint8Array>;
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  checkMeshHealth: (bytes: Uint8Array, format: MeshParseFormat, external?: GltfExternalBuffers) => Promise<MeshHealthReport>;
  coarsen: (stlBytes: Uint8Array, targetTriangles: number) => Promise<CoarsenStlResult>;
  post: (msg: HostToWebview) => void;
}

/**
 * One mesh-healability check (extracted from cadHost's branch): the
 * auto-decimate opt-in mirrors check_mesh_health's MCP tool — only a size
 * refusal is decimation-shaped; anything else rethrows untouched. The
 * comparable-mesh guard stays with the caller (it owns the format).
 */
export async function runMeshHeal(
  deps: MeshHealDeps,
  args: { requestId: string; format: MeshParseFormat; autoDecimate?: boolean },
): Promise<void> {
  const bytes = await deps.readSourceFile();
  const external = await deps.gltfBuffers(bytes);
  try {
    const report = await deps.checkMeshHealth(bytes, args.format, external);
    deps.post({ type: "meshHealResult", requestId: args.requestId, report });
  } catch (err) {
    if (!args.autoDecimate || !isHealableSizeError(err)) throw err;
    const forHeal = stlBytesForHeal(bytes, args.format, external);
    const decimated = await deps.coarsen(forHeal.stlBytes, AUTO_DECIMATE_TARGET_TRIANGLES);
    const report = await deps.checkMeshHealth(decimated.bytes, "stl");
    deps.post({
      type: "meshHealResult",
      requestId: args.requestId,
      report: meshHealDecimatedReport(report, decimated, forHeal.fromTriangles),
    });
  }
}

/** Effects of the region fit, injected (cadHost wires the real ones). */
export interface FitRegionDeps {
  readSourceFile: () => Promise<Uint8Array>;
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  fitMeshRegion: (
    bytes: Uint8Array, format: MeshParseFormat, point: readonly [number, number, number], external?: GltfExternalBuffers,
  ) => Promise<MeshRegionFit>;
  post: (msg: HostToWebview) => void;
}

/** One region-fit request (extracted from cadHost's branch; the comparable-mesh guard stays with the caller). */
export async function runFitRegion(
  deps: FitRegionDeps,
  args: { requestId: string; format: MeshParseFormat; point: readonly [number, number, number] },
): Promise<void> {
  const bytes = await deps.readSourceFile();
  const fit = await deps.fitMeshRegion(bytes, args.format, args.point, await deps.gltfBuffers(bytes));
  deps.post({ type: "fitRegionResult", requestId: args.requestId, fit });
}

/**
 * Re-base a bucket query onto the replay tail: the query addresses the
 * persistent history, the kernel sees only the tail. Scene queries pass
 * through untouched; a bucket op outside the tail is refused by name.
 */
export function rebaseBucketQueryOf(query: SelectorQuery, bakedThrough: number, tailLength: number): SelectorQuery {
  if (query.source.kind !== "bucket") return query;
  const replayOp = query.source.op - bakedThrough;
  if (!Number.isInteger(replayOp) || replayOp < 0 || replayOp >= tailLength) {
    throw new Error(`Selector op ${query.source.op} is outside the replayable edit tail.`);
  }
  return { ...query, source: { ...query.source, op: replayOp } };
}

/** The kernel options for a grow/similar selection request. */
export function selectEntitiesOptionsOf(args: {
  mode: "grow" | "similar";
  entityId: string;
  maxAngleDeg?: number;
}): SelectEntitiesOptions {
  return args.mode === "grow"
    ? { growFrom: args.entityId, maxAngleDeg: args.maxAngleDeg }
    : { similarTo: args.entityId };
}

/** The pin-query batch cap (1–25 entities per round trip). */
export function selectorSynthesizeCountRefusal(count: number): string | null {
  return count === 0 || count > 25
    ? `Cannot synthesize queries for ${count} entities — pick between 1 and 25.`
    : null;
}

/**
 * The tail-relative op index for synthesis: msg.op addresses the persistent
 * (baked-inclusive) history, and an op inside the baked prefix cannot be
 * re-synthesized without rewriting the source file.
 */
export function synthesizeReplayOpOf(op: number, bakedThrough: number, tailLength: number): number {
  const replayOp = op - bakedThrough;
  if (!Number.isInteger(replayOp) || replayOp < 0 || replayOp >= tailLength) {
    throw new Error(`Bucket op ${op} is inside the baked prefix — it cannot be re-synthesized without rewriting the source file.`);
  }
  return replayOp;
}

/**
 * One synthesize result entry: the kind tag is stamped from the producing
 * op itself — server-derived, never caller-supplied — and only when a
 * query was induced.
 */
export function synthesizeEntryOf(
  entityId: string,
  result: { query: SelectorQuery | null; reason?: string },
  producingKind: string | null,
): SelectorSynthesizeResultEntry {
  return {
    entityId,
    query: result.query,
    kind: result.query ? producingKind : null,
    reason: result.reason,
  };
}

/** The replay-tail state a selector handler needs (cadHost owns the watermark). */
export interface SelectorTailState {
  edits: EditOp[];
  bakedThrough: number;
}

/** Effects of selector re-resolution, injected (cadHost wires the real ones). */
export interface ResolveSelectorDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailState: () => SelectorTailState;
  resolveBucketSelector: (
    bytes: Uint8Array, format: string, ops: EditOp[], query: SelectorQuery,
  ) => Promise<BucketSelectorResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One selector re-resolution (extracted from cadHost's branch): scad
 * warnings post first, the bucket query re-bases onto the tail, then the
 * kernel answer posts under the epoch guard. The B-rep guard stays with
 * the caller (it owns the format).
 */
export async function runResolveSelector(
  deps: ResolveSelectorDeps,
  args: { requestId: string; query: SelectorQuery },
): Promise<void> {
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const { edits: tailEdits, bakedThrough } = deps.tailState();
  const query = rebaseBucketQueryOf(args.query, bakedThrough, tailEdits.length);
  const resolved = await deps.resolveBucketSelector(src.bytes, src.format, tailEdits, query);
  if (!deps.isCurrent()) return;
  deps.post({ type: "resolveSelectorResult", requestId: args.requestId, entityIds: resolved.ids });
}

/** Effects of a grow/similar selection, injected (cadHost wires the real ones). */
export interface SelectEntitiesDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  selectEntitiesBRep: (
    bytes: Uint8Array, format: string, ops: EditOp[], options: SelectEntitiesOptions,
  ) => Promise<SelectEntitiesResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One grow/similar selection (extracted from cadHost's branch): scad
 * warnings post, the kernel answers, and warnings ride the reply only when
 * non-empty. The error reply stays with the caller's catch.
 */
export async function runSelectEntities(
  deps: SelectEntitiesDeps,
  args: { requestId: string; entityId: string; mode: "grow" | "similar"; maxAngleDeg?: number },
): Promise<void> {
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.selectEntitiesBRep(
    src.bytes, src.format, deps.tailOps(), selectEntitiesOptionsOf(args),
  );
  if (!deps.isCurrent()) return;
  deps.post({
    type: "selectEntitiesReply",
    requestId: args.requestId,
    entityIds: result.entityIds,
    ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
  });
}

/** Effects of selector synthesis, injected (cadHost wires the real ones). */
export interface SelectorSynthesizeDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailState: () => SelectorTailState;
  synthesizeSelector: (
    bytes: Uint8Array, format: string, ops: EditOp[], replayOp: number, role: string, entityId: string,
  ) => Promise<SynthesizeResult>;
  producingKind: (op: number) => string | null;
  post: (msg: HostToWebview) => void;
}

/**
 * One pin-query synthesis (extracted from cadHost's branch): the whole
 * picked set round-trips at once and each id answers alone, so one refusal
 * never costs the rest of the selection. The B-rep guard stays with the
 * caller.
 */
export async function runSelectorSynthesize(
  deps: SelectorSynthesizeDeps,
  args: { requestId: string; entityIds: string[]; op: number; role: string },
): Promise<void> {
  const countRefusal = selectorSynthesizeCountRefusal(args.entityIds.length);
  if (countRefusal) throw new Error(countRefusal);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const { edits: tailEdits, bakedThrough } = deps.tailState();
  const replayOp = synthesizeReplayOpOf(args.op, bakedThrough, tailEdits.length);
  const results: SelectorSynthesizeResultEntry[] = [];
  for (const entityId of args.entityIds) {
    try {
      const r = await deps.synthesizeSelector(src.bytes, src.format, tailEdits, replayOp, args.role, entityId);
      results.push(synthesizeEntryOf(entityId, r, deps.producingKind(args.op)));
    } catch (err) {
      results.push({ entityId, query: null, kind: null, reason: (err as Error).message });
    }
  }
  deps.post({ type: "selectorSynthesizeResult", requestId: args.requestId, results });
}

export const MESHIO_OPS_ROUTE_MESSAGE =
  "Mesh operations require a meshio++-imported source (VTK/MED/CGNS/Exodus/XDMF/MDPA/Gmsh/Abaqus/UNV/SU2/Medit/GiD).";
export const MESHIO_OPS_OPENFOAM_MESSAGE =
  "Mesh operations are not available for OpenFOAM case markers — open the converted mesh instead.";
export const MESHIO_OPS_UNKNOWN_MESSAGE =
  "Unknown mesh operation — pick one of clean/decimate/smooth/subdivide/refine/agglomerate/convertCells.";

/** Mesh operations run on meshio++-imported sources (OpenFOAM markers excluded). */
export function meshioOpsRouteRefusal(route: FileRoute | undefined): string | null {
  if (!route || route.strategy !== "meshio") return MESHIO_OPS_ROUTE_MESSAGE;
  if (route.format === "openfoam") return MESHIO_OPS_OPENFOAM_MESSAGE;
  return null;
}

/** Validate the requested ops; empty or any unknown spec refuses the run. */
export function meshioOpsSpecsOf(ops: readonly unknown[] | undefined): MeshioOpSpec[] {
  const specs = (ops ?? []).map((o) => validateMeshioOpSpec(o));
  if (specs.length === 0 || specs.some((s) => s === null)) throw new Error(MESHIO_OPS_UNKNOWN_MESSAGE);
  return specs.map((s) => s!);
}

/** Effects of the mesh-operations flow, injected (cadHost owns the save flow). */
export interface MeshioOpsRunDeps {
  handleOps: (route: FileRoute, specs: MeshioOpSpec[]) => Promise<MeshioOpsStepReport | null>;
  post: (msg: HostToWebview) => void;
}

/**
 * One mesh-operations request (extracted from cadHost's branch): gates and
 * spec validation, then the host's save-dialog flow. A dismissed dialog is
 * a quiet no-op — no result post, like every other save flow here.
 */
export async function runMeshioOps(
  deps: MeshioOpsRunDeps,
  args: { requestId: string; route: FileRoute | undefined; ops?: readonly unknown[] },
): Promise<void> {
  const refusal = meshioOpsRouteRefusal(args.route);
  if (refusal) throw new Error(refusal);
  const specs = meshioOpsSpecsOf(args.ops);
  const report = await deps.handleOps(args.route!, specs);
  if (report) {
    deps.post({
      type: "meshioOpsResult",
      requestId: args.requestId,
      steps: report.steps,
      warnings: report.warnings,
    });
  }
}

/** The page thumbnail map a search remembers for the thumbs round trip. */
export function standardPartsPngById(items: readonly StandardPart[]): Map<string, string> {
  return new Map(items.map((i) => [i.id, i.pngUrl ?? ""]));
}

/** The `standardPartsSearchResult` post. */
export function standardPartsSearchMessage(
  requestId: string,
  value: PartSearchResult,
): Extract<HostToWebview, { type: "standardPartsSearchResult" }> {
  return {
    type: "standardPartsSearchResult",
    requestId,
    items: value.items,
    page: value.page,
    totalPages: value.totalPages,
    total: value.total,
  };
}

/** Effects of a standard-parts search, injected. */
export interface StandardPartsSearchDeps {
  search: (params: { q?: string; page?: number; pageSize: number }) => Promise<ServiceResult<PartSearchResult>>;
  rememberSearch: (requestId: string, pngById: Map<string, string>) => void;
  post: (msg: HostToWebview) => void;
}

/** One standard-parts search (extracted from cadHost's branch). */
export async function runStandardPartsSearch(
  deps: StandardPartsSearchDeps,
  args: { requestId: string; q?: string; page?: number },
): Promise<void> {
  const result = await deps.search({ q: args.q, page: args.page, pageSize: 20 });
  if (!result.available) throw new Error(result.reason);
  deps.rememberSearch(args.requestId, standardPartsPngById(result.value.items));
  deps.post(standardPartsSearchMessage(args.requestId, result.value));
}

/** Bounded thumbnail concurrency for one rendered search page. */
export const STANDARD_PARTS_THUMB_CONCURRENCY = 4;
/** Thumbnails fetched per page at most (the rest keep the text fallback). */
export const STANDARD_PARTS_THUMB_LIMIT = 25;

/** The ids of one page worth of thumbnails: remembered ones, capped. */
export function thumbIdsOf(ids: readonly string[], pngById: ReadonlyMap<string, string>): string[] {
  return ids.filter((id) => pngById.has(id)).slice(0, STANDARD_PARTS_THUMB_LIMIT);
}

/** What a thumbs round trip captured of the last search (cadHost owns the slot). */
export interface StandardPartsSearchSlot {
  requestId: string;
  pngById: Map<string, string>;
}

/** Effects of the thumbnail fetches, injected (cadHost owns cache + network). */
export interface StandardPartsThumbsDeps {
  capturedSearch: () => StandardPartsSearchSlot | null;
  fetchThumb: (id: string, url: string) => Promise<{ id: string; dataUrl: string } | null>;
  stillCurrent: (seen: StandardPartsSearchSlot) => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One thumbnails round trip (extracted from cadHost's branch): fire-and-forget
 * with bounded concurrency, posting only successes (failures keep the text
 * fallback, never an error). A newer search, a replaced document or a closed
 * tab makes the page stale — re-checked after the awaits.
 */
export async function runStandardPartsThumbs(
  deps: StandardPartsThumbsDeps,
  args: { searchId: string; ids: string[] },
): Promise<void> {
  const seen = deps.capturedSearch();
  if (!seen || seen.requestId !== args.searchId) return; // stale page
  const ids = thumbIdsOf(args.ids, seen.pngById);
  const thumbs: Array<{ id: string; dataUrl: string }> = [];
  for (let i = 0; i < ids.length; i += STANDARD_PARTS_THUMB_CONCURRENCY) {
    const batch = ids.slice(i, i + STANDARD_PARTS_THUMB_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (id) => {
        const url = seen.pngById.get(id) ?? "";
        return url ? deps.fetchThumb(id, url) : null;
      }),
    );
    for (const r of results) if (r) thumbs.push(r);
  }
  if (thumbs.length === 0 || !deps.stillCurrent(seen)) return;
  deps.post({ type: "standardPartsThumbsResult", searchId: args.searchId, thumbs });
}

/** The insert save dialog's default: the suggested name beside the document. */
export function standardPartsInsertDefaultPath(docPath: string, suggestedName: string): string {
  return path.join(path.dirname(docPath), suggestedName);
}

/** Effects of a standard-part insert, injected. */
export interface StandardPartsInsertDeps {
  download: (id: string) => Promise<ServiceResult<DownloadedPart>>;
  showSaveDialog: (defaultPath: string) => Promise<string | undefined>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  onOpenRequest: (path: string) => void;
  post: (msg: HostToWebview) => void;
}

/**
 * One standard-part insert (extracted from cadHost's branch): download,
 * save dialog (declining posts a null-path result, not an error), write,
 * then open what was written.
 */
export async function runStandardPartsInsert(
  deps: StandardPartsInsertDeps,
  args: { requestId: string; id: string; docPath: string; suggestedName: string },
): Promise<void> {
  const downloaded = await deps.download(args.id);
  if (!downloaded.available) throw new Error(downloaded.reason);
  const savePath = await deps.showSaveDialog(standardPartsInsertDefaultPath(args.docPath, args.suggestedName));
  if (!savePath) {
    deps.post({ type: "standardPartsInsertResult", requestId: args.requestId, path: null });
    return;
  }
  await deps.writeFile(savePath, downloaded.value.bytes);
  deps.post({ type: "standardPartsInsertResult", requestId: args.requestId, path: savePath });
  deps.onOpenRequest(savePath);
}

/** Effects of an SVG/DXF text import, injected. */
export interface ImportTextDeps {
  openDialog: () => Promise<string | undefined>;
  readText: (file: string) => Promise<string>;
  post: (msg: HostToWebview) => void;
}

/**
 * One SVG/DXF import (extracted from cadHost's branch): pick, read as text,
 * post. A dismissed dialog is a quiet no-op, not an error.
 */
export async function runImportText(
  deps: ImportTextDeps,
  args: { isSvg: boolean },
): Promise<void> {
  const picked = await deps.openDialog();
  if (!picked) return;
  const text = await deps.readText(picked);
  deps.post(args.isSvg ? { type: "importSvgResult", text } : { type: "importDxfResult", text });
}

export const OP_PREVIEW_ROUTE_MESSAGE =
  "Live preview requires a B-rep source; mesh sources preview client-side and never send this request.";
export const OP_PREVIEW_INVALID_MESSAGE = "The drafted operation is invalid and cannot be previewed.";

/** The `opPreviewResult` post (meshes/edges/points encoded for the wire). */
export function opPreviewMessage(
  requestId: string,
  result: BRepResult,
): Extract<HostToWebview, { type: "opPreviewResult" }> {
  return {
    type: "opPreviewResult",
    requestId,
    meshes: result.groups.flatMap((g) =>
      g.faces.map((f) => ({
        positions: encodeBuffer(f.buffers.positions),
        indices: encodeBuffer(f.buffers.indices),
        groupId: g.id,
        faceId: f.faceId,
      }))
    ),
    edges: result.edges.map((e) => ({
      positions: encodeBuffer(e.positions),
      edgeId: e.edgeId,
      smooth: e.smooth,
    })),
    points: result.points.map((p) => ({
      position: encodeBuffer(new Float32Array(p.position)),
      pointId: p.pointId,
    })),
    opOutcomes: result.opOutcomes,
    // cad 2.5.0's per-band colouring: the draft op's own bucket
    // (replay-tail-relative, like opOutcomes — the webview translates).
    opBuckets: result.opBuckets,
  };
}

/** Effects of the live op preview, injected (cadHost owns the second cache key). */
export interface OpPreviewDeps {
  readPlanes: () => Promise<ConstructionPlane[]>;
  tailOps: () => EditOp[];
  readSourceFile: () => Promise<Uint8Array>;
  loadPreview: (bytes: Uint8Array, ops: EditOp[]) => Promise<BRepResult>;
  post: (msg: HostToWebview) => void;
}

/**
 * One live op preview (extracted from cadHost's branch): validate the draft,
 * resolve plane refs for the draft and the committed tail alike, replay
 * under the preview's own cache key (the document's cached B-rep is
 * untouched, nothing persists), post. The B-rep guard stays with the caller.
 */
export async function runOpPreview(
  deps: OpPreviewDeps,
  args: { requestId: string; op: unknown },
): Promise<void> {
  const clean = validateEditOp(args.op);
  if (!clean) throw new Error(OP_PREVIEW_INVALID_MESSAGE);
  const planes = await deps.readPlanes();
  const resolvedDraft = resolvePlaneRefs([clean], planes).ops[0] ?? clean;
  const resolvedOps = resolvePlaneRefs(deps.tailOps(), planes).ops;
  const result = await deps.loadPreview(await deps.readSourceFile(), [...resolvedOps, resolvedDraft]);
  deps.post(opPreviewMessage(args.requestId, result));
}

export const macroNotFoundMessage = (name: string): string => `No saved macro named "${name}".`;
export const macroNoOpsMessage = (name: string, firstIssue: string | undefined): string =>
  firstIssue ?? `"${name}" compiled to no ops.`;

/** The macro-run status line (unknown override names are named, never silent). */
export function macroRunStatusText(name: string, opCount: number, unknownNames: readonly string[]): string {
  const skipped = unknownNames.length > 0 ? ` (ignored unknown parameter(s): ${unknownNames.join(", ")})` : "";
  return `Ran "${name}" — ${opCount} op(s)${skipped}.`;
}

/** Effects of a macro run, injected (cadHost owns the sidecar libraries). */
export interface MacroRunDeps {
  readLibrary: () => Promise<ScriptLibrary>;
  readBundled: () => Promise<ScriptLibrary>;
  variables: () => ParamVariable[];
  post: (msg: HostToWebview) => void;
}

/**
 * One macro run (extracted from cadHost's branch): caller entries shadow
 * bundled starters (the same merge the panel displays), overrides merge,
 * parameters evaluate under the active configuration, and the compiled ops
 * land straight on the webview's op stack — undoable like a hand edit.
 */
export async function runMacroRun(
  deps: MacroRunDeps,
  args: { name: string; parameters?: Record<string, number | string> },
): Promise<void> {
  const library = await deps.readLibrary();
  const bundled = await deps.readBundled();
  const { merged } = mergeScriptLibraries(bundled, library);
  const entry = merged[args.name];
  if (!entry) throw new Error(macroNotFoundMessage(args.name));
  const { script, unknownNames } = mergeScriptOverrides(entry.script, args.parameters);
  const { values } = evaluateVariables(deps.variables());
  const compiled = compileParametricScript(script, values);
  if (compiled.ops.length === 0) {
    throw new Error(macroNoOpsMessage(args.name, compiled.issues[0]));
  }
  deps.post({ type: "macroApplyOps", ops: compiled.ops });
  deps.post({ type: "status", text: macroRunStatusText(args.name, compiled.ops.length, unknownNames) });
}

export const meshPresetNotFoundMessage = (name: string): string => `No saved mesh preset named "${name}".`;

/** The preset-applied status line (conversion warnings ride along). */
export function meshPresetApplyStatusText(name: string, warnings: readonly string[]): string {
  const suffix = warnings.length > 0 ? ` (${warnings.join(" ")})` : "";
  return `Applied mesh preset "${name}".${suffix}`;
}

/** Effects of a mesh-preset apply, injected (cadHost owns the sidecars). */
export interface MeshPresetApplyDeps {
  readLibrary: () => Promise<MeshPresetLibrary>;
  readBundled: () => Promise<MeshPresetLibrary>;
  setCurrentOptions: (options: MeshOptions) => void;
  writePreset: (options: MeshOptions) => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/**
 * One mesh-preset apply (extracted from cadHost's branch): the same merge
 * the panel displays, then exactly what set_mesh_options writes — session
 * copy updated first so a later Save flushes the applied values.
 */
export async function runMeshPresetApply(
  deps: MeshPresetApplyDeps,
  args: { name: string },
): Promise<void> {
  const library = await deps.readLibrary();
  const bundled = await deps.readBundled();
  const { merged } = mergePresetLibraries(bundled, library);
  const entry = merged[args.name];
  if (!entry) throw new Error(meshPresetNotFoundMessage(args.name));
  const { options, warnings } = effectivePresetOptions(entry);
  deps.setCurrentOptions(options);
  await deps.writePreset(options);
  deps.post({ type: "meshingOptions", options });
  deps.post({ type: "status", text: meshPresetApplyStatusText(args.name, warnings) });
}

/** The preset entry built from the current options (stored mm-native, like the panel). */
export function meshPresetEntryOf(name: string, options: MeshOptions): MeshPreset {
  return {
    name,
    description: "Saved from current options",
    unit: "mm",
    engine: options.engine,
    options,
  };
}

/** The preset-saved status line (a replacement is said, not hidden). */
export function meshPresetSaveStatusText(name: string, existed: boolean): string {
  return `Saved mesh preset "${name}"${existed ? " (replaced existing)." : "."}`;
}

/**
 * The named-library delete backstop (the panel hides Delete on bundled
 * starters, so reaching here is either that refusal or a never-saved name).
 */
export function namedLibraryDeleteRefusal(
  library: Record<string, unknown>,
  bundled: Record<string, unknown>,
  name: string,
  noun: "mesh preset" | "macro",
): string | null {
  if (Object.prototype.hasOwnProperty.call(library, name)) return null;
  if (Object.prototype.hasOwnProperty.call(bundled, name)) {
    return `"${name}" is a bundled starter ${noun} and cannot be deleted — save your own ${noun} under a different name to override it.`;
  }
  return `No saved ${noun} named "${name}".`;
}

/** The macro-save gate: an empty op stack has nothing to record. */
export function macroSaveCurrentRefusal(editCount: number): string | null {
  return editCount === 0 ? "Nothing to save — apply some edits first." : null;
}

/**
 * The recorded macro entry: the op list IS the recording — a selection over
 * edits already applied, with the current variables' expressions retained.
 */
export function macroRecordedEntry(
  name: string,
  edits: readonly EditOp[],
  variables: readonly ParamVariable[],
): ScriptLibraryEntry {
  return {
    name,
    description: `Recorded from ${edits.length} op(s)`,
    script: {
      variables: variables.map((v) => ({ name: v.name, expr: v.expr })),
      steps: edits.map((op) => ({ op })),
    },
  };
}

/** Effects of saving the current options as a preset, injected. */
export interface MeshPresetSaveCurrentDeps {
  promptName: () => Promise<string | undefined>;
  currentOptions: () => Promise<MeshOptions>;
  readLibrary: () => Promise<MeshPresetLibrary>;
  writeLibrary: (library: MeshPresetLibrary) => Promise<void>;
  refresh: () => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/** One save-current-preset (extracted from cadHost's branch): a dismissed name prompt is a quiet no-op. */
export async function runMeshPresetSaveCurrent(deps: MeshPresetSaveCurrentDeps): Promise<void> {
  const name = await deps.promptName();
  if (name === undefined || name.trim() === "") return;
  const trimmed = name.trim();
  // Current options are mm-native, so the preset is stored at `unit: "mm"`
  // — conversion on a later apply is then a no-op, and the stored numbers
  // always match what the panel showed.
  const options = await deps.currentOptions();
  const library = await deps.readLibrary();
  const existed = Object.prototype.hasOwnProperty.call(library, trimmed);
  library[trimmed] = meshPresetEntryOf(trimmed, options);
  await deps.writeLibrary(library);
  await deps.refresh();
  deps.post({ type: "status", text: meshPresetSaveStatusText(trimmed, existed) });
}

/** Effects of deleting a saved preset, injected. */
export interface MeshPresetDeleteDeps {
  readLibrary: () => Promise<MeshPresetLibrary>;
  readBundled: () => Promise<MeshPresetLibrary>;
  writeLibrary: (library: MeshPresetLibrary) => Promise<void>;
  refresh: () => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/** One preset delete (extracted from cadHost's branch). */
export async function runMeshPresetDelete(
  deps: MeshPresetDeleteDeps,
  args: { name: string },
): Promise<void> {
  const library = await deps.readLibrary();
  if (!Object.prototype.hasOwnProperty.call(library, args.name)) {
    throw new Error(namedLibraryDeleteRefusal(library, await deps.readBundled(), args.name, "mesh preset")!);
  }
  delete library[args.name];
  await deps.writeLibrary(library);
  await deps.refresh();
  deps.post({ type: "status", text: `Deleted mesh preset "${args.name}".` });
}

/** Effects of saving the current edits as a macro, injected. */
export interface MacroSaveCurrentDeps {
  edits: () => EditOp[];
  variables: () => ParamVariable[];
  promptName: (editCount: number) => Promise<string | undefined>;
  readLibrary: () => Promise<ScriptLibrary>;
  writeLibrary: (library: ScriptLibrary) => Promise<void>;
  refresh: () => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/** One save-current-macro (extracted from cadHost's branch). */
export async function runMacroSaveCurrent(deps: MacroSaveCurrentDeps): Promise<void> {
  const edits = deps.edits();
  const refusal = macroSaveCurrentRefusal(edits.length);
  if (refusal) throw new Error(refusal);
  const name = await deps.promptName(edits.length);
  if (name === undefined || name.trim() === "") return; // dismissed — a quiet no-op
  const library = await deps.readLibrary();
  library[name.trim()] = macroRecordedEntry(name.trim(), edits, deps.variables());
  await deps.writeLibrary(library);
  await deps.refresh();
  deps.post({ type: "status", text: `Saved macro "${name.trim()}".` });
}

/** Effects of deleting a saved macro, injected. */
export interface MacroDeleteDeps {
  readLibrary: () => Promise<ScriptLibrary>;
  readBundled: () => Promise<ScriptLibrary>;
  writeLibrary: (library: ScriptLibrary) => Promise<void>;
  refresh: () => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/** One macro delete (extracted from cadHost's branch). */
export async function runMacroDelete(
  deps: MacroDeleteDeps,
  args: { name: string },
): Promise<void> {
  const library = await deps.readLibrary();
  if (!Object.prototype.hasOwnProperty.call(library, args.name)) {
    throw new Error(namedLibraryDeleteRefusal(library, await deps.readBundled(), args.name, "macro")!);
  }
  delete library[args.name];
  await deps.writeLibrary(library);
  await deps.refresh();
  deps.post({ type: "status", text: `Deleted macro "${args.name}".` });
}

/** The turntable movie extension from the webview-encoded mime. */
export function turntableExtensionOf(mime: string): "mp4" | "webm" {
  return mime.includes("mp4") ? "mp4" : "webm";
}

/** The save dialog's default: `<stem>-turntable.<ext>` beside the source. */
export function turntableDefaultPath(docPath: string, ext: "mp4" | "webm"): string {
  return path.join(path.dirname(docPath), `${baseStemOf(docPath)}-turntable.${ext}`);
}

export const TURNTABLE_DISCARDED_MESSAGE = "Turntable recording discarded (no save path chosen).";
export const TURNTABLE_SAME_PATH_MESSAGE =
  "Choose a different name — the recording is a new file, never over the source.";
export const turntableSavedText = (savePath: string): string => `Turntable saved to ${savePath}`;
export const turntableFailedText = (message: string): string => `Turntable save failed: ${message}`;

/** Effects of a turntable save, injected. */
export interface RecordTurntableDeps {
  showSaveDialog: (defaultPath: string, ext: "mp4" | "webm") => Promise<string | undefined>;
  decodeBase64: (dataB64: string) => Uint8Array;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/**
 * One turntable recording save (extracted from cadHost's branch): the
 * webview encoded the orbit; the host only picks the path and writes the
 * bytes. Every outcome is a status post — nothing throws to the caller.
 */
export async function runRecordTurntable(
  deps: RecordTurntableDeps,
  args: { docPath: string; mime: string; dataB64: string },
): Promise<void> {
  try {
    const ext = turntableExtensionOf(args.mime);
    const savePath = await deps.showSaveDialog(turntableDefaultPath(args.docPath, ext), ext);
    if (!savePath) {
      deps.post({ type: "status", text: TURNTABLE_DISCARDED_MESSAGE });
      return;
    }
    if (savePath === args.docPath) {
      deps.post({ type: "status", text: TURNTABLE_SAME_PATH_MESSAGE });
      return;
    }
    await deps.writeFile(savePath, deps.decodeBase64(args.dataB64));
    deps.post({ type: "status", text: turntableSavedText(savePath) });
  } catch (err) {
    deps.post({ type: "status", text: turntableFailedText((err as Error).message) });
  }
}

/** The `draftResult` post (overlay requested, so it is present — as before). */
export function draftMessage(
  requestId: string,
  result: DraftResult,
): Extract<HostToWebview, { type: "draftResult" }> {
  return {
    type: "draftResult",
    requestId,
    report: result.report,
    positions: encodeBuffer(result.overlay!.positions),
    values: encodeBuffer(result.overlay!.values),
  };
}

/** Effects of the draft check, injected (cadHost wires the real ones). */
export interface DraftDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  checkDraft: (source: CompareSource, options: CheckDraftOptions) => Promise<DraftResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One draft/undercut check (extracted from cadHost's branch): B-rep sources
 * replay the tail; display-only formats refuse by name; mesh sources read
 * the webview-serialised (already edited) STL. The epoch re-checks after
 * the kernel call; scad warnings post before the result.
 */
export async function runDraft(
  deps: DraftDeps,
  args: {
    requestId: string;
    route: FileRoute | undefined;
    stl?: string;
    pull: CheckDraftOptions["pull"];
    minDraftDeg?: number;
    twoSided?: boolean;
  },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  const scadWarnings: string[] = [];
  let source: CompareSource;
  if (args.route.strategy === "occt") {
    const src = await deps.readOcctSource(scadWarnings);
    source = {
      kind: "brep",
      bytes: src.bytes,
      format: src.format as Extract<CompareSource, { kind: "brep" }>["format"],
      ops: deps.tailOps(),
    };
  } else {
    if (DISPLAY_ONLY_MESH_FORMATS.has(args.route.format)) {
      throw new Error(displayOnlyMeshMessage(args.route.format, "a draft check"));
    }
    // The webview serialises the DISPLAYED (edited) mesh, so pending mesh
    // edits are already in it.
    if (!args.stl) throw new Error(MESH_DEVIATION_NO_INPUT_MESSAGE);
    source = { kind: "stl", bytes: Buffer.from(args.stl, "base64") };
  }
  const result = await deps.checkDraft(source, {
    pull: args.pull,
    minDraftDeg: args.minDraftDeg,
    twoSided: args.twoSided,
    overlay: true,
  });
  if (!deps.isCurrent()) return;
  for (const warning of scadWarnings) deps.post({ type: "status", text: warning });
  deps.post(draftMessage(args.requestId, result));
}

export const CURVATURE_ROUTE_MESSAGE = "Curvature is B-rep only — mesh sources have no analytic surfaces to evaluate.";

/** The `curvatureResult` post (overlay fields absent unless computed). */
export function curvatureMessage(
  requestId: string,
  result: CurvatureResult,
): Extract<HostToWebview, { type: "curvatureResult" }> {
  return {
    type: "curvatureResult",
    requestId,
    faces: result.faces,
    positions: result.overlay ? encodeBuffer(result.overlay.positions) : undefined,
    gaussian: result.overlay ? encodeBuffer(result.overlay.gaussian) : undefined,
    mean: result.overlay ? encodeBuffer(result.overlay.mean) : undefined,
    max: result.overlay ? encodeBuffer(result.overlay.max) : undefined,
    min: result.overlay ? encodeBuffer(result.overlay.min) : undefined,
    isoLines: result.isoLines ? encodeBuffer(result.isoLines) : undefined,
  };
}

/** Effects of the curvature computation, injected. */
export interface CurvatureDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  computeCurvature: (bytes: Uint8Array, format: string, ops: EditOp[], options: { overlay: boolean; iso: boolean }) => Promise<CurvatureResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/** One curvature request (extracted from cadHost's branch), same epoch shape as the draft check. */
export async function runCurvature(
  deps: CurvatureDeps,
  args: { requestId: string; route: FileRoute | undefined },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  if (args.route.strategy !== "occt") throw new Error(CURVATURE_ROUTE_MESSAGE);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.computeCurvature(src.bytes, src.format, deps.tailOps(), { overlay: true, iso: true });
  if (!deps.isCurrent()) return;
  for (const w of result.warnings) deps.post({ type: "status", text: w });
  deps.post(curvatureMessage(args.requestId, result));
}

export const SHEET_ROUTE_MESSAGE =
  "Sheet-metal unfolding is B-rep only — mesh sources have no analytic bends to develop.";
export const SYMMETRY_ROUTE_MESSAGE = "Symmetry detection is B-rep only — for meshes use find_symmetry_plane.";

/** The `sheetResult` post (supported branch carries the unfolded facts; else the reason). */
export function sheetMessage(
  requestId: string,
  result: SheetUnfoldResult,
  kFactor: number,
): Extract<HostToWebview, { type: "sheetResult" }> {
  if (!result.supported) {
    return { type: "sheetResult", requestId, supported: false, reason: result.reason, kFactor };
  }
  return {
    type: "sheetResult",
    requestId,
    supported: true,
    kFactor,
    facts: {
      thicknessMm: result.facts.thicknessMm,
      bends: result.facts.bends.map((b) => ({ innerRadiusMm: b.innerRadiusMm, outerRadiusMm: b.outerRadiusMm, angleDeg: b.angleDeg })),
      flangeCount: result.facts.flangeCount,
      flatLengthMm: result.facts.flatLengthMm,
      flatWidthMm: result.facts.flatWidthMm,
    },
    outline: result.outline,
    bendLines: result.bendLines,
  };
}

/** Effects of the sheet unfold, injected. */
export interface SheetDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  unfoldSheetMetal: (bytes: Uint8Array, format: string, ops: EditOp[], options: { kFactor?: number }) => Promise<SheetUnfoldResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/** One sheet-metal unfold (extracted from cadHost's branch). */
export async function runSheet(
  deps: SheetDeps,
  args: { requestId: string; route: FileRoute | undefined; kFactor: number },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  if (args.route.strategy !== "occt") throw new Error(SHEET_ROUTE_MESSAGE);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.unfoldSheetMetal(src.bytes, src.format, deps.tailOps(), { kFactor: args.kFactor });
  if (!deps.isCurrent()) return;
  for (const w of result.warnings) deps.post({ type: "status", text: w });
  deps.post(sheetMessage(args.requestId, result, args.kFactor));
}

/** The `symmetryResult` post (supported branch carries volume/centre/planes; else the reason). */
export function symmetryMessage(
  requestId: string,
  result: SymmetryResult,
): Extract<HostToWebview, { type: "symmetryResult" }> {
  if (!result.supported) {
    return { type: "symmetryResult", requestId, supported: false, reason: result.reason };
  }
  return {
    type: "symmetryResult",
    requestId,
    supported: true,
    volumeMm3: result.volumeMm3,
    centreOfMass: result.centreOfMass,
    planes: result.planes.map((p) => ({ normal: p.normal, point: p.point, commonRatio: p.commonRatio })),
  };
}

/** Effects of the symmetry detection, injected. */
export interface SymmetryDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  computeSymmetry: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<SymmetryResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/** One symmetry detection (extracted from cadHost's branch). */
export async function runSymmetry(
  deps: SymmetryDeps,
  args: { requestId: string; route: FileRoute | undefined },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  if (args.route.strategy !== "occt") throw new Error(SYMMETRY_ROUTE_MESSAGE);
  const scadWarnings: string[] = [];
  const src = await deps.readOcctSource(scadWarnings);
  for (const w of scadWarnings) deps.post({ type: "status", text: w });
  const result = await deps.computeSymmetry(src.bytes, src.format, deps.tailOps());
  if (!deps.isCurrent()) return;
  for (const w of result.warnings) deps.post({ type: "status", text: w });
  deps.post(symmetryMessage(args.requestId, result));
}

/** The `printabilityResult` post (overlay requested, so it is present — as before). */
export function printabilityMessage(
  requestId: string,
  result: PrintabilityResult,
  up: Axis,
): Extract<HostToWebview, { type: "printabilityResult" }> {
  return {
    type: "printabilityResult",
    requestId,
    report: result.report,
    up,
    positions: encodeBuffer(result.overlay!.positions),
    values: encodeBuffer(result.overlay!.values),
  };
}

/** Effects of the printability check, injected (cadHost owns the bundled limits). */
export interface PrintabilityDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  processLibrary: () => Promise<ProcessLimitsLibrary>;
  checkPrintability: (source: CompareSource, options: CheckPrintabilityOptions) => Promise<PrintabilityResult>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One printability check (extracted from cadHost's branch): B-rep+tail or
 * the viewer's STL (display-only refused by name), bundled starter limits
 * resolved tolerantly through cad's own resolvers, epoch re-check, then
 * scad warnings and the overlay result.
 */
export async function runPrintability(
  deps: PrintabilityDeps,
  args: {
    requestId: string;
    route: FileRoute | undefined;
    stl?: string;
    up: Axis;
    overhangLimitDeg?: number;
    process?: string | { name?: string; minWallMm?: number; maxOverhangDeg?: number; source?: string };
    plate?: string | BuildPlate;
  },
): Promise<void> {
  if (!args.route) throw new Error(MESH_DEVIATION_UNSUPPORTED_MESSAGE);
  const scadWarnings: string[] = [];
  let source: CompareSource;
  if (args.route.strategy === "occt") {
    const src = await deps.readOcctSource(scadWarnings);
    source = {
      kind: "brep",
      bytes: src.bytes,
      format: src.format as Extract<CompareSource, { kind: "brep" }>["format"],
      ops: deps.tailOps(),
    };
  } else {
    if (DISPLAY_ONLY_MESH_FORMATS.has(args.route.format)) {
      throw new Error(displayOnlyMeshMessage(args.route.format, "a printability check"));
    }
    // The webview serialises the DISPLAYED (edited) mesh, so pending mesh
    // edits are already in it.
    if (!args.stl) throw new Error(MESH_DEVIATION_NO_INPUT_MESSAGE);
    source = { kind: "stl", bytes: Buffer.from(args.stl, "base64") };
  }
  const library = await deps.processLibrary();
  const result = await deps.checkPrintability(source, {
    overhangLimitDeg: args.overhangLimitDeg,
    process: resolveProcess(args.process, library),
    plate: resolvePlate(args.plate, library),
    overlayUp: args.up,
  });
  if (!deps.isCurrent()) return;
  for (const warning of scadWarnings) deps.post({ type: "status", text: warning });
  deps.post(printabilityMessage(args.requestId, result, args.up));
}

/** A clean solve: supported, converged (status 0/1) and conflict-free. */
export function sketchSolveClean(result: SketchSolveResult): boolean {
  return result.supported && (result.report.status === 0 || result.report.status === 1) && result.report.conflicts.length === 0;
}

/** The clean-solve status line. */
export function sketchSolvedText(fullyConstrained: boolean): string {
  return fullyConstrained
    ? "Sketch solved — fully constrained; numbers written back."
    : "Sketch solved — numbers written back (under-constrained).";
}

/** The conflicted-solve status line (numbers unchanged). */
export function sketchConflictText(conflicts: readonly number[], describe: (index: number) => string): string {
  return `Sketch NOT solved — conflicting constraint(s): ${conflicts.map((i) => `${i} (${describe(i)})`).join(", ")}. Numbers unchanged.`;
}

/** Effects of a sketch solve, injected (cadHost owns ops, sidecar and replay). */
export interface SketchSolveDeps {
  solveSketch: () => Promise<SketchSolveResult>;
  rememberReport: (result: SketchSolveResult) => void;
  persistCleanSolve: (result: SketchSolveResult) => Promise<void>;
  describeConstraint: (index: number) => string;
  isCurrent: () => boolean;
  postSketchState: (message?: string) => void;
  post: (msg: HostToWebview) => void;
}

/**
 * One sketch solve (extracted from cadHost's branch): PlaneGCS in the
 * compute worker; a clean solve writes the solved numbers back (ops +
 * edits sidecar, replay), anything else leaves numbers untouched and says
 * why via sketchState. The epoch re-checks after the solve; the failure
 * post stays with the caller's catch.
 */
export async function runSketchSolve(deps: SketchSolveDeps): Promise<void> {
  const result = await deps.solveSketch();
  if (!deps.isCurrent()) return;
  deps.rememberReport(result);
  if (sketchSolveClean(result)) {
    await deps.persistCleanSolve(result);
    deps.post({ type: "status", text: sketchSolvedText(result.report.fullyConstrained) });
  } else {
    deps.postSketchState(result.supported ? undefined : result.reason);
    if (result.report.conflicts.length > 0) {
      deps.post({ type: "status", text: sketchConflictText(result.report.conflicts, deps.describeConstraint) });
    }
  }
}

/** The partitioned-export overwrite prompt (the dialog named only the stem). */
export function overwriteExistingMessage(names: string[]): string {
  return `${names.length} existing file${names.length === 1 ? "" : "s"} would be replaced: ${names.join(", ")}`;
}
