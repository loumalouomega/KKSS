/**
 * Macro and meshing-preset library mutations of the CAD host, split out of
 * cadPanels.ts when it passed the module-size ceiling (roadmap item 36):
 * macro runs (bundled-shadow merge, override merge, status wording),
 * preset apply/save/delete and macro save/delete (one bundled-starter
 * delete backstop parameterized by noun). Every runner takes injected
 * effects; cadHost keeps dialogs, sidecar IO and panel refreshes.
 * cadPanels.ts re-exports this module so existing imports keep working.
 */
import * as path from "node:path";
import type { MeshOptions } from "../../../cad/src/meshOptions";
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