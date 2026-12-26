/**
 * Pure per-panel request handlers of the CAD host, split out of
 * cadExportText.ts when it passed the module-size ceiling (roadmap item
 * 36): mesh deviation, flow volume, clash checks, the hole-table /
 * exact-measure / BOM / primitive / B-rep-health / passages / quality-gate
 * / colour-field / entity-facts / mass-properties / mesh-heal / region-fit
 * panels, the selector trio, mesh operations, standard parts, text
 * import, turntable save, draft, curvature, sheet, symmetry,
 * printability, sketch solve, macro/preset library mutations and the
 * live op preview. Every runner takes injected effects; cadHost keeps
 * dialogs, sidecar IO and error posts. cadExportText.ts re-exports this
 * module so existing imports keep working.
 */
import { effectiveOrigins, originRecordPath, serializeOriginRecord } from "../../../cad/src/partOrigins";
import { modelOrigins } from "../../../cad/src/partOriginsFile";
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
import type { OcctSourceFormat } from "./cadConfigState";
import { sizeHistogram } from "../../../cad/src/featureSizes";
import type { SmallFeatureReport } from "../../../cad/src/smallFeatures";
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
import { COMPARABLE_MESH_FORMATS, DISPLAY_ONLY_MESH_FORMATS, displayOnlyMeshMessage, hasPanelTriangles, type CadFormat, type FileRoute, type MeshParseFormat } from "../../../cad/src/fileRouter";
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
import {
  baseStemOf, comparableMeshRefusal, deviationMaxOf, fitOutcomeMessage, prismLayerOverwriteRefusal, prismLayerRows,
  projectToCadRows, promoteRefusal, surfaceToolDefaultPath, surfaceToolOverwriteRefusal, surfaceToolRefusal,
} from "./cadExportText";
import { routeFile } from "../../../cad/src/fileRouter";
import type { ProjectCadOptions, ProjectCadResult } from "../../../cad/src/meshProjectCad";
import type { PrismLayersOptions, PrismLayersResult, PrismSurfaceSource } from "../../../cad/src/prismLayers";
import type { FitMeshToCadOptions, FitMeshToCadResult } from "../../../cad/src/meshFitCad";
import type { PromoteMeshResult } from "../../../cad/src/meshHeal";
import type { RepairMeshResult } from "../../../cad/src/gmshService";
import { validateMergeFacets, type MergeFacetsOptions } from "../../../cad/src/meshFacetMerge";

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
  /** Adds each row's stated origins: the Part's own and those of the file it sits in. */
  withOrigins: (rows: BomRow[], parts: Part[]) => Promise<BomRow[]>;
  readParts: () => Promise<Part[]>;
  computeBom: (bytes: Uint8Array, format: string, ops: EditOp[], parts: Part[]) => Promise<{ rows: BomRow[]; warnings: string[] }>;
}

/**
 * One BOM request (extracted from cadHost's branch): B-rep gate, the
 * no-parts short-circuit, then rows over the replayed tail with the scad
 * warnings posted as status and merged into the result. The error post
 * stays with the caller.
 */
/** The provider's rule: a row states the Part's own origins and those of the file it sits in. */
export const bomOrigins = (modelPath: string): BomDeps["withOrigins"] => async (rows, parts) => {
  const ofModel = await modelOrigins(modelPath);
  return rows.map((row) => ({ ...row, origins: effectiveOrigins(parts.find((p) => p.name === row.name)?.origins, ofModel) }));
};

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
    rows: await deps.withOrigins(result.rows, parts),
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
  await deps.writeFile(originRecordPath(savePath), Buffer.from(serializeOriginRecord([{ source: downloaded.value.pageUrl }])));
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
      detail: e.detail,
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


export type RecordTurntableKind = "turntable" | "explode" | "configuration-sweep";

/** The presentation movie extension from the webview-encoded mime. */
export function turntableExtensionOf(mime: string): "mp4" | "webm" {
  return mime.includes("mp4") ? "mp4" : "webm";
}

/** Human title/slug for the three presentation capture kinds (cad 4.3.0). */
export function recordTurntableTitle(kind: RecordTurntableKind = "turntable"): string {
  return kind === "explode" ? "Explode" : kind === "configuration-sweep" ? "Configuration sweep" : "Turntable";
}
export function recordTurntableSlug(kind: RecordTurntableKind = "turntable"): string {
  return kind === "explode" ? "explode" : kind === "configuration-sweep" ? "config-sweep" : "turntable";
}

/** The save dialog's default: `<stem>-<slug>.<ext>` beside the source. */
export function turntableDefaultPath(docPath: string, ext: "mp4" | "webm", kind: RecordTurntableKind = "turntable"): string {
  return path.join(path.dirname(docPath), `${baseStemOf(docPath)}-${recordTurntableSlug(kind)}.${ext}`);
}

export const turntableDiscardedText = (kind: RecordTurntableKind = "turntable"): string =>
  `${recordTurntableTitle(kind)} recording discarded (no save path chosen).`;
export const TURNTABLE_DISCARDED_MESSAGE = turntableDiscardedText("turntable");
export const TURNTABLE_SAME_PATH_MESSAGE =
  "Choose a different name — the recording is a new file, never over the source.";
export const turntableSavedText = (savePath: string, kind: RecordTurntableKind = "turntable"): string =>
  `${recordTurntableTitle(kind)} saved to ${savePath}`;
export const turntableFailedText = (message: string, kind: RecordTurntableKind = "turntable"): string =>
  `${recordTurntableTitle(kind)} save failed: ${message}`;

/** Effects of a turntable save, injected. */
export interface RecordTurntableDeps {
  showSaveDialog: (defaultPath: string, ext: "mp4" | "webm") => Promise<string | undefined>;
  decodeBase64: (dataB64: string) => Uint8Array;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  post: (msg: HostToWebview) => void;
}

/**
 * One turntable/explode/configuration-sweep recording save (extracted from
 * cadHost's branch): the webview encoded the movie; the host only picks the
 * path and writes the bytes. Every outcome is a status post — nothing throws.
 */
export async function runRecordTurntable(
  deps: RecordTurntableDeps,
  args: { docPath: string; mime: string; dataB64: string; kind?: RecordTurntableKind },
): Promise<void> {
  const kind: RecordTurntableKind = args.kind === "explode" || args.kind === "configuration-sweep" ? args.kind : "turntable";
  try {
    const ext = turntableExtensionOf(args.mime);
    const savePath = await deps.showSaveDialog(turntableDefaultPath(args.docPath, ext, kind), ext);
    if (!savePath) {
      deps.post({ type: "status", text: turntableDiscardedText(kind) });
      return;
    }
    if (savePath === args.docPath) {
      deps.post({ type: "status", text: TURNTABLE_SAME_PATH_MESSAGE });
      return;
    }
    await deps.writeFile(savePath, deps.decodeBase64(args.dataB64));
    deps.post({ type: "status", text: turntableSavedText(savePath, kind) });
  } catch (err) {
    deps.post({ type: "status", text: turntableFailedText((err as Error).message, kind) });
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
    if (DISPLAY_ONLY_MESH_FORMATS.has(args.route.format) && !hasPanelTriangles(args.route.format)) {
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
    if (DISPLAY_ONLY_MESH_FORMATS.has(args.route.format) && !hasPanelTriangles(args.route.format)) {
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

/** Effects of the promote-to-B-rep flow, injected (cadHost owns dialogs + save). */
export interface PromoteToBrepDeps {
  pickFormat: () => Promise<{ format: Extract<CadFormat, "step" | "iges" | "brep"> } | undefined>;
  pickUnit: () => Promise<DisplayUnit>;
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readSource: () => Promise<Uint8Array>;
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  promote: (
    bytes: Uint8Array, sourceFormat: MeshParseFormat, targetFormat: Extract<CadFormat, "step" | "iges" | "brep">,
    unit: DisplayUnit, external?: GltfExternalBuffers, options?: { mergeFacets?: MergeFacetsOptions },
  ) => Promise<PromoteMeshResult>;
  postError: (message: string) => void;
}

/**
 * Mesh Health ▸ Promote to B-rep (extracted from cadHost's handle*):
 * comparable-mesh refusal by name, format pick, unit pick, then the kernel
 * writes through the save prompt. The options argument is passed only when
 * merging, so a plain promote stays byte-identical (cad 3.24.0 parity).
 */
export async function runPromoteToBrep(
  deps: PromoteToBrepDeps,
  args: { route: FileRoute; mergeFacets?: boolean },
): Promise<void> {
  const refusal = promoteRefusal(args.route);
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const meshFormat = args.route.format as MeshParseFormat;
  const picked = await deps.pickFormat();
  if (!picked) return;
  const unit = await deps.pickUnit();
  await deps.promptSaveAndWrite(EXPORT_EXTENSION[picked.format], EXPORT_LABEL[picked.format], async () => {
    const bytes = await deps.readSource();
    const result = await deps.promote(
      bytes, meshFormat, picked.format, unit,
      await deps.gltfBuffers(bytes),
      ...(args.mergeFacets ? [{ mergeFacets: validateMergeFacets(true) }] : []),
    );
    return result.bytes;
  });
}

/** Effects of the robust mesh repair, injected. */
export interface RepairMeshDeps {
  promptSaveAndWrite: (
    ext: string, filterLabel: string, getBytes: (savePath: string) => Promise<Uint8Array>,
  ) => Promise<string | undefined>;
  readSource: () => Promise<Uint8Array>;
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  repair: (bytes: Uint8Array, format: MeshParseFormat, external?: GltfExternalBuffers) => Promise<RepairMeshResult>;
  postError: (message: string) => void;
}

/**
 * Mesh Health ▸ Repair (robust) (extracted from cadHost's handle*): writes
 * a NEW watertight STL by tetrahedralizing and taking the volume mesh's
 * boundary — watertight by construction however broken the input was. The
 * user re-runs Check Healability themselves; chaining is deliberately not
 * done.
 */
export async function runRepairMesh(
  deps: RepairMeshDeps,
  args: { route: FileRoute },
): Promise<void> {
  const refusal = comparableMeshRefusal(args.route, "Repair (robust)", "Repair (robust) requires an STL/OBJ/PLY/glTF source.");
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const meshFormat = args.route.format as MeshParseFormat;
  await deps.promptSaveAndWrite("stl", "STL", async () => {
    const bytes = await deps.readSource();
    const result = await deps.repair(bytes, meshFormat, await deps.gltfBuffers(bytes));
    return result.stlBytes;
  });
}




export const SURFACE_TOOL_CANCELLED_MESSAGE = "Cancelled.";
export const SURFACE_TOOL_NOT_MESH_MESSAGE = "That file is not a meshio++-readable surface mesh.";

/** Effects of the surface tools, injected (cadHost owns the dialogs). */
export interface SurfaceToolDeps {
  readFile: (file: string) => Promise<Uint8Array>;
  pickMeshFile: () => Promise<string | undefined>;
  showSaveDialog: (args: { defaultPath: string; filterName: string; extensions: string[] }) => Promise<string | undefined>;
  projectMeshToCad: (
    meshBytes: Uint8Array, meshFormat: string, cadBytes: Uint8Array, cadFormat: string,
    ext: string, options: ProjectCadOptions,
  ) => Promise<ProjectCadResult>;
  growPrismLayers: (source: PrismSurfaceSource, ext: string, options: PrismLayersOptions) => Promise<PrismLayersResult>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * One Surface Tools request (extracted from cadHost's handleSurfaceTool):
 * `project_to_cad` (mesh picker → save → snap) and `grow_prism_layers`
 * (save → layer) over the open document's STEP/IGES source. Neither the
 * CAD source nor the picked mesh is ever written; pending edits are NOT
 * baked (the panel says so). Every failure posts surfaceToolError through
 * the epoch-guarded fail(), cancelled included.
 */
export async function runSurfaceTool(
  deps: SurfaceToolDeps,
  args: {
    requestId: string;
    tool: "projectToCad" | "prismLayers";
    modelPath: string;
    route: FileRoute;
    maxDistance?: number;
    targetSize?: number;
    firstHeight?: number;
    numLayers?: number;
    growth?: number;
    reverse?: boolean;
  },
): Promise<void> {
  const fail = (message: string, cancelled = false): void => {
    if (!deps.isCurrent()) return;
    deps.post({ type: "surfaceToolError", requestId: args.requestId, tool: args.tool, message, cancelled });
  };
  const refusal = surfaceToolRefusal(args.route);
  if (refusal) {
    fail(refusal);
    return;
  }
  try {
    const cadBytes = await deps.readFile(args.modelPath);
    if (args.tool === "projectToCad") {
      const meshPath = await deps.pickMeshFile();
      if (!meshPath) return fail(SURFACE_TOOL_CANCELLED_MESSAGE, true);
      const meshRoute = routeFile(meshPath);
      if (!meshRoute || meshRoute.strategy !== "meshio") return fail(SURFACE_TOOL_NOT_MESH_MESSAGE);
      const savePath = await deps.showSaveDialog({
        defaultPath: surfaceToolDefaultPath(args.modelPath, "projected.vtu"),
        filterName: "Surface mesh",
        extensions: ["vtu", "vtk", "msh"],
      });
      if (!savePath) return fail(SURFACE_TOOL_CANCELLED_MESSAGE, true);
      const overwrite = surfaceToolOverwriteRefusal(savePath, [args.modelPath, meshPath]);
      if (overwrite) return fail(overwrite);
      const ext = path.extname(savePath).toLowerCase();
      const meshBytes = await deps.readFile(meshPath);
      const options = (args.maxDistance ?? 0) > 0 ? { maxDistance: args.maxDistance } : {};
      const result = await deps.projectMeshToCad(meshBytes, meshRoute.format, cadBytes, args.route.format, ext, options);
      await deps.writeFile(savePath, result.outputBytes);
      const r = result.report;
      if (!deps.isCurrent()) return;
      deps.post({
        type: "surfaceToolResult",
        requestId: args.requestId,
        tool: "projectToCad",
        written: savePath,
        rows: projectToCadRows(r),
        warnings: r.warnings,
      });
      return;
    }
    const savePath = await deps.showSaveDialog({
      defaultPath: surfaceToolDefaultPath(args.modelPath, "layers.vtu"),
      filterName: "Layered mesh",
      extensions: ["vtu", "vtk", "msh"],
    });
    if (!savePath) return fail(SURFACE_TOOL_CANCELLED_MESSAGE, true);
    const overwrite = prismLayerOverwriteRefusal(savePath, args.modelPath);
    if (overwrite) return fail(overwrite);
    const ext = path.extname(savePath).toLowerCase();
    const result = await deps.growPrismLayers(
      { kind: "cad", bytes: cadBytes, meshioFormat: args.route.format, targetSize: args.targetSize! },
      ext,
      { firstHeight: args.firstHeight, numLayers: args.numLayers, growth: args.growth, reverse: args.reverse || undefined },
    );
    await deps.writeFile(savePath, result.outputBytes);
    const r = result.report;
    if (!deps.isCurrent()) return;
    deps.post({
      type: "surfaceToolResult",
      requestId: args.requestId,
      tool: "prismLayers",
      written: savePath,
      rows: prismLayerRows(r, result.numSurfaceTriangles),
      warnings: r.warnings,
    });
  } catch (err) {
    fail((err as Error).message);
  }
}

/** Effects of Fit to CAD, injected (cadHost owns the picks + save dialog). */
export interface FitMeshToCadRunDeps {
  pickLevel: () => Promise<FitToCadLevel | undefined>;
  showSaveDialog: (defaultPath: string) => Promise<string | undefined>;
  readSource: () => Promise<Uint8Array>;
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  fit: (bytes: Uint8Array, format: MeshParseFormat, options: FitMeshToCadOptions, external?: GltfExternalBuffers) => Promise<FitMeshToCadResult>;
  writeFile: (file: string, bytes: Uint8Array) => Promise<void>;
  post: (msg: HostToWebview) => void;
  postError: (message: string) => void;
}

/**
 * Fit to CAD (extracted from cadHost's handleFitMeshToCad): the analytic
 * counterpart of promote — replaces triangles with exact faces, always a
 * STEP, no format/unit picks (fitCad writes AP214 in the mesh's own
 * coordinates). A dismissed level pick writes nothing; the outcome post
 * carries the fit report because an invalid solid is still written.
 */
export async function runFitMeshToCad(
  deps: FitMeshToCadRunDeps,
  args: { route: FileRoute; docPath: string },
): Promise<void> {
  const refusal = comparableMeshRefusal(args.route, "Fit to CAD", "Fit to CAD requires an STL/OBJ/PLY/glTF source.");
  if (refusal) {
    deps.postError(refusal);
    return;
  }
  const meshFormat = args.route.format as MeshParseFormat;
  // cad 3.37's fit level: the defaults leave a rough or organic skin mostly
  // faceted, refining the patches first is the measured fix.
  const level = await deps.pickLevel();
  if (!level) return;
  const savePath = await deps.showSaveDialog(path.join(path.dirname(args.docPath), `${baseStemOf(args.docPath)}.step`));
  if (!savePath) return;
  try {
    const sourceBytes = await deps.readSource();
    const result = await deps.fit(sourceBytes, meshFormat, { ...level.options }, await deps.gltfBuffers(sourceBytes));
    await deps.writeFile(savePath, result.stepBytes);
    deps.post(fitOutcomeMessage(result.report, savePath));
  } catch (err) {
    deps.postError(`Fit to CAD failed: ${(err as Error).message}`);
  }
}

/** Macro/preset library handlers live in cadLibraries.ts (split at the module-size ceiling). */
export * from "./cadLibraries";
/** Reads a B-rep and its edit tail for the two read-only size panels. */
export interface SizeReportDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  findSmallFeatures: (bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[], options?: { sizeMax: number }) => Promise<{ report: SmallFeatureReport }>;
  measureEntitySizes: (bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[], entity: "edge" | "face" | "solid") => Promise<Array<{ id: string; size: number }>>;
  isCurrent: () => boolean;
  post: (message: HostToWebview) => void;
}

/** The Small features and Feature sizes panels, ported from provider.ts. Read-only. */
export async function runSizeReport(
  deps: SizeReportDeps,
  isBRep: boolean,
  msg: { type: "smallFeaturesRequest"; requestId: string; sizeMax?: number } | { type: "featureSizesRequest"; requestId: string; entity: "edge" | "face" | "solid" },
): Promise<void> {
  const small = msg.type === "smallFeaturesRequest";
  try {
    if (!isBRep) {
      throw new Error(small
        ? "Small-feature detection needs a B-rep source; a mesh has no analytic B-rep faces to rank."
        : "Feature sizes need a B-rep source; a mesh has no analytic edges, faces or solids to measure.");
    }
    if (small && msg.sizeMax !== undefined && !(Number.isFinite(msg.sizeMax) && msg.sizeMax > 0)) {
      throw new Error("Requested size must be a positive number (model units).");
    }
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    if (!deps.isCurrent()) return;
    for (const w of scadWarnings) deps.post({ type: "status", text: w });
    const format = src.format as OcctSourceFormat;
    if (msg.type === "smallFeaturesRequest") {
      const result = await deps.findSmallFeatures(src.bytes, format, deps.tailOps(), msg.sizeMax !== undefined ? { sizeMax: msg.sizeMax } : undefined);
      if (deps.isCurrent()) deps.post({ type: "smallFeaturesResult", requestId: msg.requestId, report: result.report });
    } else {
      const facts = await deps.measureEntitySizes(src.bytes, format, deps.tailOps(), msg.entity);
      if (deps.isCurrent()) deps.post({ type: "featureSizesResult", requestId: msg.requestId, entity: msg.entity, histogram: sizeHistogram(facts) });
    }
  } catch (err) {
    if (deps.isCurrent()) deps.post({ type: small ? "smallFeaturesError" : "featureSizesError", requestId: msg.requestId, message: (err as Error).message });
  }
}
