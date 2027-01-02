import { simulationRequest } from "../../problemtypes/cad/storage.js";
import { finishOpen } from "./services/performance";
import { cadFieldMessage, type FieldRequest } from "./services/viewFieldTool";
import { sanitizeSelection, type SelectionSummary } from "./services/selectionSummary";
import { diffPartIdentities } from "./services/partIdentity";
/**
 * CAD mode host adapter — a 1:1 port of cad/src/provider.ts's
 * resolveCustomEditor message loop onto Electron primitives.
 *
 * Substitutions relative to the extension (everything else is unchanged and
 * imported straight from the submodule):
 *   webview.postMessage            → WebContentsView.webContents.send
 *   onDidReceiveMessage            → ipcMain.on("cad:toHost")
 *   vscode.workspace.fs            → node:fs/promises (the cad *Store.ts
 *                                    files re-implemented over the vscode-free
 *                                    *Sidecar parse/serialize modules,
 *                                    including layersStore over layersSidecar)
 *   webview.asWebviewUri           → toKkssUrl (kkss-file:// scheme)
 *   OCCT/Gmsh service calls        → cadCompute worker RPC (same signatures,
 *                                    extensionPath = out/cad-runtime)
 *   showOpenDialog/showSaveDialog  → services/dialogs
 *   showQuickPick                  → services/quickPick modal window
 *   vscode.openWith                → hooks.onOpenRequest (router)
 *   cadPreview.openscadBinary      → the cadOpenscadBinary stateStore key
 *   cadPreview.openscadBackend     → cadOpenscadBackend (auto/cgal/manifold)
 *   cadPreview.openscadLibraryPaths → cadOpenscadLibraryPaths (OPENSCADPATH
 *                                    prepend, conversion child only)
 *                                    (Settings ▸ CAD Viewer Defaults), since
 *                                    the shim's getConfiguration always
 *                                    resolves to the caller's default
 *
 * Deliberately NOT ported from cad 1.12.0:
 *   - The provider's `spaceMouseConnect`/`spaceMouseDisconnect` *commands*
 *     (no KKSS analogue, like every `cad-preview.*` command). The device
 *     itself IS supported since roadmap item 30: Electron's WebHID reads it
 *     in the view preload (no `node-hid`, so node-pty stays the only native
 *     module), reports parse through cad's pure `spaceMouseReports`, and
 *     this host relays them as the same `spacemouse` message the provider
 *     posts — toggled per tab from View ▸ 3D Mouse.
 *   - The Models activity-bar view (cad/src/modelsView.ts): a VS Code TreeView
 *     over the workspace folders, which KKSS has no analogue of and whose job
 *     the home screen and the Open dialog already do.
 *
 * Deliberately NOT ported from cad 2.5.0:
 *   - The `cad-preview.zoomToSelection` command (and the provider's
 *     `zoomToSelection()` → `{type:"zoomToSelection"}` relay). Like every other
 *     `cad-preview.*` command it has no KKSS analogue; the Select menu's own
 *     "Zoom to selection" button is purely webview-side and works unchanged.
 *
 * cad 3.0.0's chrome redesign added two host → webview messages, both ported
 * here: `kernelStatus` (readiness, fed by cadComputeClient's tracker and fanned
 * out to every tab — the provider's constructor subscription) and
 * `documentInfo` (the menubar chip). The chip is a FAITHFUL port of the
 * provider's predicate: an edited STEP/IGES/BREP/STL/OBJ/PLY reads "N unsaved
 * edits" until File ▸ Save bakes the tail into the source (`saveDocument`, with
 * the ordering owned by `cadSaveInPlace.ts`), which advances `bakedThrough`.
 * That is accurate by cad's own definition — the source file does not yet
 * contain what is on screen.
 *
 * cad 3.16.0 (v3.14.0 → v3.16.0) ported, message for message against
 * provider.ts:
 *   - The OpenSCAD Customizer (`scadParams`/`scadOverrides` on ready, the
 *     `scadApplyOverrides` handler, the `<model>.scad-params.json` sidecar as the
 *     eighth `*Store.ts` re-implementation, and the defines replayed by
 *     `readOcctSource` on every conversion so opening, edits, BOM/hole-table/
 *     clash/health/measure, meshing and export all see the applied values).
 *     The preprocess archive carries the sidecar both ways. NOT ported: the
 *     source-file and sidecar watchers that re-post on an external change, for
 *     the same reason the include-tracking watchers are absent — KKSS has no
 *     source watcher (the conversions' own caching/depfile work comes free
 *     through `resolveEffectiveSource`).
 *   - Clash clearance (`minClearance` on both requests, including the same
 *     numeric guard, so an unusable value never reaches OCCT).
 *   - `color()` → Parts: `handleBRep` now returns the base shape's colour
 *     groups and `loadModel` chains them into `autoCreateCsgColorParts`, with
 *     the provider's own guards (edit-free tail, no existing Parts).
 *   - `documentInfo.relativePath` for Copy reference — relative to the EXPLICIT
 *     project root only (see `relativePath`), never an invented path.
 *   - Scene formats (Collada/AMF/USD/VRML/FBX/3MF) route through the three
 *     strategy; since cad 4.2 the host runs Three.js's own loaders under Node
 *     for Collada/AMF/USD/VRML/FBX so those five are host-comparable mesh
 *     sources. Only `.3mf` remains display-only, refused by name through
 *     cad's own `displayOnlyMeshMessage` (see `requireComparableMesh`).
 *   - The Printability panel (`printabilityRequest` → `printabilityResult` /
 *     `printabilityError` over `docPipeline.checkPrintability`), including the
 *     tolerant read of the bundled starter limits
 *     (dist/process-limits/starter-limits.json).
 *   - cad 3.28.0's Draft panel (`draftRequest` → `draftResult` / `draftError`
 *     over `draftAnalysisHost.checkDraft`), including the per-corner draft
 *     overlay and the same display-only refusal as printability.
 *   - cad 4.0.0's B-rep panels and STEP facts, message for message:
 *     `contextLost` (log only), `sketchSolveRequest` (PlaneGCS in the compute
 *     worker; a clean solve writes solved numbers back into the ops + edits
 *     sidecar and replays), `curvatureRequest`, `sheetRequest`,
 *     `symmetryRequest`, `flowVolumeExtract` (a NEW STEP + role-set Parts
 *     sidecar beside the source; the source is never written) and
 *     `recordTurntable` (the webview's encoded orbit bytes to a picked path).
 *     Sketch constraints ride the edits sidecar (`currentSketchConstraints`,
 *     hydrated with the ops everywhere they are and threaded through the
 *     local `writeEdits` — omitted means "keep what is on disk", the
 *     configurations rule), and every `postEdits` also posts `sketchState`.
 *     `handleBRep` also returns the STEP layer/material facts, chained into
 *     `autoCreateStepLayerParts` under the `color()` guards (unedited STEP,
 *     empty Parts sidecar), while the file's PMI facts post as a display-only
 *     `stepPmi` list. The crinkle-cut tet data rides `meshingResult`.
 *   - `edits.externalFrom` (cad 3.16.0) IS carried: the document watcher's
 *     sidecar-change reload posts it through `reloadFromDisk`/`postEdits`, so
 *     the badge that marks another writer's append works without a cad-style
 *     watcher inside this host (roadmap item 37g, closed).
 */
import { app, dialog, ipcMain, shell, WebContentsView, type IpcMainEvent } from "electron";
import { buildIssueDraft, issueUrl } from "../../cad/src/issueDraft";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import { progressToast, toast } from "./services/notifications";
import * as path from "node:path";
import * as os from "node:os";
import { currentLocale, t } from "../shared/i18n";
import {
  routeFile,
  COMPARABLE_MESH_FORMATS,
  matchExtension,
  type CadFormat,
  type FileRoute,
  type MeshParseFormat,
} from "../../cad/src/fileRouter";
import { resolveEffectiveSource } from "../../cad/src/scadService";
import { parseScadParameters, validateScadOverrides, type ScadValue } from "../../cad/src/scadParams";
import { parseScadOverridesJson } from "../../cad/src/scadOverridesSidecar";
import {
  buildPartsFromCsgColors,
  csgColorPartsNote,
  type CsgColorGroup,
} from "../../cad/src/csgColorParts";
// cad 4.0.0: STEP layers/materials → Parts (the colour()>Parts twin) and the
// read-only PMI list, plus the sketch panel's constraint descriptions.
import {
  buildPartsFromXcafFacts,
  xcafLayerPartsNote,
  type XcafLayerFactsReport,
} from "../../cad/src/xcafLayerParts";
import { formatPmiDimension } from "../../cad/src/xcafPmi";
import { PALETTE } from "../../cad/src/webview/partsModel";
import { describeSketchConstraint, remapSketchConstraints, sameIndices, type SketchConstraint } from "../../cad/src/sketchConstraints";
import { handleSketchHostMessage } from "./services/cadSketchHost";
import type { AssemblyHost } from "../../cad/src/assemblyHost";
import type { RulesHost } from "../../cad/src/rulesHost";
import { openStored, rebindWithStored } from "./services/cadDesignRules";
import { applyScadOverrides } from "./services/cadScadOverrides";
import { showDrawingSheetForm } from "../../cad/src/drawingSheetForm";
import { answerHexReadiness, exportFrameBeams, exportSheet, rebuildBrep, selectedFaces } from "./services/cadDrawingSheet";
import type { SketchSolveReport } from "../../cad/src/sketchSolver";
import { DISPLAY_ONLY_MESH_FORMATS, displayOnlyMeshMessage } from "../../cad/src/fileRouter";
import { normalizeDetailEdgeAreaRatio } from "../../cad/src/detailEdges";
import { resolveSizeFieldFile } from "../../cad/src/sizeFieldFile";
import { recommendedSizeFromHandoffJson, recommendedSizeInMm } from "../../cad/src/physicsSizeLadder";
import type { NamedPose } from "../../cad/src/poseTransforms";
import type { Pipeline } from "../../cad/src/mcpTools";
import type { Joint } from "../../cad/src/joints";
import { SVG_VIEWS } from "../../cad/src/svgSilhouette";
import type { CompareSource } from "../../cad/src/modelDiffHost";
import { carryParts } from "./services/cadCarryParts";
import { findBlendSize } from "./services/cadBlendSize";
import type { Axis } from "../../cad/src/printability";
import { resolveExternalBuffers, type GltfExternalBuffers } from "../../cad/src/gltfParser";
import {
  encodeBuffer,
  type HostToWebview,
  type WebviewToHost,
  type Layer,
  type Part,
  type SelectorSynthesizeResultEntry,
} from "../../cad/src/protocol";
import {
  exportTargetsFor,
  EXPORT_EXTENSION,
  EXPORT_LABEL,
  MESH_SAVE_IN_PLACE_FORMATS,
  SAVE_IN_PLACE_FORMATS,
  UNIT_CONVERTIBLE_FORMATS,
} from "../../cad/src/exportTargets";
import {
  recoverInterruptedSave,
  savePaths,
  type SaveRecoveryDeps,
  type SaveRecoveryResult,
} from "../../cad/src/saveRecovery";
import { emptyPartsFile, parsePartsJson, type PartsFile } from "../../cad/src/partsSidecar";
import {
  parseLayersFile,
  layersWithDefault,
  resolveLayerDrawFilter,
  type LayerDrawSubset,
} from "../../cad/src/layersSidecar";
import {
  parseEditsJson,
  replayTail,
  type ParsedEdits,
} from "../../cad/src/editsSidecar";
import { parseMeshJson } from "../../cad/src/meshOptionsSidecar";import { parseAnnotationsJson } from "../../cad/src/annotationsSidecar";
import { buildPreprocessZip, readPreprocessZip } from "../../cad/src/preprocessArchive";
import {
  normalizeTessellationQuality,
  tessellationParamsFor,
  DEFAULT_TESSELLATION_QUALITY,
  type TessellationQuality,
} from "../../cad/src/tessellationQuality";
import {
  applyStlPartSizeOverride,
  scaleMeshOptionsForUnit,
  scalePartsMeshSizeForUnit,
  SIZE_MAX_SENTINEL,
  type MeshOptions,
} from "../../cad/src/meshOptions";
import { meshExportFormat, constraintExportWarning } from "../../cad/src/meshExportFormats";
import { dropInterfaceFacets, mdpaConstraintSummary, parseMdpaConstraintLinks } from "../../cad/src/mdpaConstraints";
import {
  rankFileName,
  partitionManifestName,
  partitionManifestJson,
  partitionWarnings,
  PARTITION_LAYOUT_NOTE,
} from "../../cad/src/mdpaPartition";
import { validateMergeFacets } from "../../cad/src/meshFacetMerge";
import { DISPLAY_UNITS, UNIT_LABELS, unitScaleFactor, type DisplayUnit } from "../../cad/src/lengthUnits";
import { detectStepLengthUnit } from "../../cad/src/stepUnits";
import { detectIgesLengthUnit } from "../../cad/src/igesUnits";
import { resolveCadMeshInput } from "./cadMeshInput";
import { rebaseOpOutcomes } from "./cadOpOutcomes";
import {
  saveBrepInPlace,
  saveMeshInPlace,
  type BrepSaveFormat,
  type MeshSaveFormat,
  type SaveFs,
  type SaveOutcome,
} from "./cadSaveInPlace";
import { normalizeViewerDefaults } from "../../cad/src/viewerDefaults";
import { applySuppression, effectiveVariables, findConfiguration, validateConfigurationState, type Configuration, type ConfigurationState } from "../../cad/src/configurations";
import { validateEditOp, type EditOp } from "../../cad/src/editOps";
import { resolvePlaneRefs } from "../../cad/src/planeRefs";
import { emitPrimitiveOps } from "../../cad/src/primitiveEmit";
import type { MeshioOpSpec } from "../../cad/src/meshioOps";
import { validateMmgOptions } from "../../cad/src/mmgOptions";
import { remeshedParts } from "../../cad/src/mmgParts";
import { meshioCompanionCandidates } from "../../cad/src/meshioCompanions";
import type { MeshioCompanion } from "../../cad/src/meshioService";
import type { ParamVariable } from "../../cad/src/editVariables";
import type {
  Annotation,
  ViewState,
  ConstructionPlane,
  MeshPresetSummary,
} from "../../cad/src/protocol";
import {
  mergeScriptOverrides,
  scriptParameters,
  type ScriptLibrary,
} from "../../cad/src/scriptLibrary";
import { mergeScriptLibraries } from "../../cad/src/starterMacros";
import { ThumbCache, fetchThumbnail } from "../../cad/src/standardPartsThumbs";
import {
  effectivePresetOptions,
  mergePresetLibraries,
  type MeshPresetLibrary,
} from "../../cad/src/meshPresets";
import {
  resolvePlate,
  resolveProcess,
} from "../../cad/src/processLimits";
import { compileParametricScript } from "../../cad/src/parametricScript";
import { evaluateVariables } from "../../cad/src/editVariables";
import { answerVariablesRequest } from "./services/cadVariableSweep";
import type { MeshGenerationInput } from "../../cad/src/gmshService";
import { sweepOutputName, SWEEP_NOTE, validateSweepSizes, type MeshSweepOutcome } from "../../cad/src/meshSweep";
import { answerWallFit } from "./cadWallFit";
import { surfaceRepair } from "./services/cadSurfaceRepair";
import { cadCompute, kernelState, onKernelState, runOwnedJob, jobStatus, cancelOwnedJob } from "./cadComputeClient";
import { runCadMeshSweep } from "./cadMeshSweep";
import { toKkssUrl, allowRoot } from "./protocol";
import { projectRoot } from "./services/projectRoot";
import { showOpenDialog, showSaveDialog } from "./services/dialogs";
import { showQuickPick, showInputBox } from "./services/quickPick";
import { stateStore } from "./services/stateStore";
import { logMessage } from "./services/outputBus";
import { entryForVscode } from "./services/settings/registry";
import { writeFileAtomic } from "./services/atomicWrite";
import { CAD_SIDECAR } from "./services/sidecarSuffixes";
import { ViewRequestCorrelator } from "./services/viewRequestCorrelator";
import { macroSummaries, meshPresetSummaries } from "./services/cadLibrarySummaries";
import { applyInterfaceDrop, baseStemOf, blankModelDefaultPath, BLANK_MODEL_CREATED_MESSAGE, blankModelExistsMessage, blankModelRouteRefusal, comparableMeshRefusal, deviationMaxOf, exportDefaultPathOf, exportTargetChoices, exportUnitChoices, fitLevelByLabel, fitLevelChoices, fitOutcomeMessage, fixupGeoUnrolledXao, geometryMessage, h5CompanionName, LAYER_FILTER_BREP_ONLY_MESSAGE, LAYER_FILTER_EMPTY_MESSAGE, layerFilterChoices, layerFilterNames, layerFilterOmitted, loadMeshBytesMessage, meshioOpsExtension, meshioPartsOutcome, meshOpStepText, meshSweepResultMessage, overwriteExistingMessage, partitionOutputsOf, partitionStatusText, partitionStemOf, preprocessRouteRefusal, primitiveExportRefusal, primitiveMacroNamePrompt, primitiveMacroProbeRefusal, primitiveMacroScriptDoc, prismLayerOverwriteRefusal, prismLayerRows, projectToCadRows, promoteFormatChoices, promoteRefusal, rebaseSketchEntities, remeshAlreadyExistsMessage, remeshCancelledMessage, remeshDefaultPath, remeshResultMessage, remeshTargetRefusal, remeshTargets, rewriteCompanionReference, ENTITY_FACTS_ROUTE_MESSAGE, runBom, bomOrigins, runBrepHealth, runClashCheck, runColorField, runEntityFacts, runFitRegion, runResolveSelector, runClashCheckAll, runFlowVolumeExtract, runHoleTable, runMassProperties, runMeasureExact, runMeshHeal, runMeshDeviation, runMeshingExport, runPassages, runPrimitiveRecognize, runQualityGate, runSelectEntities, runSelectorSynthesize, OP_PREVIEW_ROUTE_MESSAGE, runMeshioOps, runOpPreview, runMacroRun, runMacroSaveCurrent, runMacroDelete, runMeshPresetApply, runMeshPresetSaveCurrent, runMeshPresetDelete, runRecordTurntable, runDraft, runSizeReport, runCurvature, runSheet, runSymmetry, runPrintability, runSketchSolve, runPromoteToBrep, runRepairMesh, runSurfaceTool, runFitMeshToCad, runDecomposeExport, runDecomposeSaveMacro, runExportSilhouette, runExportModel, runNewBlankModel, runHealPartSelectors, runSavePreprocess, runLoadPreprocess, runMeshioOpsSaveFlow, runHandleBRep, runHandleMeshio, runLoadModel, runAutoCreateCsgColorParts, runAutoCreateStepLayerParts, runAutoCreateMidSurfaceParts, runRebindPartsOnChange, sendFrameProfilesTo, type HandleBRepFacts, runStandardPartsSearch, runStandardPartsThumbs, runStandardPartsInsert, runImportText, runMeshingGenerate, runMeshingSweepBody, runRemeshJobBody, savedMacroMessage, shouldConsiderCsgColorParts, shouldConsiderStepLayerParts, silhouetteContentOf, silhouetteRefusal, silhouetteViewChoices, stepFaceColoursAction, stepPmiMessage, surfaceToolDefaultPath, surfaceToolOverwriteRefusal, surfaceToolRefusal, writeCompanionFixup, xaoCompanionName } from "./services/cadExportText";
import { BREP_FORMATS, cadDocumentDirty, configStateOf, configSuppressionSaveRefusalOf, effectiveEditsOf, loadRouteKind, nextDocumentInfoSync, panelSource, relativePathOf, requireBRepFormat, requireComparableMeshFormat, requireMeshFormat, type OcctSourceFormat } from "./services/cadConfigState";

/**
 * stateStore keys backing the viewer defaults the extension gets from its
 * `cadPreview.*` settings — see `sendViewerDefaults`. Derived from the settings
 * registry (services/settings/registry.ts), which is what the Settings page
 * writes, so the two cannot name different keys.
 *
 * `openscadBinary` (cad 1.12.0) is the executable the `.scad` → `.csg`
 * conversion falls back to. Since cad 3.26.0 the conversion is WASM-first
 * (the bundled build needs no install); unset still means "resolve `openscad`
 * on PATH", the submodule's own default, and the OPENSCAD_BINARY environment
 * variable stays the headless escape hatch and already reaches the MCP child
 * through its inherited env. `openscadBackend` (cad 3.12.0, auto|cgal|manifold) and
 * `openscadLibraryPaths` (extra OPENSCADPATH folders) ride the same
 * `resolveEffectiveSource` call — see `readOcctSource`, which spreads all
 * three so no entry point configures one and forgets the others.
 * `tessellationQuality` is read fresh on every B-rep load.
 */
const cadKey = (key: string): string => entryForVscode("cadPreview", key)!.storeKey!;
export const CAD_DEFAULT_KEYS = {
  background: cadKey("background"),
  meshSizePreset: cadKey("defaultMeshSizePreset"),
  showGridAndAxes: cadKey("showGridAndAxesOnOpen"),
  upAxis: cadKey("upAxis"),
  singleKeyCommands: cadKey("singleKeyCommands"),
  navigationPreset: cadKey("navigationPreset"),
  // cad 3.46.0 flipped the upstream ribbon default to off while KKSS keeps it
  // on: no `vscode` mapping (NOT_APPLICABLE), so the store key is literal.
  ribbon: "cadRibbon",
  ribbonCommands: cadKey("ribbonCommands"),
  keymap: cadKey("keymap"),
  tessellationQuality: cadKey("tessellationQuality"),
  detailEdgeAreaRatio: cadKey("detailEdgeAreaRatio"),
  showStepColors: cadKey("showStepColors"),
  openscadBinary: cadKey("openscadBinary"),
  openscadBackend: cadKey("openscadBackend"),
  openscadLibraryPaths: cadKey("openscadLibraryPaths"),
  frameProfileLibraryPaths: cadKey("frameProfileLibraryPaths"),
} as const;

/** Debounce window for autosaving the parts/edits/mesh-options sidecars (provider.ts). */
const PARTS_SAVE_DEBOUNCE_MS = 500;

/**
 * What the OCCT pipeline accepts as a *source*. `.csg` joined it in cad 1.12.0
 * (OpenSCAD's evaluated form, built kernel-side into an opaque base shape, like
 * a STEP import rather than an op history), and `.scad` reaches it by
 * converting to `.csg` first — see `readOcctSource`, after which nothing
 * downstream ever sees "scad". A FreeCAD document takes the same route and
 * leaves it as "brep".
 *
 * Export *targets* stay `BREP_FORMATS`: both OpenSCAD formats are import-only.
 */
const CAD_OPEN_FILTER = {
  name: "CAD / Mesh",
  // Mirrors provider.openFileDialog's own filter — the second and third rows
  // are the meshio++ route (cad 1.2.x, extended in 1.5.1). Note the router
  // still prefers post mode for those (app/main/router.ts); this dialog is the
  // CAD-mode importer. Electron matches the final dot-segment only, so GiD's
  // compound `post.msh` is covered by the plain `msh` entry.
  extensions: [
    "stl", "obj", "ply", "gltf", "glb", "3mf", "dae", "amf", "usd", "usda", "usdc", "usdz", "wrl", "fbx", "step", "stp", "iges", "igs", "brep", "csg", "scad", "FCStd", "fcstd", "xao",
    "vtk", "vtu", "med", "cgns", "exo", "e", "xdmf", "mdpa", "foam",
    "msh", "msh2", "inp", "unv", "su2", "mesh",
  ],
};

/**
 * cad 1.5.0's linked cameras relay. In the extension one provider owns every
 * panel, so both the flag and the session registry are instance state; here a
 * tab is its own CadHost, so "every other open CAD view" is this module-level
 * registry instead. Entries are added on construction and removed on dispose.
 */
const liveHosts = new Set<CadHost>();

// cad 3.0.0's status bar. The provider subscribes once in its constructor and
// posts to every session; the same shape here, since one worker serves every
// tab. Module-level and never unsubscribed: it is process-lifetime, like the
// worker itself, and a host that is gone has left `liveHosts`.
onKernelState((state) => {
  for (const host of liveHosts) host.postKernelStatus(state);
});

/**
 * cad 2.5.0's Standard-Parts thumbnails. The provider keeps one `ThumbCache`
 * for every open document (the catalog is document-independent); each tab is
 * its own CadHost here, so it is module-level like `liveHosts`. Session-scoped
 * by construction, and only successful fetches are stored.
 */
const thumbsCache = new ThumbCache();

let camerasLinked = false;

import {
  readParts, readPartsFile, writeParts, readLayers, writeLayers, readEdits, writeEdits,
  readAnnotations, writeAnnotations, readViewState, writeViewState,
  readPlanes, writePlanes, readScadOverrides, writeScadOverrides,
  readMacros, writeMacros, readBundledMacros,
  readMeshPresets, writeMeshPresets, readBundledMeshPresets, readBundledProcessLimits,
  readMeshOptionsWithNotes, readMeshOptions, writeMeshOptions, writeGeoScript,
} from "./cadSidecars";

// -----------------------------------------------------------------------------

export interface CadHostHooks {
  projectMaterials?: () => import("../../cad/src/protocol").ProjectMaterial[];
  /** Open a file chosen outside this host (router decides the mode). */
  onOpenRequest(fsPath: string): void;
  /** Current file changed (shell title). */
  onTitle(fileName: string | null): void;
  /** A mesh file was exported to disk (post mode may want to open it).
   * `sourcePath` is the CAD document it was exported from, so the layer
   * sync can translate `<source>.layers.json` into the target's view sidecar. */
  onMeshExported(fsPath: string, sourcePath: string): void;
  /** The tab's unsaved state flipped (drives the tab dot). */
  onDirtyChanged(): void;
  /** Modal "Save in place" / Cancel for a bake into the source file. */
  confirmSaveInPlace(message: string): Promise<boolean>;
  /** A tab's 3D-mouse connection state flipped (View ▸ 3D Mouse checkbox). */
  onSpaceMouseChanged?(): void;
  /** The viewer's WebGL context was lost (cad 4.0.0 `contextLost`): the page
   *  is alive but blank. `sessionId` is this host's tab id, because the hooks
   *  object is shared across tabs. */
  onContextLost(sessionId: string): void;
  /** Before an interactive Part deletion is written to the Parts sidecar:
   *  return false to cancel and restore the previous Parts panel (studies may
   *  reference the Part, item *Region references survive...*). */
  confirmPartRemoval?(filePath: string, removed: Array<{ id?: string; name: string }>): Promise<boolean>;
}

/** The real filesystem, shaped for `cadSaveInPlace`. */
const SAVE_FS: SaveFs = {
  readFile: (p) => fs.readFile(p),
  writeFile: (p, bytes) => fs.writeFile(p, bytes),
  copyFile: (from, to) => fs.copyFile(from, to),
  rename: (from, to) => fs.rename(from, to),
  rm: (p) => fs.rm(p, { force: true }),
};

/**
 * cad 3.47.0 STEP per-face colours need a STEPCAF read in the shared OCCT
 * instance. With that read on, the kernel crashes on the reload after the second
 * File ▸ Save in CI (`tools/e2e/cad-save.mjs`) — the same SIGSEGV family
 * `deferAssemblyTree: false` works around — so the read is dormant (the viewer
 * is sent an empty list) until it is proven safe. `cadPreview.showStepColors`
 * and the `faceColours` message wiring stay in place, like `assemblyPending`.
 */
const STEP_COLOUR_READ = false;

export class CadHost {
  private doc: { path: string; route: FileRoute | undefined } | undefined;
  /** Webview round-trips with no timeout of their own (mesh export,
   *  screenshot): settled by id, rejected wholesale on dispose. */
  private readonly pendingExports = new ViewRequestCorrelator("kkss-export");
  private partsSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private layersSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private editsSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private meshSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private annotationsSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private viewSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private planesSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private currentPlanes: ConstructionPlane[] = [];
  private currentEdits: EditOp[] = [];
  private readonly cancelledVariableSweeps = new Set<string>();
  private currentVariables: ParamVariable[] = [];
  /** Design table: named variable-override sets + the applied one. Resolution
   *  happens in the webview; the host only carries and persists them. */
  private currentConfigurations: Configuration[] = [];
  private currentActiveConfiguration: string | null = null;
  /** Sketch constraints (cad 4.0.0, roadmap 6.4 Phase 1): adopted from the edits
   *  sidecar wherever the ops are; the panel lists them and Solve runs them
   *  host-side. `lastSketchReport`/`lastSketchSkipped` are the last solve's
   *  facts (cleared when the ops change underneath them). Keeps those of an
   *  undone op too, as redo brings it back: read `liveSketchConstraints`. */
  private currentSketchConstraints: SketchConstraint[] = [];
  private liveSketchConstraints = (): SketchConstraint[] => remapSketchConstraints(this.currentSketchConstraints, sameIndices(this.currentEdits.length));
  private lastSketchReport: SketchSolveReport | null = null;
  private lastSketchSkipped: Array<{ index: number; reason: string }> = [];
  /** The sidebar panel the webview last reported focused (`panelFocused`, cad
   *  3.45.0's embedder contract) — what Shift+F1's context help opens on. */
  private focusedPanelId: string | undefined;
  /** The focused panel's DOM id, for Help ▸ Help for This Screen. */
  focusedPanel(): string | undefined {
    return this.focusedPanelId;
  }
  /** The viewer's last `selectionChanged` report (embedder contract),
   *  normalized for the chat context suffix; undefined when nothing is
   *  selected or no document is open. */
  private selection: SelectionSummary | undefined;
  selectionSummary(): SelectionSummary | undefined {
    return this.selection;
  }
  /** This tab's view contents — what `app__view_snapshot` captures. */
  viewWebContents(): WebContentsView["webContents"] {
    return this.view.webContents;
  }
  /** Pending embedder round-trips (`app__view_command*`, `app__view_field`), by requestId. */
  private readonly viewRequests = new ViewRequestCorrelator("kkss-view");
  /** The viewer's command catalogue, unfiltered (services/viewCommands.ts filters it). */
  async requestCommandCatalogue(): Promise<Array<{ id: string; title: string; category: string; available: boolean; reason?: string }>> {
    if (!this.doc) throw new Error("No CAD document is open in the focused tab.");
    const requestId = this.viewRequests.nextId();
    const reply = this.viewRequests.await<Array<{ id: string; title: string; category: string; available: boolean; reason?: string }>>(requestId, 5000, "The CAD view did not answer in time.");
    this.post({ type: "requestCommandCatalogue", requestId });
    return reply;
  }
  /** Run one catalogue command by id in this tab's viewer. */
  async runViewCommand(id: string): Promise<{ ok: boolean; reason?: string }> {
    if (!this.doc) throw new Error("No CAD document is open in the focused tab.");
    const requestId = this.viewRequests.nextId();
    const reply = this.viewRequests.await<{ ok: boolean; reason?: string }>(requestId, 5000, "The CAD view did not answer in time.");
    this.post({ type: "runCommand", id, requestId });
    return reply;
  }
  async showField(request: FieldRequest): Promise<Record<string, unknown>> {
    if (!this.doc) throw new Error("No CAD document is open in the focused tab.");
    const requestId = this.viewRequests.nextId(), message = cadFieldMessage(request, requestId);
    const reply = this.viewRequests.await<Record<string, unknown>>(requestId, 5000, "The CAD view did not answer in time."); this.post(message); return reply;
  }
  /** Frame the current selection (the viewer's own `zoomToSelection`). */
  zoomToSelection(): void {
    if (this.doc) this.post({ type: "zoomToSelection" });
  }
  private configState(): ConfigurationState {
    return configStateOf(this.currentConfigurations, this.currentActiveConfiguration);
  }
  /** The ops every replay consumes: `currentEdits` with the active configuration's suppressed indices overlaid.
   *  `currentEdits` itself is never touched, so the user's own suppress toggle stays independent (provider.effectiveEdits). */
  private effectiveEdits(): EditOp[] {
    return effectiveEditsOf(this.currentEdits, this.currentConfigurations, this.currentActiveConfiguration);
  }
  /** Refusal when a save would bake away a tail op the active configuration suppresses, or null. */
  private configSuppressionSaveRefusal(): string | null {
    return configSuppressionSaveRefusalOf(this.currentEdits, this.currentConfigurations, this.currentActiveConfiguration, this.currentBakedThrough);
  }
  /**
   * File ▸ Report Issue… / a ⚠ row / a kernel-crash button (cad 3.38.0, provider.reportIssue). Builds a
   * redacted draft (no model bytes), shows it in a modal for review and — only on an explicit click —
   * hands the prefilled `issues/new` URL to the OS browser. Nothing is sent automatically.
   */
  private async reportIssue(modelPath: string, error?: string, opIndex?: number): Promise<void> {
    try {
      const outcomes = this.lastOpOutcomes;
      const failed = opIndex !== undefined
        ? outcomes.find((o) => o.index === opIndex)
        : outcomes.find((o) => !o.applied && !o.suppressed);
      const draft = buildIssueDraft({
        modelPath,
        op: failed ? this.currentEdits[failed.index] : undefined,
        outcome: failed,
        error,
        env: { extensionVersion: `KKSS ${app.getVersion()}`, vscodeVersion: `Electron ${process.versions.electron}`, platform: `${process.platform} ${process.arch}`, kernels: {} },
        scrub: [os.homedir(), path.dirname(modelPath)],
      });
      const { response } = await dialog.showMessageBox({
        type: "question",
        buttons: ["Open on GitHub", "Cancel"],
        defaultId: 1,
        cancelId: 1,
        message: draft.title,
        detail: `${draft.body.slice(0, 3000)}\n\nReview the draft. Nothing is sent until you open it on GitHub.`,
      });
      if (response === 0) await shell.openExternal(issueUrl("https://github.com/loumalouomega/CAD-Preview", draft));
    } catch (err) {
      this.post({ type: "error", message: `Could not prepare the issue draft: ${(err as Error).message}` });
    }
  }
  /** Outcomes of the last geometry post (full-history rows) — what Report Issue names. */
  private lastOpOutcomes: import("../../cad/src/editOps").OpOutcome[] = [];
  /** ops[0..bakedThrough) are already baked into the CAD source file itself
   *  (by `cad__save_model` or another process) — only the tail is ever
   *  replayed against the loaded body. Read from the sidecar and advanced by
   *  File ▸ Save (`saveDocument`) or by another process (`cad__save_model`). */
  private currentBakedThrough = 0;
  /** A File ▸ Save bake committed in this session (reset with the document). */
  private bakedThisSession = false;
  private currentParts: Part[] = [];
  /** Named poses / checking-only joints stored in `<model>.parts.json` (cad
   *  4.3/4.4): hydrated with the parts and posted so the viewer pickers work. */
  private currentNamedPoses: NamedPose[] = [];
  private currentJoints: Joint[] = [];
  /** Design rules (cad's Design Rules panel), once the Parts sidecar is read. Until then a write keeps the file's own. */
  private rules: RulesHost | undefined;
  private assembly: AssemblyHost | undefined;
  private saveParts(modelPath: string, parts = this.currentParts): Promise<void> {
    return writeParts(modelPath, parts, undefined, undefined, this.rules?.rules, this.assembly?.views);
  }
  private currentLayers: Layer[] = [];
  /** Never-recycled `layer-N` allocation counter, persisted in the sidecar. */
  private currentLayersNextId = 0;
  private currentAnnotations: Annotation[] = [];
  private currentViewState: ViewState | undefined;
  private currentMeshOptions: MeshOptions | undefined;
  /**
   * cad 3.16.0's OpenSCAD Customizer overrides, as last applied. Session state
   * only — the sidecar beside the `.scad` file is the source of truth, and
   * `readOcctSource` re-reads it, so this exists to answer the panel with what
   * the geometry on screen was actually built from.
   */
  private currentScadOverrides: Record<string, ScadValue> = {};
  /** MSH text of the last mesh this panel generated — what the quality gate
   * runs over. Reset at the start of each generate, mirroring provider.ts. */
  private lastMshText: string | null = null;
  /** The latest Standard-Parts search page, so a thumbnails request can be
   *  validated against it (stale pages ignored) and mapped id → image URL. */
  private lastPartsSearch: { requestId: string; pngById: Map<string, string> } | null = null;
  /** Guards stale async completions after the document changes. */
  private epoch = 0;
  /** Last `documentInfo` actually posted (serialized), so syncing is idempotent. */
  private lastDocumentInfo = "";
  /** Last dirty value reported to the tab strip, so the hook fires on a flip only. */
  private lastDirty = false;
  /** True once this session has made the one-deep `<file>.bak` (first save asks). */
  private madeSourceBackupThisSession = false;
  /** Re-entrancy guard: a second Save while one is in flight would stack two bakes. */
  private saving: Promise<boolean> | undefined;

  constructor(
    private readonly view: WebContentsView,
    /** out/cad-runtime — the dist/-shaped WASM home the cad services expect. */
    private readonly runtimePath: string,
    private readonly hooks: CadHostHooks,
    /** Stable per-tab id — keys this session's slot in the worker's B-rep cache. */
    private readonly sessionId: string
  ) {
    liveHosts.add(this);
    ipcMain.on("cad:toHost", (event, msg: WebviewToHost) => {
      if (event.sender !== view.webContents) return;
      // The page shim's editable-focus report (app/renderer/view/shim.ts) is
      // KKSS's own message, not the provider's protocol: consumed here. A CAD
      // tab's Undo/Redo stay enabled regardless (no history report), so this
      // only keeps the message out of the message table below.
      if ((msg as { type?: string })?.type === "kkss-focus") return;
      void this.onMessage(msg);
    });
    ipcMain.on("cad:spacemouseMotion", this.onSpaceMouseMotion);
    ipcMain.on("cad:spacemouseState", this.onSpaceMouseState);
  }

  private onSpaceMouseMotion = (event: IpcMainEvent, raw: unknown): void => {
    if (event.sender !== this.view.webContents) return;
    const motion = (raw as { motion?: Record<string, unknown> } | undefined)?.motion;
    const buttons = (raw as { buttons?: unknown } | undefined)?.buttons;
    const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    if (!motion) return;
    this.post({
      type: "spacemouse",
      motion: { tx: num(motion.tx), ty: num(motion.ty), tz: num(motion.tz), rx: num(motion.rx), ry: num(motion.ry), rz: num(motion.rz) },
      ...(typeof buttons === "number" ? { buttons } : {}),
    });
  };

  private onSpaceMouseState = (event: IpcMainEvent, raw: unknown): void => {
    if (event.sender !== this.view.webContents) return;
    const connected = (raw as { connected?: unknown } | undefined)?.connected === true;
    const error = (raw as { error?: unknown } | undefined)?.error;
    if (connected === this.spaceMouseConnected && typeof error !== "string") return;
    this.spaceMouseConnected = connected;
    if (typeof error === "string") {
      this.post({ type: "status", text: `3D mouse: ${error}` });
    }
    this.hooks.onSpaceMouseChanged?.();
  };

  private spaceMouseConnected = false;

  /** Whether this tab's view currently holds the 3D mouse (View ▸ 3D Mouse). */
  isSpaceMouseConnected(): boolean {
    return this.spaceMouseConnected;
  }

  /** Connect/disconnect this tab's WebHID 3D mouse (device owned by the preload). */
  toggleSpaceMouse(): void {
    if (this.view.webContents.isDestroyed()) return;
    this.view.webContents.send(this.spaceMouseConnected ? "cad:spacemouseDisconnect" : "cad:spacemouseConnect");
  }

  get currentFile(): string | undefined {
    return this.doc?.path;
  }

  private post = (msg: HostToWebview): void => {
    if (process.env.KKSS_E2E) console.log(`[cad] host → webview: ${msg.type}`);
    finishOpen(this.currentFile, msg.type);
    // The viewer's status line and errors are also kept in the Output panel's Messages tab.
    if (msg.type === "status") logMessage("info", "cad", msg.text);
    else if (msg.type === "error" || msg.type === "meshingError") logMessage("error", "cad", msg.message);
    this.view.webContents.send("cad:toWebview", msg);
  };

  /** Called by the module-level readiness subscription above. */
  postKernelStatus(state: ReturnType<typeof kernelState>): void {
    this.post({ type: "kernelStatus", state });
  }

  // ---- cad 3.26.0 recoverable save-in-place (mesh 3.7.0's journal, now shared) ----
  //
  // The CONSUMER half of `saveRecovery.ts` only, ported from
  // provider.ts's `recoverSave`. KKSS opens no transaction of its own: its
  // File ▸ Save flushes sidecars and never bakes, so `beginSave`/
  // `endSave` have no call site here and `performSaveInPlace` has no
  // counterpart to guard. What KKSS does need is the other direction — an
  // interrupted transaction left by `cad__save_model` (or any other process
  // baking that file) must be settled on open, or the viewer replays the same
  // edit over geometry that already contains it, which is exactly the hazard
  // the journal exists to remove.
  //
  // The deps are node:fs rather than `vscode.workspace.fs`, and two of the
  // extension's hooks have no counterpart: `askUnrecognised` is the modal
  // picker (a dismissed picker is the `null` that means "keep"), and
  // `withSourceWrite` is a no-op because this host has no source watcher to
  // suppress — a change made here is observed the same way any other external
  // write is.
  private meshRecoveryDeps(docPath: string): SaveRecoveryDeps {
    const sibling = (name: string): string => path.join(path.dirname(docPath), name);
    return {
      readBytes: (name) => fs.readFile(sibling(name)),
      readBytesOrNull: async (name) => {
        // A Buffer IS a Uint8Array, and hashing walks it as one, so the node
        // read needs no copy — only the absent/unreadable case is special.
        try {
          return await fs.readFile(sibling(name));
        } catch {
          return null;
        }
      },
      writeBytes: (name, bytes) => fs.writeFile(sibling(name), bytes),
      renameOver: (from, to) => fs.rename(sibling(from), sibling(to)),
      deleteFile: (name) => fs.rm(sibling(name), { force: true }),
      readEdits: () => readEdits(docPath),
      writeEdits: (ops, variables, bakedThrough) =>
        writeEdits(docPath, ops, variables, bakedThrough, this.configState()),
      askUnrecognised: async (info) => {
        // The same two answers the provider's showWarningMessage offers. The
        // restore option exists only when that backup genuinely is this
        // transaction's pre-save state (saveRecovery decides it), so it is
        // offered conditionally here too.
        const restore = t("Restore the pre-save backup");
        const picked = await showQuickPick(
          [
            ...(info.canRestoreBackup ? [{ label: restore }] : []),
            { label: t("Keep the current file") },
          ],
          { placeHolder: info.message },
        );
        if (!picked) return null;
        return picked.label === restore ? "restore" : "keep";
      },
      withSourceWrite: (fn) => fn(),
    };
  }

  /**
   * Repairs an interrupted save-in-place, if one is pending — mesh or B-rep
   * (cad 3.26.0). Returns the
   * upstream result so a caller that already holds state can react; the `ready`
   * hydration simply re-reads the sidecar afterwards, which is correct for
   * every branch (a `finish` wrote it, a `restore` rewrote the source, and the
   * rest left both alone).
   *
   * Gated on `SAVE_IN_PLACE_FORMATS` — the same one set the save paths
   * gate on — so a glTF, meshio or CAD-text source never reaches the journal
   * machinery at all. Non-fatal by construction upstream: a recovery problem
   * must never be the reason a model refuses to open, so the caller keeps
   * today's behaviour and only reports the message.
   */
  private async recoverMeshSave(): Promise<SaveRecoveryResult> {
    const route = this.doc?.route;
    if (!this.doc || !route || !SAVE_IN_PLACE_FORMATS.has(route.format)) {
      return {
        action: "none",
        reason: "not-savable",
        bakedThrough: 0,
        message: null,
        sidecarChanged: false,
        sourceChanged: false,
      };
    }
    const fileName = path.basename(this.doc.path);
    const result = await recoverInterruptedSave(
      savePaths(fileName, EXPORT_EXTENSION[route.format as CadFormat]),
      fileName,
      this.meshRecoveryDeps(this.doc.path)
    );
    if (result.message) {
      // The unrecognised branch is the one case the user must see as an ERROR,
      // not a status line: the document may be showing geometry that does not
      // match its edit history (provider.ts, the same rule).
      if (result.action === "ask") this.post({ type: "error", message: result.message });
      else this.post({ type: "status", text: result.message });
    }
    return result;
  }

  // ---- cad 3.0.0 document chip (provider.ts isDocumentDirty … postEdits) ----
  // ONE predicate feeds both "dirty" and "N unsaved edits" so they cannot
  // disagree. Only sources that can bake count (B-rep, and the three mesh
  // formats with an in-place writer); an unbaked tail on anything else is
  // sidecar-only and autosaved.
  private isDocumentDirty(): boolean {
    return cadDocumentDirty(this.doc?.route, this.currentEdits.length, this.currentBakedThrough);
  }

  /** Deduplicated, so it is safe to call wherever the op list can change. */
  private syncDocumentInfo(): void {
    if (!this.doc) return;
    const dirty = this.isDocumentDirty();
    const info = {
      type: "documentInfo" as const,
      name: path.basename(this.doc.path),
      path: this.doc.path,
      relativePath: this.relativePath(),
      format: this.doc.route?.format ?? null,
      dirty,
      unsavedEdits: dirty ? this.currentEdits.length - this.currentBakedThrough : 0,
    };
    // The tab dot follows the same predicate as the chip, reported on a flip
    // only (before the dedup return — see nextDocumentInfoSync).
    const sync = nextDocumentInfoSync({ serialized: this.lastDocumentInfo, dirty: this.lastDirty }, info);
    this.lastDocumentInfo = sync.state.serialized;
    this.lastDirty = sync.state.dirty;
    if (sync.dirtyChanged) this.hooks.onDirtyChanged();
    if (sync.post) this.post(info);
  }

  /**
   * cad 3.16.0's Copy-reference path — what a copied entity reference quotes
   * (`examples/STP/bull.stp#face-12`). The provider gets it from
   * `vscode.workspace.asRelativePath`; KKSS has no workspace folders, so this is
   * the *explicit* project root only (the one value AGENTS.md's project-folder
   * invariant allows to be displayed or handed to a submodule), and only while
   * the document really sits inside it. Undefined otherwise, which the field is
   * explicitly optional for — a quote then carries the absolute path, never a
   * made-up relative one.
   */
  private relativePath(): string | undefined {
    return relativePathOf(this.doc!.path, projectRoot.explicit());
  }

  /** Unsaved edits that File ▸ Save would write into the source file. */
  isDirty(): boolean {
    return this.isDocumentDirty();
  }

  /** cad 4.0.0's sketch panel state (provider.postSketchState): the constraint
   *  list described by name, the last solve report and any skipped constraints.
   *  Posted with every edits post and after a solve; an empty list hides the panel. */
  private postSketchState(message?: string): void {
    const curves = this.currentEdits
      .map((op, index) => ({ op, index }))
      .filter(({ op }) => op.op === "addLine" || op.op === "addArc" || op.op === "addCircleProfile")
      .map(({ op, index }) => ({ op: index, kind: op.op }));
    this.post({
      type: "sketchState",
      constraints: this.liveSketchConstraints().map((c, index) => ({ index, description: describeSketchConstraint(c) })),
      report: this.lastSketchReport,
      skipped: this.lastSketchSkipped,
      curves,
      canDraw: this.doc?.route?.strategy === "occt",
      ...(message !== undefined ? { message } : {}),
    });
  }

  /** Every place the host tells the webview about the op list also settles the
   *  watermark, so post + chip resync are one call. */
  private postEdits(externalFrom?: number): void {
    this.post({
      type: "edits",
      ops: this.currentEdits,
      variables: this.currentVariables,
      configurations: this.currentConfigurations,
      activeConfiguration: this.currentActiveConfiguration,
      bakedThrough: this.currentBakedThrough,
      ...(externalFrom !== undefined ? { externalFrom } : {}),
    });
    this.postSketchState();
    this.syncDocumentInfo();
  }

  /** Reloads the currently open CAD document from disk (for external changes). */
  reloadFromDisk(markExternalFrom?: number): void {
    if (!this.doc) return;
    if (markExternalFrom !== undefined) {
      this.postEdits(markExternalFrom);
    }
    this.openPath(this.doc.path);
  }

  /** Opens `fsPath` in this mode's view (replaces any current document). */
  /**
   * Edit ▸ Undo/Redo on a CAD tab: the history lives in the webview's edits
   * model, which saves the result back through `editsChanged`.
   */
  dispatchHistory(action: "undo" | "redo"): void {
    if (this.doc) this.post({ type: action });
  }

  /**
   * Clears the tab-strip overlay's width in the webview's menubar
   * (--kkss-tabs-width). Sent straight over the view channel: shim.ts consumes
   * it before the bundle, which ignores the unknown type. Bypasses post() on
   * purpose — this is a layout ping, not an open/document event.
   */
  setTabsWidth(cssPx: number): void {
    if (!this.view.webContents.isDestroyed()) {
      this.view.webContents.send("cad:toWebview", { type: "tabsWidth", width: cssPx });
    }
  }

  openPath(fsPath: string): void {
    this.disposeSession();
    this.doc = { path: fsPath, route: routeFile(fsPath) };
    allowRoot(path.dirname(fsPath));
    this.hooks.onTitle(path.basename(fsPath));
    // Fresh page → bundle boots → posts "ready" → session start (same
    // handshake order as resolveCustomEditor).
    this.view.webContents.reload();
  }

  /** File ▸ Open (cad-preview.open / webview "openFile" message). */
  async openFileDialog(): Promise<void> {
    const picked = await showOpenDialog({
      openLabel: "Open in CAD Preview",
      filters: [CAD_OPEN_FILTER],
    });
    if (picked) this.hooks.onOpenRequest(picked[0]);
  }

  /** The sidecar half of File ▸ Save (provider flushSidecars) — `saveDocument` adds the bake. */
  async flushSidecars(): Promise<void> {
    if (!this.doc) return;
    if (this.partsSaveTimer) clearTimeout(this.partsSaveTimer);
    if (this.layersSaveTimer) clearTimeout(this.layersSaveTimer);
    if (this.editsSaveTimer) clearTimeout(this.editsSaveTimer);
    if (this.meshSaveTimer) clearTimeout(this.meshSaveTimer);
    if (this.annotationsSaveTimer) clearTimeout(this.annotationsSaveTimer);
    if (this.viewSaveTimer) clearTimeout(this.viewSaveTimer);
    if (this.planesSaveTimer) clearTimeout(this.planesSaveTimer);
    try {
      await Promise.all([
        this.saveParts(this.doc.path),
        writeLayers(this.doc.path, this.currentLayers, this.currentLayersNextId),
        writePlanes(this.doc.path, this.currentPlanes),
        writeEdits(this.doc.path, this.currentEdits, this.currentVariables, this.currentBakedThrough, this.configState(), this.liveSketchConstraints()),
        writeAnnotations(this.doc.path, this.currentAnnotations),
        ...(this.currentViewState ? [writeViewState(this.doc.path, this.currentViewState)] : []),
        ...(this.currentMeshOptions
          ? [
              writeMeshOptions(this.doc.path, this.currentMeshOptions),
              writeGeoScript(this.doc.path, this.currentMeshOptions),
            ]
          : []),
      ]);
      this.post({ type: "status", text: "Saved" });
    } catch (err) {
      this.post({ type: "error", message: `Save failed: ${(err as Error).message}` });
    }
  }

  /**
   * File ▸ Save, and the "Save" of the close/quit/replace prompts: flushes every
   * sidecar, then — when the source is a format that can take its own edits
   * back — bakes the unbaked tail into the file itself (cad's
   * `saveDocumentSource`, Ctrl+S in VS Code).
   *
   * Resolves `true` when there is nothing left unsaved, `false` when the user
   * declined the first-save confirmation (nothing was written, the tab stays
   * dirty), and THROWS when the write failed — the same contract
   * `MeshHost.saveDocument` has, so index.ts's one dirty-tab guard serves both.
   * Concurrent calls share one in-flight save: a second bake stacked on the
   * first would replay the same tail over a half-written source.
   */
  saveDocument(): Promise<boolean> {
    if (this.saving) return this.saving;
    const run = this.runSave().finally(() => {
      this.saving = undefined;
    });
    this.saving = run;
    return run;
  }

  private async runSave(): Promise<boolean> {
    const doc = this.doc;
    if (!doc?.route) return true;
    const epoch = this.epoch;
    const route = doc.route;
    await this.flushSidecars();
    if (!this.isDocumentDirty()) return true;

    const suppressionRefusal = this.configSuppressionSaveRefusal();
    if (suppressionRefusal) {
      this.post({ type: "error", message: `Save in place refused: ${suppressionRefusal}` });
      return false;
    }

    // Settle a transaction a previous run (or `cad__save_model`) left in flight
    // BEFORE opening a new one, so two saves can never stack their markers. A
    // `finish` moves the watermark and a `restore` rewrote the source, so the
    // sidecar is re-read and the page reloaded. Mesh and B-rep alike since
    // cad 3.26.0 (provider.ts settles before both save paths).
    if (SAVE_IN_PLACE_FORMATS.has(route.format)) {
      const recovered = await this.recoverMeshSave();
      if (recovered.sidecarChanged || recovered.sourceChanged) {
        const settled = await readEdits(doc.path);
        this.currentEdits = resolvePlaneRefs(settled.ops, this.currentPlanes).ops;
        this.currentVariables = settled.variables;
        this.currentSketchConstraints = settled.sketchConstraints ?? [];
        this.currentConfigurations = settled.configurations ?? [];
        this.currentActiveConfiguration = settled.activeConfiguration ?? null;
        this.currentBakedThrough = settled.bakedThrough;
        this.postEdits();
        if (recovered.sourceChanged) this.loadModel();
        if (!this.isDocumentDirty()) return true;
      }
    }

    const warnings: string[] = [];
    const common = {
      fs: SAVE_FS,
      confirm: (message: string) => this.hooks.confirmSaveInPlace(message),
      commitWatermark: (next: number) => this.commitWatermark(next),
    };
    let outcome: SaveOutcome;
    if (route.strategy === "occt") {
      const format = route.format as BrepSaveFormat;
      const bakedBefore = this.currentBakedThrough;
      outcome = await saveBrepInPlace(
        {
          docPath: doc.path,
          format,
          edits: this.currentEdits,
          bakedThrough: bakedBefore,
          parts: this.currentParts,
          annotations: this.currentAnnotations,
          layers: this.currentLayers,
          firstSaveOfSession: !this.madeSourceBackupThisSession,
        },
        {
          ...common,
          readSource: () => this.readOcctSource(doc.path, route.format, warnings),
          exportBRep: (src, tail, unit, parts) =>
            cadCompute.exportBRep(this.runtimePath, src.bytes, src.format as OcctSourceFormat, format, tail, unit, true, parts),
          rebindAcrossSave: (oldBytes, oldFormat, oldOps, newBytes, parts, annotations, layers) =>
            rebindWithStored(this.rules, this.assembly, parts, (all) => cadCompute.rebindPartsAcrossSave(
              this.runtimePath,
              oldBytes,
              oldFormat as OcctSourceFormat,
              oldOps,
              newBytes,
              format,
              [],
              all,
              annotations,
              layers
            ), async () => { if (epoch === this.epoch) await this.saveParts(doc.path); }),
        }
      );
    } else if (route.strategy === "three" && MESH_SAVE_IN_PLACE_FORMATS.has(route.format)) {
      const format = route.format as MeshSaveFormat;
      outcome = await saveMeshInPlace(
        {
          docPath: doc.path,
          format,
          edits: this.currentEdits,
          variables: this.currentVariables,
          bakedThrough: this.currentBakedThrough,
          firstSaveOfSession: !this.madeSourceBackupThisSession,
        },
        {
          ...common,
          bake: (bytes, fmt, tail) => cadCompute.bakeMeshEdits(bytes, fmt, tail, fmt),
        }
      );
    } else {
      // meshio / glTF / CAD-text sources have no same-format writer: the
      // sidecars were flushed above and that is the whole save.
      return true;
    }

    if (outcome.status === "cancelled") return false;
    if (outcome.status === "failed") {
      this.post({ type: "error", message: outcome.message });
      throw new Error(outcome.message);
    }
    if (epoch !== this.epoch) return true; // document replaced while saving
    if (outcome.madeBackup) this.madeSourceBackupThisSession = true;
    for (const w of [...warnings, ...outcome.warnings]) this.post({ type: "status", text: w });
    await this.adoptRebound(doc.path, outcome.rebound);
    // The webview adopts the new save point from the `edits` post (its undo
    // gate and the locked rows), then the page reloads from the new bytes.
    this.postEdits();
    this.post({
      type: "status",
      text: `Saved in place to ${path.basename(doc.path)} (${outcome.baked} op(s) baked)`,
    });
    if (route.strategy === "three") {
      // The bytes at the same URL just changed; a query string defeats any
      // cached copy (the protocol handler routes on the path alone).
      this.post({ type: "loadUrl", url: `${toKkssUrl(doc.path)}?v=${Date.now()}`, format: route.format });
    } else {
      this.loadModel();
    }
    return true;
  }

  /**
   * Advances the save marker and persists it — the host half of
   * `SaveInPlaceDeps.commitWatermark`. Clears the pending autosave first (a
   * stale-watermark write must not land after this one), and leaves the
   * previous watermark in effect if the write throws.
   */
  private async commitWatermark(next: number): Promise<void> {
    const doc = this.doc;
    if (!doc) throw new Error("The document was closed while saving.");
    if (this.editsSaveTimer) clearTimeout(this.editsSaveTimer);
    this.editsSaveTimer = undefined;
    const before = this.currentBakedThrough;
    this.currentBakedThrough = next;
    try {
      await writeEdits(doc.path, this.currentEdits, this.currentVariables, next, this.configState(), this.liveSketchConstraints());
    } catch (err) {
      this.currentBakedThrough = before;
      throw err;
    }
    this.bakedThisSession = true;
  }

  /** Persists and posts whichever of Parts/annotations/layers a save's rebind changed. */
  private async adoptRebound(
    modelPath: string,
    rebound: { parts?: Part[]; annotations?: Annotation[]; layers?: Layer[] } | undefined
  ): Promise<void> {
    if (!rebound) return;
    if (rebound.parts) {
      this.currentParts = rebound.parts;
      await this.saveParts(modelPath);
      this.post({ type: "parts", parts: this.currentParts });
    }
    if (rebound.annotations) {
      this.currentAnnotations = rebound.annotations;
      await writeAnnotations(modelPath, this.currentAnnotations);
      this.post({ type: "annotations", annotations: this.currentAnnotations });
    }
    if (rebound.layers) {
      this.currentLayers = rebound.layers;
      await writeLayers(modelPath, this.currentLayers, this.currentLayersNextId);
      this.post({ type: "layers", layers: this.currentLayers, nextId: this.currentLayersNextId });
    }
  }

  /** File ▸ Save As / Export (quick-pick + save dialog). */
  export(): void {
    if (this.doc?.route) void this.handleExport(this.doc.path, this.doc.route);
  }

  /** File ▸ Screenshot (cad-preview.screenshot / the View ▾ menu's item). */
  screenshot(): void {
    if (this.doc) void this.handleScreenshot(this.doc.path);
  }

  /** File ▸ Save Preprocess… (cad-preview.savePreprocess). */
  savePreprocess(): void {
    if (this.doc) void this.flushSidecars().then(() => this.handleSavePreprocess(this.doc!.path));
  }

  /** File ▸ Load Preprocess… (cad-preview.loadPreprocess) — needs no open document. */
  loadPreprocess(): void {
    void this.loadPreprocessDialog();
  }

  /** File ▸ New Blank Model… (cad-preview.new) — needs no open document either. */
  newBlankModel(): void {
    void this.newBlankModelDialog();
  }

  /** Tab closed — tear down this session's state (timers, pending work, the
   *  worker's cached B-rep entry). The WebContentsView itself is disposed by
   *  the caller (windows.ts's closeTab). */
  dispose(): void {
    liveHosts.delete(this);
    ipcMain.removeListener("cad:spacemouseMotion", this.onSpaceMouseMotion);
    ipcMain.removeListener("cad:spacemouseState", this.onSpaceMouseState);
    if (this.spaceMouseConnected && !this.view.webContents.isDestroyed()) {
      this.view.webContents.send("cad:spacemouseDisconnect");
      this.spaceMouseConnected = false;
    }
    this.disposeSession();
  }

  private disposeSession(): void {
    this.epoch++;
    this.cancelledVariableSweeps.clear();
    if (this.partsSaveTimer) clearTimeout(this.partsSaveTimer);
    if (this.layersSaveTimer) clearTimeout(this.layersSaveTimer);
    if (this.editsSaveTimer) clearTimeout(this.editsSaveTimer);
    if (this.meshSaveTimer) clearTimeout(this.meshSaveTimer);
    if (this.annotationsSaveTimer) clearTimeout(this.annotationsSaveTimer);
    if (this.viewSaveTimer) clearTimeout(this.viewSaveTimer);
    if (this.planesSaveTimer) clearTimeout(this.planesSaveTimer);
    this.partsSaveTimer = this.editsSaveTimer = this.meshSaveTimer = undefined;
    this.layersSaveTimer = undefined;
    this.annotationsSaveTimer = this.viewSaveTimer = this.planesSaveTimer = undefined;
    this.pendingExports.rejectAll(new Error("Document closed"));
    this.currentEdits = [];
    this.currentVariables = [];
    this.currentSketchConstraints = [];
    this.lastSketchReport = null;
    this.lastSketchSkipped = [];
    this.focusedPanelId = undefined;
    this.selection = undefined;
    this.viewRequests.rejectAll(new Error("Document closed"));
    this.currentConfigurations = [];
    this.currentActiveConfiguration = null;
    this.currentBakedThrough = 0;
    this.bakedThisSession = false;
    this.currentParts = [];
    this.currentNamedPoses = [];
    this.currentJoints = [];
    this.rules = this.assembly = undefined;
    this.currentLayers = [];
    this.currentLayersNextId = 0;
    this.currentAnnotations = [];
    this.currentPlanes = [];
    this.currentScadOverrides = {};
    this.lastMshText = null;
    this.currentViewState = undefined;
    this.currentMeshOptions = undefined;
    this.lastPartsSearch = null;
    // A reopened page must receive the chip again even for an identical value.
    this.lastDocumentInfo = "";
    // Not fired: the caller (openPath → onTitle, or tab close) refreshes the strip.
    this.lastDirty = false;
    // The one-deep backup belongs to a document session, not to the tab.
    this.madeSourceBackupThisSession = false;
    // The provider frees its per-document BRepCacheEntry in onDidDispose; here
    // the entry lives in the worker, so ask it to. Fire-and-forget: a failure
    // only costs the next load a fresh parse. TWO keys since cad 1.7.0 — the
    // live op preview replays under its own `::oppreview` slot.
    void cadCompute.releaseBRepCache(this.sessionId).catch(() => {});
    void cadCompute.releaseBRepCache(`${this.sessionId}::oppreview`).catch(() => {});
  }

  /**
   * (Re)tessellates a B-rep source with the current edits, (re)loads a mesh, or
   * (re)converts a meshio-only source.
   */
  private loadModel(autoFit = true): void {
    if (!this.doc?.route) return;
    runLoadModel({
      postLoadUrl: (docPath, format) => this.post({ type: "loadUrl", url: toKkssUrl(docPath), format }),
      handleMeshio: (format) => this.handleMeshio(this.doc!.path, format),
      setCurrentParts: (parts) => { this.currentParts = parts; },
      handleBRep: (ops, af) => this.handleBRep(
        this.doc!.path,
        this.doc!.route!.format as Extract<CadFormat, "step" | "iges" | "brep" | "csg" | "scad" | "fcstd" | "xao">,
        ops,
        af
      ),
      // cad 2.5.0: a profile op may be authored on a named plane and carry
      // no center/normal/up of its own — resolve against the current planes
      // before every replay, or the kernel skips it (provider.loadModel).
      planeResolvedTailOps: () =>
        resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops,
      autoCreateCsg: (groups) => this.autoCreateCsgColorParts(groups),
      autoCreateStepLayer: (facts) => this.autoCreateStepLayerParts(facts),
      autoCreateMidSurface: (fact, tee) => {
        if (!this.doc) return Promise.resolve();
        const docPath = this.doc.path;
        return runAutoCreateMidSurfaceParts({
          tailLength: () => 0,
          currentPartsCount: () => this.currentParts.length,
          readPartsOnDisk: () => readParts(docPath),
          applyParts: async (parts) => {
            this.currentParts = parts;
            await this.saveParts(docPath, parts);
            this.post({ type: "parts", parts });
          },
          postStatus: (text) => this.post({ type: "status", text }),
        }, { fact, tee });
      },
    }, { route: this.doc.route, docPath: this.doc.path, autoFit });
  }

  /**
   * cad 3.16.0's `color()` → Parts (provider.autoCreateCsgColorParts): a
   * `.csg`/`.scad` source can carry named colours per solid, and the viewer
   * turns them into Parts so the colour groups are addressable for meshing and
   * selection. Deliberately narrow, every guard load-bearing:
   *
   * - Only when the document has an edit-free *replay tail*: with ops applied,
   *   the colours describe a base the user has since reshaped, and inventing
   *   Parts from it would silently claim membership the geometry no longer has.
   * - Only when there are no Parts yet — an authored Part list always wins,
   *   because a user's grouping is more specific than `color()`.
   * - Failures post a status line; they never fail the load.
   */
  private async autoCreateCsgColorParts(groups: readonly CsgColorGroup[] | undefined): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    await runAutoCreateCsgColorParts({
      tailLength: () => replayTail(this.effectiveEdits(), this.currentBakedThrough).length,
      currentPartsCount: () => this.currentParts.length,
      readPartsOnDisk: () => readParts(doc.path),
      applyParts: async (parts) => {
        this.currentParts = parts;
        await this.saveParts(doc.path, parts);
        this.post({ type: "parts", parts });
      },
      postStatus: (text) => this.post({ type: "status", text }),
    }, { groups });
  }

  /**
   * cad 4.0.0's STEP layers/materials → Parts (provider.autoCreateStepLayerParts),
   * the `color()` twin: same guards, because the facts name base solids/faces
   * that a replayed op could renumber —
   *
   * - Only with an edit-free replay tail, and only into a still-empty Parts
   *   sidecar (checked on disk, so a parts hydration still in flight cannot
   *   race a second creation over the user's own Parts).
   * - Builder warnings (density disagreements) ride the status line.
   */
  private async autoCreateStepLayerParts(report: XcafLayerFactsReport | null | undefined): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    await runAutoCreateStepLayerParts({
      tailLength: () => replayTail(this.effectiveEdits(), this.currentBakedThrough).length,
      currentPartsCount: () => this.currentParts.length,
      readPartsOnDisk: () => readParts(doc.path),
      applyParts: async (parts) => {
        this.currentParts = parts;
        await this.saveParts(doc.path, parts);
        this.post({ type: "parts", parts });
      },
      postStatus: (text) => this.post({ type: "status", text }),
    }, { report });
  }

  /**
   * Best-effort entity-id rebinding after ANY op-stack change (provider
   * rebindPartsOnChange). Persists the parts sidecar immediately — not
   * debounced, this is host-initiated and correctness-critical — and posts a
   * fresh "parts" message, which the webview's PartsModel.load() consumes
   * silently, exactly like the initial `ready` hydration does.
   */
  private async rebindPartsOnChange(previousOps: EditOp[], newOps: EditOp[]): Promise<void> {
    const doc = this.doc;
    if (!doc?.route || doc.route.strategy !== "occt") return;
    const epoch = this.epoch;
    await runRebindPartsOnChange({
      readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
      rebind: (bytes, format, previousTail, newTail, parts, annotations, layers) =>
        rebindWithStored(
          this.rules, this.assembly, parts,
          (all) => cadCompute.rebindPartsAcrossOps(this.runtimePath, bytes, format as OcctSourceFormat, previousTail, newTail, all, annotations, layers),
          async () => { if (epoch === this.epoch) await this.saveParts(doc.path); },
        ),
      resolveSelectors: (bytes, format, ops, parts) =>
        cadCompute.resolvePartSelectors(this.runtimePath, bytes, format as OcctSourceFormat, ops, parts),
      currentState: () => ({
        parts: this.currentParts,
        annotations: this.currentAnnotations,
        layers: this.currentLayers,
        layersNextId: this.currentLayersNextId,
        hasRules: !!(this.rules?.rules.length || this.assembly?.views.length),
      }),
      applyRebind: (change) => {
        if (change.parts) this.currentParts = change.parts;
        if (change.annotations) this.currentAnnotations = change.annotations;
        if (change.layers) this.currentLayers = change.layers;
      },
      applySelectedParts: (parts) => { this.currentParts = parts; },
      writeParts: (parts) => this.saveParts(doc.path, parts),
      writeAnnotations: (annotations) => writeAnnotations(doc.path, annotations),
      writeLayers: (layers, nextId) => writeLayers(doc.path, layers, nextId),
      isCurrent: () => epoch === this.epoch,
      post: (message) => this.post(message),
    }, { previousOps, newOps, bakedThrough: this.currentBakedThrough });
  }

  // Port of provider.ts onDidReceiveMessage, branch for branch.
  private async onMessage(msg: WebviewToHost): Promise<void> {
    if (msg.type === "contextLost") {
      // WebGL context loss (cad 4.0.0, roadmap 5.7): the viewer recovers in
      // place; log it so an embedder/operator can correlate driver resets.
      console.error("[cad-preview] WebGL context lost in a viewer; awaiting browser restore");
      this.hooks.onContextLost(this.sessionId);
      return;
    }
    if (msg.type === "panelFocused") {
      // cad 3.45.0's embedder contract: remember which sidebar panel has
      // focus so Help ▸ Help for This Screen (Shift+F1) opens its guide section.
      if (typeof msg.panelId === "string") this.focusedPanelId = msg.panelId;
      return;
    }
    if (msg.type === "selectionChanged") {
      // Kept (sanitized) for the chat context suffix, so "this face" resolves to ids.
      this.selection = sanitizeSelection(msg);
      return;
    }
    if (msg.type === "commandCatalogue") {
      this.viewRequests.settle(msg.requestId, Array.isArray(msg.commands) ? msg.commands : []);
      return;
    }
    if (msg.type === "runCommandResult") {
      this.viewRequests.settle(msg.requestId, { ok: msg.ok === true, ...(typeof msg.reason === "string" ? { reason: msg.reason } : {}) });
      return;
    }
    if (msg.type === "colorFieldSelection") return void this.viewRequests.settle(msg.requestId, { ok: msg.ok, field: msg.field, kind: msg.kind, available: msg.available, reason: msg.reason });
    if (msg.type === "ready") {
      // Before any early return: a blank tab's status bar shows readiness too.
      this.post({ type: "kernelStatus", state: kernelState() });
      if (!this.doc) {
        this.post({ type: "status", text: "No file open — use Open… in the toolbar" });
        return;
      }
      if (!this.doc.route) {
        this.post({ type: "error", message: `Unsupported file type: ${this.doc.path}` });
        return;
      }
      // A renderer reload loses its document chip even when the host's
      // document state did not change. Force the ready handshake to resend
      // documentInfo instead of treating the unchanged value as a duplicate.
      this.lastDocumentInfo = "";
      // cad 3.7.0's recoverable mesh save-in-place (roadmap 1.5): repair an
      // interrupted transaction FIRST, so the hydration below reads whatever
      // watermark recovery landed. The interactive bake and `cad__save_model`
      // (or any other process) both bake in place, so an interrupted one can be
      // left behind, and a `finish` here is the difference between the pending
      // edits applying once and being replayed over geometry that already
      // contains them.
      await this.recoverMeshSave();
      // Load edits before the model so a B-rep source is tessellated already-edited.
      // Planes are loaded alongside them so any `planeId` resolves before the
      // first tessellation (provider.ready): since cad 2.5.0 a plane-authored
      // profile op may carry no cached vectors, and the kernel skips one that
      // was never resolved — it would silently vanish on reopen.
      const [parsed, planesInitial, layersInitial] = await Promise.all([
        readEdits(this.doc.path),
        readPlanes(this.doc.path),
        readLayers(this.doc.path),
      ]);
      this.currentEdits = resolvePlaneRefs(parsed.ops, planesInitial).ops;
      this.currentVariables = parsed.variables;
      this.currentSketchConstraints = parsed.sketchConstraints ?? [];
      this.currentConfigurations = parsed.configurations ?? [];
      this.currentActiveConfiguration = parsed.activeConfiguration ?? null;
      this.currentBakedThrough = parsed.bakedThrough;
      this.currentPlanes = planesInitial;
      this.currentLayers = layersInitial.layers;
      this.currentLayersNextId = layersInitial.nextId;
      // A genuine open: the viewer must re-frame (`autoFit: false`), unlike an
      // edit-driven rebuild (provider `loadModel(true)` vs `loadModel()`).
      this.loadModel(false);
      this.postEdits();
      // The meshio route's own handleMeshio (in loadModel) owns the parts
      // round trip for that route — calling both would double-post "parts".
      if (this.doc.route.strategy !== "meshio") {
        void this.sendParts().then(async (stored) => {
          const { parts, poses, joints } = stored;
          this.currentParts = parts;
          this.currentNamedPoses = poses;
          this.currentJoints = joints;
          this.openRules(stored);
          // Heal a stale selector cache on open: a part whose query still hits
          // keeps its stored ids, anything else freezes with a status line —
          // the same terms as the edit-driven path in rebindPartsOnChange
          // (provider.ts, cad 1.9.0). Skipped entirely for a document carrying
          // no selector at all, which is every pre-1.9.0 sidecar.
          await this.healPartSelectors();
        });
      }
      void readAnnotations(this.doc.path).then((annotations) => {
        this.currentAnnotations = annotations;
        this.post({ type: "annotations", annotations });
      });
      this.post({ type: "layers", layers: this.currentLayers, nextId: this.currentLayersNextId });
      void this.sendMeshOptions();
      void readViewState(this.doc.path).then((view) => {
        this.currentViewState = view ?? undefined;
        this.post({ type: "viewState", view });
      });
      this.post({ type: "planes", planes: this.currentPlanes });
      // cad 3.16.0's OpenSCAD Customizer (provider.ready): the panel's fields
      // come from the source text (the same parseScadParameters the
      // `list_scad_parameters` tool uses — no openscad binary needed) and its
      // values from the sidecar. Posted for a `.scad` document ONLY, so any
      // other format leaves the panel hidden with nothing to hydrate.
      if (this.doc.route.format === "scad") {
        void fs
          .readFile(this.doc.path, "utf8")
          .then(
            (text) => {
              this.post({ type: "scadParams", params: parseScadParameters(text) });
            },
            () => {
              this.post({ type: "scadParams", params: [] });
            }
          );
        void readScadOverrides(this.doc.path).then((overrides) => {
          this.currentScadOverrides = overrides;
          this.post({ type: "scadOverrides", overrides: this.currentScadOverrides });
        });
      }
      void this.sendMacros();
      void this.sendMeshPresets();
      // A view opened while linking is on must learn about it (provider.ready).
      if (camerasLinked) this.post({ type: "camerasLinked", enabled: true });
      this.sendViewerDefaults();
      this.refreshMaterials();
      void this.sendFrameProfiles();
      return;
    }

    if (!this.doc) return;
    const doc = this.doc;

    if (msg.type === "simulationLoad" || msg.type === "simulationSave") {
      this.post(simulationRequest(doc.path, msg, this.currentParts));
      return;
    }
    if (msg.type === "partsChanged") {
      // Debounced autosave; the CAD file itself is never written, only the sidecar.
      // A Part delete with stable ids first asks the host (a study may still
      // reference that Part in its case settings/sidecars); Cancel restores
      // the previous Parts list without writing.
      const previous = this.currentParts;
      const next = msg.parts;
      this.currentParts = next;
      this.rules?.partsEdited(previous, next);
      if (this.partsSaveTimer) { clearTimeout(this.partsSaveTimer); this.partsSaveTimer = undefined; }
      const removed = diffPartIdentities(previous, next).deleted;
      if (removed.length > 0 && this.hooks.confirmPartRemoval) {
        const epoch = this.epoch;
        void (async () => {
          let allow = true;
          try { allow = await this.hooks.confirmPartRemoval!(doc.path, removed); }
          catch { allow = true; }
          if (epoch !== this.epoch || this.doc?.path !== doc.path) return;
          if (!allow) {
            if (this.currentParts === next) {
              this.currentParts = previous;
              this.post({ type: "parts", parts: previous });
              this.rules?.partsEdited(next, previous);
            }
            return;
          }
          if (this.currentParts !== next) return; // a newer parts change owns the write
          try { await this.saveParts(doc.path, next); }
          catch (err) { this.post({ type: "error", message: `Could not save parts: ${(err as Error).message}` }); }
        })();
        return;
      }
      this.partsSaveTimer = setTimeout(() => {
        void this.saveParts(doc.path, next).then(undefined, (err) =>
          this.post({ type: "error", message: `Could not save parts: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    if ((msg as { type?: string }).type === "layersChanged") {
      const layersMsg = msg as unknown as { type: "layersChanged"; layers: Layer[]; nextId: number };
      this.currentLayers = layersMsg.layers;
      this.currentLayersNextId = layersMsg.nextId;
      if (this.layersSaveTimer) clearTimeout(this.layersSaveTimer);
      this.layersSaveTimer = setTimeout(() => {
        void writeLayers(doc.path, layersMsg.layers, layersMsg.nextId).then(undefined, (err) =>
          this.post({ type: "error", message: `Could not save layers: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    // cad 3.16.0's OpenSCAD Customizer Apply (provider.ts): validate the form's
    // values against the LIVE source text (unknown names and wrong types are
    // dropped with a warning, the `convert_scad` rule), persist the validated
    // set, and reload the geometry with the values as `-D` overrides. The
    // source file itself is never written. The provider's own warning at the
    // end is load-bearing here too: an override that changes a dimension can
    // renumber edge-N/face-N ids authored against the defaults, and a changed
    // *base* is outside what the entity rebind repairs — so we warn rather than
    // claim verified highlights. KKSS has no source watcher, so there is no
    // sidecar watcher to reconcile either (the same reason `edits.externalFrom`
    // is not ported).
    if (msg.type === "scadApplyOverrides") {
      if (doc.route?.format !== "scad") return;
      return void applyScadOverrides(doc.path, msg.overrides, {
        write: writeScadOverrides, post: (message) => this.post(message),
        set: (defines) => { this.currentScadOverrides = defines; },
        hasEntityIds: () => this.currentParts.length > 0 || this.currentAnnotations.length > 0,
        reload: () => { this.rules?.edited(); this.loadModel(true); },
      });
    }

    if (msg.type === "exportVariables") {
      // Parameters table export: the webview serialised it; the host only
      // prompts for a path and writes (provider.ts parity, same 1 MB cap).
      const ext = msg.format === "json" ? "json" : "csv";
      const text = typeof msg.text === "string" ? msg.text.slice(0, 1_000_000) : "";
      await this.promptSaveAndWrite(doc.path, ext, ext.toUpperCase(), async () => Buffer.from(text, "utf8"));
      return;
    }

    if (msg.type === "editsChanged") {
      const previousOps = this.currentEdits;
      if (msg.indexMap) {
        const live = this.liveSketchConstraints(), gone = live.length - remapSketchConstraints(live, msg.indexMap).length;
        this.currentSketchConstraints = remapSketchConstraints(this.currentSketchConstraints, msg.indexMap);
        if (gone > 0) this.post({ type: "status", text: `Removed ${gone} sketch constraint(s) together with the edit they used.` });
      }
      this.currentEdits = msg.ops;
      this.currentVariables = msg.variables;
      // The ops moved: a prior solve report no longer describes them.
      this.lastSketchReport = null;
      this.lastSketchSkipped = [];
      if (msg.configurations !== undefined) {
        const cfg = validateConfigurationState(msg.configurations, msg.activeConfiguration);
        this.currentConfigurations = cfg.configurations;
        this.currentActiveConfiguration = cfg.activeConfiguration;
      }
      // On EVERY edit, not only when dirty: undoing back to the save point
      // empties the tail, which must clear the chip's dot (provider L1656).
      this.syncDocumentInfo();
      if (this.editsSaveTimer) clearTimeout(this.editsSaveTimer);
      this.editsSaveTimer = setTimeout(() => {
        void writeEdits(
          doc.path,
          this.currentEdits,
          this.currentVariables,
          this.currentBakedThrough,
          this.configState(),
          this.liveSketchConstraints()
        ).then(undefined, (err) =>
          this.post({ type: "error", message: `Could not save edits: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      // B-rep edits are applied in the host, so re-tessellate immediately. Mesh
      // edits are applied in the webview itself, which already updated the view.
      if (doc.route && doc.route.strategy === "occt") {
        this.loadModel();
        const changed = JSON.stringify(previousOps) !== JSON.stringify(this.currentEdits), rules = this.rules;
        void this.rebindPartsOnChange(previousOps, this.currentEdits).finally(() => { if (changed) rules?.edited(); });
      }
      return;
    }

    if (msg.type === "annotationsChanged") {
      // Pinned measurements — their own sidecar and debounce timer, same
      // pattern as parts/edits/mesh options.
      this.currentAnnotations = msg.annotations;
      if (this.annotationsSaveTimer) clearTimeout(this.annotationsSaveTimer);
      this.annotationsSaveTimer = setTimeout(() => {
        void writeAnnotations(doc.path, this.currentAnnotations).then(undefined, (err) =>
          this.post({ type: "error", message: `Could not save annotations: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    if (msg.type === "viewChanged") {
      // Camera / display mode / ortho / clip plane, persisted per document.
      this.currentViewState = msg.view;
      if (this.viewSaveTimer) clearTimeout(this.viewSaveTimer);
      this.viewSaveTimer = setTimeout(() => {
        void writeViewState(doc.path, msg.view).then(undefined, (err) =>
          this.post({ type: "error", message: `Could not save view state: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    if (msg.type === "recommendedSizeRequest") {
      // FE Mesh panel's "Manifest…" (cad 4.3.0, physics-calibrated size
      // presets): read the sibling-written handoff's recommendedElementSize /
      // recommendedSizeRule and return native mm for Apply (sets Size max only).
      void (async () => {
        try {
          const picked = await showOpenDialog({
            canSelectMany: false,
            openLabel: "Use recommended size",
            title: "Choose a handoff manifest carrying recommendedElementSize (VSCode-MDPA-Preview)",
            filters: [{ name: "Handoff manifest", extensions: ["json"] }, { name: "All files", extensions: ["*"] }],
          });
          const filePath = picked?.[0];
          if (!filePath) {
            this.post({ type: "recommendedSizeResult", requestId: msg.requestId, ok: false, cancelled: true, message: "No handoff manifest chosen." });
            return;
          }
          const text = await fs.readFile(filePath, "utf8");
          const rec = recommendedSizeFromHandoffJson(text);
          if (!rec) {
            this.post({
              type: "recommendedSizeResult",
              requestId: msg.requestId,
              ok: false,
              message: `No positive recommendedElementSize (or nested recommendedSize.value) found in ${path.basename(filePath)}.`,
            });
            return;
          }
          this.post({
            type: "recommendedSizeResult",
            requestId: msg.requestId,
            ok: true,
            path: filePath,
            value: recommendedSizeInMm(rec),
            rawValue: rec.value,
            rule: rec.rule,
            ...(rec.source ? { source: rec.source } : {}),
            ...(rec.unit ? { unit: rec.unit } : {}),
            ...(rec.scaleFactor !== undefined ? { scaleFactor: rec.scaleFactor } : {}),
          });
        } catch (err) {
          this.post({ type: "recommendedSizeResult", requestId: msg.requestId, ok: false, message: (err as Error).message });
        }
      })();
      return;
    }

    if (msg.type === "sizeMapFileRequest") {
      // FE Mesh panel's "Choose size map…" (cad 4.3.0): the host owns the
      // dialog and reads one scalar point_data array through meshio++.
      void (async () => {
        try {
          const picked = await showOpenDialog({
            canSelectMany: false,
            openLabel: "Use size map",
            title: "Choose a size-map mesh file (one scalar point_data array)",
            filters: [
              {
                name: "Mesh files",
                extensions: [
                  "vtk", "vtu", "med", "cgns", "exo", "e", "xdmf", "mdpa",
                  "msh", "msh2", "inp", "unv", "su2", "mesh", "bdf",
                  "xda", "xdr", "plt", "xplt", "meshb", "t19", "fil", "rst", "d3plot", "op2",
                ],
              },
              { name: "All files", extensions: ["*"] },
            ],
          });
          const filePath = picked?.[0];
          if (!filePath) {
            this.post({ type: "sizeMapFileResult", requestId: msg.requestId, ok: false, cancelled: true, message: "No size map file chosen." });
            return;
          }
          const warnings: string[] = [];
          const sizeMin = Number.isFinite(msg.sizeMin) && msg.sizeMin > 0 ? msg.sizeMin : 0;
          const sizeMax = Number.isFinite(msg.sizeMax) && msg.sizeMax > 0 ? msg.sizeMax : SIZE_MAX_SENTINEL;
          const meshOptions = this.currentMeshOptions ?? (await readMeshOptions(doc.path));
          const bounds = {
            sizeMin,
            sizeMax,
            ...(meshOptions.sizeField && meshOptions.sizeField.length > 0 ? { sizeField: meshOptions.sizeField } : {}),
          };
          const resolved = await resolveSizeFieldFile(
            {
              readBytes: async (p) => new Uint8Array(await fs.readFile(p)),
              resolveCompanions: (p, format, bytes) => this.resolveMeshioCompanions(p, format, bytes),
              readSizeFieldSamples: (bytes, format, fieldName, sourceName, companions) =>
                cadCompute.readSizeFieldSamples(bytes, format, fieldName, sourceName, companions),
            },
            { path: filePath },
            bounds,
            warnings
          );
          this.post({
            type: "sizeMapFileResult",
            requestId: msg.requestId,
            ok: true,
            ...resolved.facts,
            sizeField: resolved.samples,
            warnings,
          });
        } catch (err) {
          this.post({ type: "sizeMapFileResult", requestId: msg.requestId, ok: false, message: (err as Error).message });
        }
      })();
      return;
    }

    if (msg.type === "meshingChanged") {
      this.currentMeshOptions = msg.options;
      if (this.meshSaveTimer) clearTimeout(this.meshSaveTimer);
      this.meshSaveTimer = setTimeout(() => {
        void Promise.all([writeMeshOptions(doc.path, msg.options), writeGeoScript(doc.path, msg.options)]).then(
          undefined,
          (err) => this.post({ type: "error", message: `Could not save mesh options: ${(err as Error).message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    if (msg.type === "meshDeviationRequest") {
      const epoch = this.epoch;
      try {
        await runMeshDeviation({
          resolveInput: () => this.resolveMeshInput(msg.stl, "mm"),
          resolvePartsAndOptions: (input) => this.resolveMeshPartsAndOptions(input, msg.options),
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          measureDeviation: (reference, input, options, parts) =>
            cadCompute.measureMeshDeviation(this.runtimePath, reference, input, options, parts, { tolerance: msg.tolerance, perCorner: true }),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, tolerance: msg.tolerance, route: doc.route });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "meshDeviationError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "meshingGenerate") {
      try {
        await runOwnedJob({ ownerId: doc.path, requestId: msg.requestId, label: "Generating FE mesh" }, async () => {
          await runMeshingGenerate({
            resolveInput: () => this.resolveMeshInput(msg.stl),
            resolvePartsAndOptions: (input) => this.resolveMeshPartsAndOptions(input, msg.options),
            generate: (input, options, parts) => cadCompute.generateMesh(this.runtimePath, input, options, parts),
            setLastMshText: (text) => { this.lastMshText = text; },
            log: (message) => logMessage("info", "cad", message),
            postResult: (message) => this.post(message),
          }, msg.requestId);
        });
      } catch (err) {
        this.post({ type: "meshingError", requestId: msg.requestId, message: (err as Error).message });
      } finally {
        this.post({ type: "meshingJobSettled", requestId: msg.requestId });
      }
      return;
    }

    /**
     * Extract flow volume (cad 4.0.0, roadmap "Flow volume extraction"): writes
     * the fluid region as a NEW STEP beside the source (save dialog), with a
     * role-set parts sidecar. The source document is never written. B-rep
     * only — the panel hides the row for mesh sources, and this re-checks.
     */
    if (msg.type === "flowVolumeExtract") {
      try {
        await runFlowVolumeExtract({
          showSaveDialog: async (defaultPath) =>
            (await showSaveDialog({ defaultPath, filters: [{ name: "STEP files", extensions: ["step"] }] })) ?? undefined,
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops,
          extract: (bytes, format, ops, options) =>
            cadCompute.extractFlowVolumeModel(this.runtimePath, bytes, format as Extract<CadFormat, "step" | "iges" | "brep" | "csg">, ops, options),
          writeFile: (file, bytes) => fs.writeFile(file, bytes),
          writeParts: (savePath, parts) => writeParts(savePath, parts),
          post: (message) => this.post(message),
        }, {
          docPath: doc.path,
          route: doc.route,
          options: { mode: msg.mode, upstream: msg.upstream, downstream: msg.downstream, lateral: msg.lateral },
        });
      } catch (err) {
        this.post({ type: "error", message: `Flow volume extraction failed: ${(err as Error).message}` });
      }
      return;
    }

    if (msg.type === "meshSweepRequest") {
      let outputDir: string | undefined;
      let completedSweep: {
        outcome: MeshSweepOutcome;
        warnings: string[];
        outputDir: string | null;
      } | undefined;
      try {
        const sizes = validateSweepSizes(msg.sizes);
        if (msg.writeOutputs) {
          const picked = await showOpenDialog({
            title: "Choose a folder for sweep meshes",
            openLabel: "Write sweep meshes here",
            canSelectFolders: true,
            defaultPath: path.dirname(doc.path),
          });
          if (!picked?.length) {
            this.post({ type: "meshSweepError", requestId: msg.requestId, message: "No output folder chosen — sweep not run." });
            return;
          }
          outputDir = picked[0];
        }

        await runOwnedJob({ ownerId: doc.path, requestId: msg.requestId, label: "Mesh sweep" }, async () => {
          completedSweep = await runMeshingSweepBody({
            resolveInput: () => this.resolveMeshInput(msg.stl),
            resolvePartsAndOptions: (input) => this.resolveMeshPartsAndOptions(input, msg.options),
            generate: (runOptions, input, parts) => cadCompute.generateMesh(this.runtimePath, input, runOptions, parts),
            runSweep: (runSizes, runOptions, generate, hooks) => runCadMeshSweep(runSizes, runOptions, generate, hooks),
            writeFile: (file, bytes) => fs.writeFile(file, bytes),
            isJobCancelled: () => {
              const state = jobStatus(doc.path, msg.requestId)?.state;
              return state === "cancelling" || state === "cancelled";
            },
            post: (message) => this.post(message),
          }, { sizes, outputDir, docPath: doc.path });
        });
        if (completedSweep) {
          this.post(meshSweepResultMessage(msg.requestId, completedSweep.outcome, completedSweep.outcome.cancelled, completedSweep.warnings, completedSweep.outputDir));
        }
      } catch (err) {
        // runOwnedJob marks an owner-cancelled task as rejected after its body
        // returns. A partial sweep is nevertheless a normal result upstream:
        // surface its completed rows instead of replacing them with an error.
        const cancelled = ["cancelling", "cancelled"].includes(
          jobStatus(doc.path, msg.requestId)?.state ?? ""
        );
        if (completedSweep?.outcome.cancelled || cancelled) {
          this.post(meshSweepResultMessage(msg.requestId, completedSweep?.outcome, true, completedSweep?.warnings ?? [], completedSweep?.outputDir ?? outputDir ?? null));
        } else {
          this.post({ type: "meshSweepError", requestId: msg.requestId, message: (err as Error).message });
        }
      } finally {
        this.post({ type: "meshingJobSettled", requestId: msg.requestId });
      }
      return;
    }

    if (msg.type === "meshingCancel") {
      const job = cancelOwnedJob(doc.path, msg.requestId);
      if (job) this.post({ type: "status", text: job.state === "cancelled" ? "Meshing cancelled." : "Cancelling meshing job…" });
      return;
    }

    if (msg.type === "meshingExport") {
      try {
        await runOwnedJob({ ownerId: doc.path, requestId: msg.requestId, label: "Exporting FE mesh" }, async () => {
          await runMeshingExport({
            resolveInput: (unit) => this.resolveMeshInput(msg.stl, unit),
            resolvePartsAndOptions: (input) => this.resolveMeshPartsAndOptions(input, msg.options, msg.unit ?? "mm"),
            generateMesh: (input, options, parts) => cadCompute.generateMesh(this.runtimePath, input, options, parts),
            exportGeoUnrolled: (input, options, parts) => cadCompute.exportGeoUnrolled(this.runtimePath, input, options, parts),
            exportMdpaPartitioned: (input, options, parts, kind, stem) =>
              cadCompute.exportMdpaPartitioned(this.runtimePath, input, options, parts, kind, stem),
            exportMdpa: (input, options, parts, kind) => cadCompute.exportMdpa(this.runtimePath, input, options, parts, kind),
            exportViaMeshio: (mshText, target) => cadCompute.exportViaMeshio(mshText, target),
            exportMeshFormat: (input, options, parts, target) => cadCompute.exportMeshFormat(this.runtimePath, input, options, parts, target),
            promptSaveAndWrite: (ext, filterLabel, getBytes, beforeWrite) =>
              this.promptSaveAndWrite(doc.path, ext, filterLabel, getBytes, beforeWrite),
            showPartitionDialog: async ({ defaultPath, filterLabel, extension }) =>
              (await showSaveDialog({ defaultPath, filters: [{ name: filterLabel, extensions: [extension] }] })) ?? undefined,
            confirmOverwrite: async (message) => {
              const { response } = await dialog.showMessageBox({
                type: "warning",
                buttons: ["Overwrite", "Cancel"],
                defaultId: 1,
                cancelId: 1,
                message,
              });
              return response === 0;
            },
            exists: (file) => fsSync.existsSync(file),
            writeFile: (file, bytes) => fs.writeFile(file, bytes),
            assertJobActive: () => {
              const state = jobStatus(doc.path, msg.requestId)?.state;
              if (state === "cancelling" || state === "cancelled") throw new Error(`CAD job ${msg.requestId} was cancelled.`);
            },
            post: (message: HostToWebview) => this.post(message),
            toastWarning: (text: string) => toast("warning", text),
            onMeshExported: (savedPath: string) => this.hooks.onMeshExported(savedPath, doc.path),
          }, { target: msg.target, unit: msg.unit, docPath: doc.path, stl: msg.stl, options: msg.options });
        });
      } catch (err) {
        this.post({ type: "error", message: `Export failed: ${(err as Error).message}` });
      } finally {
        this.post({ type: "meshingJobSettled", requestId: msg.requestId });
      }
      return;
    }

    if (msg.type === "openFile") {
      void this.openFileDialog();
      return;
    }

    if (msg.type === "newBlank") {
      // Like openFile, this ignores the current route — it CREATES a document
      // rather than acting on this one.
      void this.newBlankModel();
      return;
    }

    if (msg.type === "openPath") {
      // Drag-and-drop onto the 3D view. The router decides the owning mode,
      // exactly as it does for the Open dialog.
      this.hooks.onOpenRequest(msg.path);
      return;
    }

    if (msg.type === "saveSidecars") {
      // The webview's own File ▸ Save — the same save as the native menu's.
      // A failure is already on the error banner (runSave posts it).
      void this.saveDocument().catch(() => undefined);
      return;
    }

    if (msg.type === "exportRequest") {
      if (doc.route) void this.handleExport(doc.path, doc.route);
      return;
    }

    if (msg.type === "exportFrameBeams") {
      await this.flushSidecars();
      return void exportFrameBeams(doc.path, {
        pipeline: cadCompute as unknown as Pipeline, runtimePath: this.runtimePath, post: (message) => this.post(message),
        pickPath: (defaultPath) => showSaveDialog({ defaultPath, filters: [{ name: "Kratos model part", extensions: ["mdpa"] }] }),
      });
    }

    if (msg.type === "savePreprocessRequest") {
      void this.flushSidecars().then(() => this.handleSavePreprocess(doc.path));
      return;
    }

    if (msg.type === "loadPreprocessRequest") {
      void this.loadPreprocessDialog();
      return;
    }

    if (msg.type === "log") {
      console.log(`[cad:webview] ${msg.message}`);
      return;
    }

    if (msg.type === "exportResult" || msg.type === "exportError") {
      if (msg.type === "exportResult") this.pendingExports.settle(msg.requestId, msg);
      else this.pendingExports.reject(msg.requestId, new Error(msg.message));
      return;
    }

    if (msg.type === "screenshotButtonClicked") {
      void this.handleScreenshot(doc.path);
      return;
    }

    if (msg.type === "recordTurntable") {
      // Turntable recording (cad 4.0.0, roadmap 5.11): the webview encoded the
      // orbit; the host only picks the path and writes the bytes.
      void runRecordTurntable({
        showSaveDialog: async (defaultPath, ext) =>
          (await showSaveDialog({ defaultPath, filters: [{ name: "Movies", extensions: [ext] }] })) ?? undefined,
        decodeBase64: (dataB64) => Buffer.from(dataB64, "base64"),
        writeFile: (file, bytes) => fs.writeFile(file, bytes),
        post: (message) => this.post(message),
      }, { docPath: doc.path, mime: msg.mime, dataB64: msg.dataB64, kind: msg.kind }).catch(() => {});
      return;
    }

    if (msg.type === "screenshotResult" || msg.type === "screenshotError") {
      if (msg.type === "screenshotResult") this.pendingExports.settle(msg.requestId, { data: msg.data, binary: true });
      else this.pendingExports.reject(msg.requestId, new Error(msg.message));
      return;
    }

    if (msg.type === "massPropertiesRequest") {
      try {
        await runMassProperties({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          computeMassProperties: (bytes, format, ops, entityId) =>
            cadCompute.computeMassProperties(this.runtimePath, bytes, format as OcctSourceFormat, ops, entityId),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route, entityId: msg.entityId });
      } catch (err) {
        this.post({ type: "massPropertiesError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "variableSweepCancel") return void this.cancelledVariableSweeps.add(msg.requestId);
    if (msg.type === "blendSizeRequest") return void findBlendSize(this.runtimePath, msg, { bakedThrough: this.currentBakedThrough, tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough), readSource: () => this.readOcctSource(doc.path, doc.route!.format, []), post: (message) => this.post(message) });

    if (msg.type === "variableSweepRequest" || msg.type === "variableRangeRequest") {
      await answerVariablesRequest(msg, {
        route: doc.route,
        readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
        variables: () => effectiveVariables(this.currentVariables, this.configState()).variables,
        tailOps: () => replayTail(this.currentEdits, this.currentBakedThrough),
        parts: () => this.currentParts,
        loadBRep: (bytes, format, ops) => cadCompute.loadBRep(this.runtimePath, bytes, format as OcctSourceFormat, ops),
        computeVolume: async (bytes, format, ops) =>
          (await cadCompute.computeMassProperties(this.runtimePath, bytes, format as OcctSourceFormat, ops, null)).volume ?? null,
        cancelled: this.cancelledVariableSweeps,
        post: (message) => this.post(message),
      });
      return;
    }

    if (msg.type === "carryPartsRequest") return void carryParts(this.runtimePath, msg.requestId, { modelPath: doc.path, readSource: (file, format, warnings) => this.readOcctSource(file, format, warnings), currentOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough), post: (message) => this.post(message) });
    if (msg.type === "holeTableRequest") {
      try {
        await runHoleTable({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message),
          computeHoleTable: (bytes, format, ops) =>
            cadCompute.computeHoleTable(this.runtimePath, bytes, format as Extract<CadFormat, "step" | "iges" | "brep" | "csg">, ops),
        }, { requestId: msg.requestId, route: doc.route });
      } catch (err) {
        this.post({ type: "holeTableError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "measureExactRequest") {
      try {
        await runMeasureExact({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message),
          measureExact: (bytes, format, ops, kind, entityIdA, entityIdB) =>
            cadCompute.measureExact(this.runtimePath, bytes, format as OcctSourceFormat, ops, kind, entityIdA, entityIdB),
        }, {
          requestId: msg.requestId, route: doc.route,
          kind: msg.kind, entityIdA: msg.entityIdA, entityIdB: msg.entityIdB,
        });
      } catch (err) {
        this.post({ type: "measureExactError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "colorFieldRequest") {
      try {
        await runColorField({
          readSourceFile: () => fs.readFile(doc.path),
          readFieldValues: (bytes, format, field, kind) => cadCompute.readMeshioFieldValues(bytes, format, field, kind),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route, field: msg.field, kind: msg.kind });
      } catch (err) {
        this.post({ type: "colorFieldError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    // ---- cad 1.7.0 / 1.8.0 ------------------------------------------------

    if (msg.type === "planesChanged") {
      // Debounced autosave with its own timer — mirrors partsChanged.
      this.currentPlanes = msg.planes;
      if (this.planesSaveTimer) clearTimeout(this.planesSaveTimer);
      this.planesSaveTimer = setTimeout(() => {
        void writePlanes(doc.path, this.currentPlanes).catch((err: Error) =>
          this.post({ type: "error", message: `Could not save construction planes: ${err.message}` })
        );
      }, PARTS_SAVE_DEBOUNCE_MS);
      return;
    }

    if (msg.type === "setCamerasLinked") {
      // Provider-level in cad (one provider, many panels); here each tab is
      // its own CadHost, so the flag and the relay live in a module-level
      // registry of live hosts — see `liveHosts` above.
      camerasLinked = msg.enabled;
      for (const host of liveHosts) host.post({ type: "camerasLinked", enabled: msg.enabled });
      return;
    }

    if (msg.type === "entityFactsRequest") {
      try {
        // requireBRep is the guard AND the narrowing: it throws for a mesh
        // source, so `format` below is the document's own occt format.
        const format = this.requireBRep(ENTITY_FACTS_ROUTE_MESSAGE);
        await runEntityFacts({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          getEntityFacts: (bytes, srcFormat, ops, entityId) =>
            cadCompute.getEntityFacts(this.runtimePath, bytes, srcFormat as OcctSourceFormat, ops, entityId),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, entityId: msg.entityId });
      } catch (err) {
        this.post({ type: "entityFactsError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "clashCheckRequest") {
      try {
        await runClashCheck({
          readParts: () => readParts(doc.path),
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          checkInterference: (bytes, format, ops, a, b, minClearance) =>
            cadCompute.checkInterference(
              this.runtimePath, bytes, format as OcctSourceFormat, ops, a, b,
              ...(minClearance !== undefined ? [minClearance] : []),
            ),
          post: (message) => this.post(message),
        }, {
          requestId: msg.requestId, route: doc.route,
          partA: msg.partA, partB: msg.partB, minClearance: msg.minClearance,
        });
      } catch (err) {
        this.post({ type: "clashCheckError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    // Clash panel, all-pairs variant over checkInterferenceAll (one
    // parse/replay total, AABB-pre-filtered) — mirrors checkInterferenceAllTool's
    // selection: every Part with volumes. Pairs are named in the kernel's
    // i<j enumeration order.
    if (msg.type === "clashCheckAllRequest") {
      try {
        await runClashCheckAll({
          readParts: () => readParts(doc.path),
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          checkInterferenceAll: (bytes, format, ops, groups, options) =>
            cadCompute.checkInterferenceAll(this.runtimePath, bytes, format as OcctSourceFormat, ops, groups, options),
          post: (message) => this.post(message),
        }, {
          requestId: msg.requestId, route: doc.route,
          maxPairs: msg.maxPairs, maxBooleans: msg.maxBooleans, minClearance: msg.minClearance,
        });
      } catch (err) {
        this.post({ type: "clashCheckAllError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "interfacesRequest") {
      // Clash panel Interfaces table (cad 4.2.0): classified face-pair
      // contacts over every Part with solids, ported from provider.ts.
      const epoch = this.epoch;
      try {
        if (!doc.route || doc.route.strategy !== "occt") {
          throw new Error("Contact/interface detection needs a B-rep source; mesh sources have no exact B-rep face geometry.");
        }
        if (!(Number.isFinite(msg.tolerance) && msg.tolerance >= 0)) {
          throw new Error("Interface tolerance must be a number >= 0 (mm).");
        }
        const parts = await readParts(doc.path);
        const usable = parts.filter((p) => p.volumes.length > 0);
        if (usable.length < 2) {
          throw new Error(
            usable.length === 0
              ? "No Parts with assigned solids — assign solids to at least two Parts first."
              : "Only one Part has assigned solids — at least two are needed to find interfaces."
          );
        }
        const scadWarnings: string[] = [];
        const src = await this.readOcctSource(doc.path, doc.route.format, scadWarnings);
        if (epoch !== this.epoch) return;
        for (const w of scadWarnings) this.post({ type: "status", text: w });
        const report = await cadCompute.findInterfaces(
          this.runtimePath,
          src.bytes,
          src.format as OcctSourceFormat,
          replayTail(this.effectiveEdits(), this.currentBakedThrough),
          usable.map((p) => p.volumes),
          msg.maxFacePairs !== undefined
            ? { tolerance: msg.tolerance, maxFacePairs: msg.maxFacePairs }
            : { tolerance: msg.tolerance }
        );
        if (epoch !== this.epoch) return;
        for (const w of report.warnings) this.post({ type: "status", text: w });
        this.post({
          type: "interfacesResult",
          requestId: msg.requestId,
          report,
          parts: usable.map((p) => p.name),
        });
      } catch (err) {
        if (epoch === this.epoch) this.post({ type: "interfacesError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "bomRequest") {
      try {
        await runBom({
          readParts: () => readParts(doc.path),
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message), withOrigins: bomOrigins(doc.path),
          computeBom: (bytes, format, ops, parts) =>
            cadCompute.computeBom(this.runtimePath, bytes, format as OcctSourceFormat, ops, parts),
        }, { requestId: msg.requestId, route: doc.route });
      } catch (err) {
        this.post({ type: "bomError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "primitiveRecognizeRequest") {
      try {
        await runPrimitiveRecognize({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message),
          recognizePrimitives: (bytes, format, ops) =>
            cadCompute.recognizePrimitives(this.runtimePath, bytes, format as OcctSourceFormat, ops),
        }, { requestId: msg.requestId, route: doc.route });
      } catch (err) {
        this.post({
          type: "primitiveRecognizeError",
          requestId: msg.requestId,
          message: (err as Error).message,
        });
      }
      return;
    }

    if (msg.type === "brepHealthRequest") {
      const epoch = this.epoch;
      try {
        await runBrepHealth({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message),
          // cad 3.47.0: the opt-in sampled self-intersection fact (checkbox,
          // session-only, default off). Strictly `=== true` like the provider.
          checkBrepHealth: (bytes, format, ops, options) =>
            cadCompute.checkBrepHealth(this.runtimePath, bytes, format as OcctSourceFormat, ops, options),
          isCurrent: () => epoch === this.epoch,
        }, { requestId: msg.requestId, route: doc.route, selfIntersection: msg.selfIntersection });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "brepHealthError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "qualityGateRequest") {
      // cad 3.17.0 FE Mesh quality gate, ported message-for-message from
      // provider.ts: meshio++'s checkQuality over the last generated mesh.
      try {
        await runQualityGate({
          lastMshText: () => this.lastMshText,
          checkMeshQuality: (text, spec) => cadCompute.checkMeshQuality(text, spec),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, requireText: msg.require });
      } catch (err) {
        this.post({ type: "qualityGateError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "passagesRequest") {
      const epoch = this.epoch;
      try {
        await runPassages({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          post: (message) => this.post(message),
          currentMeshOptions: async () => this.currentMeshOptions ?? (await readMeshOptions(doc.path)),
          parts: () => this.currentParts,
          analyzePassages: (bytes, format, ops, options) =>
            cadCompute.analyzePassages(this.runtimePath, bytes, format as OcctSourceFormat, ops, options),
          isCurrent: () => epoch === this.epoch,
        }, { requestId: msg.requestId, route: doc.route, targetCells: msg.targetCells });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "passagesError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    // cad 3.45.0: re-resolve a pinned selector query, and grow a face selection
    // or find similar faces. Both are read-only kernel queries over the same
    // replay tail the displayed geometry was built from.
    if (msg.type === "resolveSelectorRequest") {
      const epoch = this.epoch;
      try {
        const format = this.requireBRep("Selector re-resolution requires a B-rep source.");
        await runResolveSelector({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, format, warnings),
          tailState: () => ({
            edits: replayTail(this.effectiveEdits(), this.currentBakedThrough),
            bakedThrough: this.currentBakedThrough,
          }),
          resolveBucketSelector: (bytes, srcFormat, ops, query) =>
            cadCompute.resolveBucketSelector(this.runtimePath, bytes, srcFormat as OcctSourceFormat, ops, query),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, query: msg.query });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "resolveSelectorError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "selectEntitiesRequest") {
      const epoch = this.epoch;
      try {
        const format = this.requireBRep("Face grow / similarity selection requires a B-rep source.");
        await runSelectEntities({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          selectEntitiesBRep: (bytes, srcFormat, ops, options) =>
            cadCompute.selectEntitiesBRep(this.runtimePath, bytes, srcFormat as OcctSourceFormat, ops, options),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, {
          requestId: msg.requestId, entityId: msg.entityId,
          mode: msg.mode, maxAngleDeg: msg.maxAngleDeg,
        });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({
            type: "selectEntitiesReply",
            requestId: msg.requestId,
            entityIds: [],
            error: (err as Error).message,
          });
        }
      }
      return;
    }

    if (msg.type === "selectorSynthesizeRequest") {
      // The Edits panel's "Pin query" row. The webview sends the whole picked
      // set in one round trip and the host answers per id, so one refusal never
      // costs the rest of the selection.
      try {
        const format = this.requireBRep(
          "Pinning an operand as a query requires a B-rep source; mesh sources have no produced-face classification to induce from."
        );
        await runSelectorSynthesize({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, format, warnings),
          tailState: () => ({
            edits: replayTail(this.effectiveEdits(), this.currentBakedThrough),
            bakedThrough: this.currentBakedThrough,
          }),
          synthesizeSelector: (bytes, srcFormat, ops, replayOp, role, entityId) =>
            cadCompute.synthesizeSelector(this.runtimePath, bytes, srcFormat as OcctSourceFormat, ops, replayOp, role, entityId),
          producingKind: (op) => this.currentEdits[op]?.op ?? null,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, entityIds: msg.entityIds, op: msg.op, role: msg.role });
      } catch (err) {
        this.post({
          type: "selectorSynthesizeError",
          requestId: msg.requestId,
          message: (err as Error).message,
        });
      }
      return;
    }

    if (msg.type === "meshHealRequest") {
      try {
        const format = this.requireComparableMesh(
          "a mesh healability check",
          "Mesh healability check requires an STL/OBJ/PLY/glTF source."
        );
        await runMeshHeal({
          readSourceFile: this.panelMesh().read,
          gltfBuffers: (bytes) => this.gltfBuffers(format, bytes),
          checkMeshHealth: (bytes, fmt, external) => cadCompute.checkMeshHealth(this.runtimePath, bytes, fmt, external),
          coarsen: (stlBytes, target) => cadCompute.coarsenStlBoundary(this.runtimePath, stlBytes, target),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, format, autoDecimate: msg.autoDecimate });
      } catch (err) {
        this.post({ type: "meshHealError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "fitRegionRequest") {
      try {
        const format = this.requireComparableMesh(
          "region fitting",
          "Region fitting requires an STL/OBJ/PLY/glTF source."
        );
        await runFitRegion({
          readSourceFile: this.panelMesh().read,
          gltfBuffers: (bytes) => this.gltfBuffers(format, bytes),
          fitMeshRegion: (bytes, fmt, point, external) => cadCompute.fitMeshRegion(bytes, fmt, point, {}, external),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, format, point: msg.point });
      } catch (err) {
        this.post({ type: "fitRegionError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "meshioOpsRequest") {
      try {
        await runMeshioOps({
          handleOps: (route, specs) => this.handleMeshioOps(doc.path, route, specs),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route, ops: msg.ops });
      } catch (err) {
        this.post({ type: "meshioOpsError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    // cad 3.11.0 MMG remeshing (provider remeshRequest, message for message).
    // The webview's Mesh ops · Remesh panel ships verbatim in viewer.js, so a
    // missing branch dead-ends its Run button. File mode remeshes the original
    // FE file; generated mode freshly meshes the current edited geometry first.
    // Both always write a NEW .med + Parts sidecar — never the source.
    if (msg.type === "remeshRequest") {
      try {
        const options = validateMmgOptions(msg.options);
        if (msg.source !== "file" && msg.source !== "generated") {
          throw new Error("MMG input must be file or generated");
        }
        const savePath = await showSaveDialog({
          defaultPath: remeshDefaultPath(doc.path),
          filters: [{ name: "MED mesh (named regions)", extensions: ["med"] }],
        });
        if (!savePath) {
          this.post(remeshCancelledMessage(msg.requestId));
          return;
        }
        const refusal = remeshTargetRefusal(doc.path, savePath);
        if (refusal) throw new Error(refusal);
        await this.assertRemeshTargetsAbsent(savePath);
        await runOwnedJob({ ownerId: doc.path, requestId: msg.requestId, label: "MMG remesh" }, async () => {
          await runRemeshJobBody({
            resolveMeshInput: () => this.resolveMeshInput(msg.stl),
            resolveMeshPartsAndOptions: (input) => this.resolveMeshPartsAndOptions(input, msg.meshOptions),
            generateMesh: (input, options, parts) => cadCompute.generateMesh(this.runtimePath, input, options, parts),
            readSourceFile: (file) => fs.readFile(file),
            resolveCompanions: (file, format, bytes) => this.resolveMeshioCompanions(file, format, bytes),
            remeshMesh: (bytes, format, options, name, companions) =>
              cadCompute.remeshMesh(this.runtimePath, bytes, format, options, name, companions),
            convertBoundary: (bytes, format) => cadCompute.convertToStlBoundaryWithRegions(bytes, format),
            buildParts: (stlBytes, regions) => cadCompute.buildPartsFromMeshioRegions(stlBytes, regions),
            assertJobActive: () => {
              const state = jobStatus(doc.path, msg.requestId)?.state;
              if (state === "cancelling" || state === "cancelled") {
                throw new Error(`CAD job ${msg.requestId} was cancelled.`);
              }
            },
            assertTargetsAbsent: (pathToCheck) => this.assertRemeshTargetsAbsent(pathToCheck),
            writeFile: (file, bytes) => fs.writeFile(file, bytes),
            writeParts: (pathToWrite, parts) => writeParts(pathToWrite, parts),
            post: (message) => this.post(message),
          }, {
            requestId: msg.requestId,
            source: msg.source,
            options,
            meshOptions: msg.meshOptions,
            savePath,
            docPath: doc.path,
            route: doc.route,
            hasUnbakedEdits: replayTail(this.effectiveEdits(), this.currentBakedThrough).length > 0,
            currentParts: this.currentParts,
          });
        });
      } catch (err) {
        this.post({ type: "remeshError", requestId: msg.requestId, message: (err as Error).message });
      } finally {
        this.post({ type: "meshingJobSettled", requestId: msg.requestId });
      }
      return;
    }

    if (msg.type === "standardPartsSearchRequest") {
      try {
        await runStandardPartsSearch({
          search: (params) => cadCompute.searchStandardParts(params),
          rememberSearch: (requestId, pngById) => { this.lastPartsSearch = { requestId, pngById }; },
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, q: msg.q, page: msg.page });
      } catch (err) {
        this.post({
          type: "standardPartsSearchError",
          requestId: msg.requestId,
          message: (err as Error).message,
        });
      }
      return;
    }

    if (msg.type === "standardPartsThumbsRequest") {
      // Fire-and-forget: fetch this rendered page's thumbnails with bounded
      // concurrency and post back only the successes — failures stay absent
      // (text fallback), never an error. Must not hold the message loop:
      // search/insert round trips behind a slow image fetch would read as a
      // hung panel.
      void runStandardPartsThumbs({
        capturedSearch: () => this.lastPartsSearch,
        fetchThumb: async (id, url) => {
          const hit = thumbsCache.get(url);
          if (hit) return { id, dataUrl: hit };
          const dataUrl = await fetchThumbnail(url);
          if (!dataUrl) return null; // never cached, never posted
          thumbsCache.set(url, dataUrl);
          return { id, dataUrl };
        },
        stillCurrent: (seen) => this.lastPartsSearch === seen,
        post: (message) => this.post(message),
      }, { searchId: msg.searchId, ids: msg.ids }).catch(() => {
        // `fetchThumbnail` and the cache never throw, but a floating promise
        // must never take down the handler; the text fallback already covers it.
      });
      return;
    }

    if (msg.type === "standardPartsInsertRequest") {
      try {
        await runStandardPartsInsert({
          download: (id) => cadCompute.downloadStandardPart(id),
          showSaveDialog: async (defaultPath) =>
            (await showSaveDialog({
              defaultPath,
              filters: [{ name: "STEP files", extensions: ["step", "stp"] }],
            })) ?? undefined,
          writeFile: (file, bytes) => fs.writeFile(file, bytes),
          onOpenRequest: (pathToOpen) => this.hooks.onOpenRequest(pathToOpen),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, id: msg.id, docPath: doc.path, suggestedName: msg.suggestedName });
      } catch (err) {
        this.post({
          type: "standardPartsInsertError",
          requestId: msg.requestId,
          message: (err as Error).message,
        });
      }
      return;
    }

    if (msg.type === "importSvgRequest" || msg.type === "importDxfRequest") {
      const isSvg = msg.type === "importSvgRequest";
      const kind = isSvg ? "SVG" : "DXF";
      try {
        await runImportText({
          openDialog: async () => {
            const picked = await showOpenDialog({
              openLabel: `Import ${kind}`,
              filters: [{ name: `${kind} files`, extensions: [isSvg ? "svg" : "dxf"] }],
            });
            return picked?.[0];
          },
          readText: (file) => fs.readFile(file, "utf8"),
          post: (message) => this.post(message),
        }, { isSvg });
      } catch (err) {
        const message = (err as Error).message;
        this.post(isSvg ? { type: "importSvgError", message } : { type: "importDxfError", message });
      }
      return;
    }

    if (msg.type === "reportIssueRequest") {
      void this.reportIssue(doc.path, msg.error, msg.opIndex);
      return;
    }

    if (
      msg.type === "exportSvgRequest" ||
      msg.type === "exportDxfRequest" ||
      msg.type === "exportDrawingRequest"
    ) {
      await this.handleExportSilhouette(
        msg.type === "exportDxfRequest" ? "dxf" : "svg",
        msg.type === "exportDrawingRequest"
      );
      return;
    }

    if (msg.type === "exportSheetRequest") {
      if (doc.route) void this.handleExportSheet(doc.path, doc.route);
      return;
    }

    if (msg.type === "opPreviewRequest") {
      // Live preview of an in-progress edit: replays [...ops, draft] under a
      // SECOND cache key so the document's own cached B-rep is untouched, and
      // persists nothing. disposeSession() releases both keys.
      try {
        const format = this.requireBRep(OP_PREVIEW_ROUTE_MESSAGE);
        await runOpPreview({
          readPlanes: () => readPlanes(doc.path).catch(() => [] as ConstructionPlane[]),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          readSourceFile: () => fs.readFile(doc.path),
          loadPreview: (bytes, ops) => cadCompute.loadBRepCachedInWorker(
            `${this.sessionId}::oppreview`,
            this.runtimePath,
            bytes,
            format,
            ops,
            tessellationParamsFor(this.tessellationQuality()),
            { detailEdgeAreaRatio: normalizeDetailEdgeAreaRatio(stateStore.get(CAD_DEFAULT_KEYS.detailEdgeAreaRatio)) }
          ),
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, op: msg.op });
      } catch (err) {
        this.post({ type: "opPreviewError", requestId: msg.requestId, message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "macroRun") {
      try {
        await runMacroRun({
          readLibrary: () => readMacros(doc.path),
          readBundled: () => readBundledMacros(this.runtimePath),
          variables: () => effectiveVariables(this.currentVariables, this.configState()).variables,
          post: (message) => this.post(message),
        }, { name: msg.name, parameters: msg.parameters });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    // ---- cad 2.7.0: meshing presets ---------------------------------------

    if (msg.type === "meshPresetApply") {
      try {
        await runMeshPresetApply({
          readLibrary: () => readMeshPresets(doc.path),
          readBundled: () => readBundledMeshPresets(this.runtimePath),
          setCurrentOptions: (options) => { this.currentMeshOptions = options; },
          // Exactly what set_mesh_options writes: `.mesh.json` + regenerated
          // `.geo`, with the session copy updated so a later Save flushes the
          // applied values rather than stale ones.
          writePreset: (options) => Promise.all([writeMeshOptions(doc.path, options), writeGeoScript(doc.path, options)]).then(() => {}),
          post: (message) => this.post(message),
        }, { name: msg.name });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "meshPresetSaveCurrent") {
      try {
        await runMeshPresetSaveCurrent({
          promptName: () => showInputBox({
            title: "Save meshing preset",
            prompt: "Name for this preset (current FE Mesh options, stored in mm)",
            placeHolder: "my-coarse",
          }),
          currentOptions: async () => this.currentMeshOptions ?? (await readMeshOptions(doc.path)),
          readLibrary: () => readMeshPresets(doc.path),
          writeLibrary: (library) => writeMeshPresets(doc.path, library),
          refresh: () => this.sendMeshPresets(),
          post: (message) => this.post(message),
        });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "meshPresetDelete") {
      try {
        await runMeshPresetDelete({
          readLibrary: () => readMeshPresets(doc.path),
          readBundled: () => readBundledMeshPresets(this.runtimePath),
          writeLibrary: (library) => writeMeshPresets(doc.path, library),
          refresh: () => this.sendMeshPresets(),
          post: (message) => this.post(message),
        }, { name: msg.name });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "macroSaveCurrent") {
      try {
        await runMacroSaveCurrent({
          edits: () => this.currentEdits,
          variables: () => this.currentVariables,
          promptName: (editCount) => showInputBox({
            title: "Save macro",
            prompt: `Name for this macro (${editCount} op(s))`,
            placeHolder: "bolt-circle",
          }),
          readLibrary: () => readMacros(doc.path),
          writeLibrary: (library) => writeMacros(doc.path, library),
          refresh: () => this.sendMacros(),
          post: (message) => this.post(message),
        });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "macroDelete") {
      try {
        await runMacroDelete({
          readLibrary: () => readMacros(doc.path),
          readBundled: () => readBundledMacros(this.runtimePath),
          writeLibrary: (library) => writeMacros(doc.path, library),
          refresh: () => this.sendMacros(),
          post: (message) => this.post(message),
        }, { name: msg.name });
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message });
      }
      return;
    }

    if (msg.type === "promoteToBrepButtonClicked") {
      await this.handlePromoteToBrep(msg.mergeFacets === true);
      return;
    }

    if (msg.type === "meshDiagnoseRequest" || msg.type === "meshRepairRequest") {
      return surfaceRepair(msg, this.doc?.path ?? "", this.runtimePath, async () => {
        const format = this.requireComparableMesh("Repair", "Open a supported mesh surface to repair it.");
        const bytes = await this.panelMesh().read();
        return { bytes, format, external: await this.gltfBuffers(format, bytes) };
      }, this.post);
    }

    if (msg.type === "repairMeshButtonClicked") {
      await this.handleRepairMesh();
      return;
    }

    if (msg.type === "fitMeshToCadButtonClicked") {
      await this.handleFitMeshToCad();
      return;
    }

    if (msg.type === "rebuildBrepButtonClicked") {
      await this.handleRebuildBrep();
      return;
    }

    if (msg.type === "surfaceToolRequest") {
      if (doc.route) void this.handleSurfaceTool(doc.path, doc.route, msg);
      return;
    }

    if (msg.type === "hexReadinessRequest") {
      return void answerHexReadiness(msg.requestId, {
        brep: doc.route?.strategy === "occt", read: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings), post: (message) => this.post(message),
        check: (bytes, format) => cadCompute.checkHexReadiness(this.runtimePath, bytes, format, replayTail(this.effectiveEdits(), this.currentBakedThrough)),
      });
    }

    if (msg.type === "designRulesCheck") return void this.rules?.check();
    if (msg.type === "toleranceRequest") return void this.rules?.analyse(msg);
    if (msg.type === "removalRequest") return void this.assembly?.removal(msg);
    if (msg.type === "disassemblyRequest") return void this.assembly?.plan(msg);
    if (msg.type === "explodedViewsChanged") {
      return void this.assembly?.change(msg.views).catch((err: Error) => this.post({ type: "error", message: `Could not save the exploded views: ${err.message}` }));
    }
    if (msg.type === "designRulesChanged") {
      return void this.rules?.change(msg.rules).catch((err: Error) => this.post({ type: "error", message: `Could not save the design rules: ${err.message}` }));
    }

    if (msg.type === "smallFeaturesRequest" || msg.type === "featureSizesRequest") {
      // The two read-only B-rep size panels (cad 4.2.0 onwards).
      const epoch = this.epoch;
      await runSizeReport({
        readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
        tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
        findSmallFeatures: (bytes, format, ops, options) => cadCompute.findSmallFeatures(this.runtimePath, bytes, format, ops, options),
        measureEntitySizes: (bytes, format, ops, entity) => cadCompute.measureEntitySizes(this.runtimePath, bytes, format, ops, entity),
        isCurrent: () => epoch === this.epoch,
        post: (message) => this.post(message),
      }, doc.route?.strategy === "occt", msg);
      return;
    }

    if (msg.type === "draftRequest") {
      // cad 3.28.0's Draft panel, ported message-for-message from provider.ts:
      // facts-only draft/undercut analysis over the welded triangles any source
      // reduces to, plus the per-corner draft overlay the view colours by.
      const epoch = this.epoch;
      try {
        await runDraft({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          checkDraft: (source, options) => cadCompute.checkDraft(this.runtimePath, source, options),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, {
          requestId: msg.requestId, route: doc.route, stl: msg.stl,
          pull: msg.pull as Axis, minDraftDeg: msg.minDraftDeg, twoSided: msg.twoSided,
        });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "draftError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    // cad 4.0.0's sketch/curvature/sheet/symmetry panels, ported from
    // provider.ts branch for branch (compute worker RPCs instead of the
    // forked kernel child).
    if (
      msg.type === "sketchSolveRequest" ||
      msg.type === "sketchCreateRequest" || msg.type === "sketchFromFaceRequest" ||
      msg.type === "sketchUnderlayRequest" ||
      msg.type === "sketchDimensionRequest" ||
      msg.type === "sketchTrimExtendRequest"
    ) {
      const epoch = this.epoch;
      await handleSketchHostMessage({
        isOcct: doc.route?.strategy === "occt",
        edits: () => this.currentEdits, setEdits: (ops) => { this.currentEdits = ops; },
        variables: () => this.currentVariables, setVariables: (v) => { this.currentVariables = v; },
        constraints: () => this.liveSketchConstraints(), setConstraints: (c) => { this.currentSketchConstraints = c; },
        configState: () => this.configState(),
        writeEdits: (ops, variables, constraints) => writeEdits(doc.path, ops, variables, this.currentBakedThrough, this.configState(), constraints),
        postEdits: () => this.postEdits(), loadModel: () => this.loadModel(),
        postSketchState: (message) => this.postSketchState(message), post: (message) => this.post(message),
        rememberReport: (result) => { this.lastSketchReport = result.report; this.lastSketchSkipped = result.skipped; },
        clearReport: () => { this.lastSketchReport = null; this.lastSketchSkipped = []; },
        faceOutline: async (face) => {
          const src = await this.readOcctSource(doc.path, doc.route!.format, []);
          return cadCompute.faceOutline(this.runtimePath, src.bytes, src.format as OcctSourceFormat, resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops, face);
        },
        solveSketch: (input) => cadCompute.solveSketch(input), isCurrent: () => epoch === this.epoch,
      }, msg);
      return;
    }

    if (msg.type === "curvatureRequest") {
      const epoch = this.epoch;
      try {
        await runCurvature({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops,
          computeCurvature: (bytes, format, ops, options) =>
            cadCompute.computeCurvature(this.runtimePath, bytes, format as Extract<CadFormat, "step" | "iges" | "brep" | "csg">, ops, options),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "curvatureError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "sheetRequest") {
      const epoch = this.epoch;
      try {
        await runSheet({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops,
          unfoldSheetMetal: (bytes, format, ops, options) =>
            cadCompute.unfoldSheetMetal(this.runtimePath, bytes, format as Extract<CadFormat, "step" | "iges" | "brep" | "csg">, ops, options),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route, kFactor: msg.kFactor });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "sheetError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "symmetryRequest") {
      const epoch = this.epoch;
      try {
        await runSymmetry({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => resolvePlaneRefs(replayTail(this.effectiveEdits(), this.currentBakedThrough), this.currentPlanes).ops,
          computeSymmetry: (bytes, format, ops) =>
            cadCompute.computeSymmetry(this.runtimePath, bytes, format as Extract<CadFormat, "step" | "iges" | "brep" | "csg">, ops),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, { requestId: msg.requestId, route: doc.route });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "symmetryError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "wallFitRequest") {
      const epoch = this.epoch;
      const reply = await answerWallFit(msg, doc.route && {
        brep: doc.route.strategy === "occt",
        read: async () => {
          const src = await this.readOcctSource(doc.path, doc.route!.format, []);
          return { kind: "brep", bytes: src.bytes, format: src.format as "step", ops: replayTail(this.effectiveEdits(), this.currentBakedThrough) };
        },
      }, this.runtimePath);
      if (epoch === this.epoch) this.post(reply);
      return;
    }

    if (msg.type === "printabilityRequest") {
      // cad 3.18.0's Printability panel, ported message-for-message from
      // provider.ts: a facts-only report over the welded triangles any source
      // reduces to, plus the overhang overlay for `up`. The bundled starter
      // limits are read tolerantly — a broken bundle degrades to "no
      // starters", never an error.
      const epoch = this.epoch;
      try {
        await runPrintability({
          readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
          tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
          processLibrary: () => readBundledProcessLimits(this.runtimePath),
          checkPrintability: (source, options) => cadCompute.checkPrintability(this.runtimePath, source, options),
          isCurrent: () => epoch === this.epoch,
          post: (message) => this.post(message),
        }, {
          requestId: msg.requestId, route: doc.route, stl: msg.stl, up: msg.up,
          overhangLimitDeg: msg.overhangLimitDeg, process: msg.process, plate: msg.plate,
        });
      } catch (err) {
        if (epoch === this.epoch) {
          this.post({ type: "printabilityError", requestId: msg.requestId, message: (err as Error).message });
        }
      }
      return;
    }

    if (msg.type === "decomposeExportClicked") {
      if (doc.route) void this.handleDecomposeExport(doc.path, doc.route);
      return;
    }

    if (msg.type === "decomposeSaveMacroClicked") {
      if (doc.route) void this.handleDecomposeSaveMacro(doc.path, doc.route);
      return;
    }
  }

  /**
   * The configured tessellation quality, re-read on every use rather than
   * cached at open time — a Settings change takes effect on the next load,
   * matching the provider's own "always re-read" convention.
   */
  private tessellationQuality(): TessellationQuality {
    return normalizeTessellationQuality(
      stateStore.get(CAD_DEFAULT_KEYS.tessellationQuality, DEFAULT_TESSELLATION_QUALITY)
    );
  }

  /** Posts the folder-level macro library to the webview (provider.sendMacros). */
  private async sendMacros(): Promise<void> {
    if (!this.doc) return;
    const library = await readMacros(this.doc.path);
    const bundled = await readBundledMacros(this.runtimePath);
    const { merged } = mergeScriptLibraries(bundled, library);
    this.post({ type: "macros", macros: macroSummaries(merged, new Set(Object.keys(library))) });
  }

  /**
   * Posts the saved meshing-preset list for this document's folder
   * (provider.sendMeshPresets, cad 2.7.0). Bundled starters merge under the
   * folder's own library and are stamped `readOnly` — the sendMacros precedent.
   */
  private async sendMeshPresets(): Promise<void> {
    if (!this.doc) return;
    const library = await readMeshPresets(this.doc.path);
    const bundled = await readBundledMeshPresets(this.runtimePath);
    const { merged } = mergePresetLibraries(bundled, library);
    this.post({ type: "meshingPresets", presets: meshPresetSummaries(merged, new Set(Object.keys(library))) });
  }

  /**
   * `.scad`-aware source reader for every occt path (provider.readOcctSource,
   * cad 1.12.0): reads the bytes and, for a `.scad`, converts them to `.csg`
   * so everything downstream only ever
   * sees step/iges/brep/csg. Conversion runs host-side with `cwd` at the
   * source's own directory — that is what keeps a multi-file model's relative
   * `use`/`include`/`import` working, and why this cannot move into the compute
   * worker (which only ever receives marshalled bytes).
   *
   * cad 3.26.0 is WASM-first: the bundled OpenSCAD WASM port evaluates the
   * source inside the compute worker (`convertScadViaWasm`, Manifold backend
   * by default) with no install needed, and the user-installed binary is only
   * the fallback for constructs the WASM path declines (a ScadWasmFallbackError
   * — import()/surface(), a missing include, the staging caps — whose class
   * name survives the worker hop, see cadCompute.worker.ts). Any other WASM
   * failure surfaces instead of retrying the binary. A missing binary then
   * throws `ScadUnavailableError`, whose message IS the
   * install hint, so every caller's existing catch already reports it properly.
   *
   * cad 3.16.0 also replays the persisted Customizer overrides here (the
   * provider's own readOcctSource): a `.scad` source converts with its
   * `<model>.scad-params.json` defines, so opening, every edit's
   * re-tessellation, BOM/hole-table/clash/health/measure, meshing and export
   * all see the applied values. Read from disk rather than from a session field
   * so this stays stateless like every other caller — the Apply handler awaits
   * the sidecar write before reloading, so a read here sees the new values.
   */
  private async readOcctSource(
    fsPath: string,
    format: CadFormat,
    warnings: string[]
  ): Promise<{ bytes: Uint8Array; format: CadFormat }> {
    // cad 3.12.0: backend + library paths ride alongside the binary (the
    // provider spreads readScadSettings() here). Unset backend means "auto"
    // (no flag, OpenSCAD default + OPENSCAD_BACKEND fallback); an empty
    // library list means no OPENSCADPATH prepend.
    const libraryPaths = stateStore.get<string[]>(CAD_DEFAULT_KEYS.openscadLibraryPaths);
    // Unknown names and wrong types are dropped with a warning (the
    // `convert_scad` rule); out-of-range values apply with a note, because
    // OpenSCAD itself does not clamp.
    let defines: Record<string, ScadValue> | undefined;
    if (format === "scad") {
      try {
        const [sourceText, stored] = await Promise.all([
          fs.readFile(fsPath, "utf8").catch(() => ""),
          readScadOverrides(fsPath),
        ]);
        if (sourceText !== "" && Object.keys(stored).length > 0) {
          const { defines: validated, warnings: overrideWarnings } = validateScadOverrides(
            parseScadParameters(sourceText),
            stored
          );
          defines = validated;
          warnings.push(...overrideWarnings);
        }
      } catch {
        // A failed sidecar/source read degrades to the authored defaults — the
        // conversion itself still runs, never blocked by the overrides.
      }
    }
    return resolveEffectiveSource({
      modelPath: fsPath,
      format,
      readBytes: async () => fs.readFile(fsPath),
      warnings,
      binary: stateStore.get<string>(CAD_DEFAULT_KEYS.openscadBinary) || undefined,
      backend: stateStore.get<string>(CAD_DEFAULT_KEYS.openscadBackend) || undefined,
      libraryPaths: Array.isArray(libraryPaths) ? libraryPaths : undefined,
      ...(defines && Object.keys(defines).length > 0 ? { defines } : {}),
      // cad 3.26.0 WASM-first: the worker evaluates .scad with the bundled
      // build; the binary above is only the fallback for declined constructs.
      // extensionPath is this tab's WASM home (out/cad-runtime), the same root
      // getScadWasmBinary reads dist/openscad-core.wasm from.
      wasm: {
        extensionPath: this.runtimePath,
        convertScadViaWasm: (extensionPath, modelPath, opts) =>
          cadCompute.convertScadViaWasm(extensionPath, modelPath, opts),
      },
    });
  }

  /** The document's B-rep format, or a thrown explanation for a mesh source. */
  private requireBRep(why: string): OcctSourceFormat {
    return requireBRepFormat(this.doc?.route, why);
  }

  /** The document's mesh format, or a thrown explanation for a B-rep source. */
  private requireMesh(why: string): MeshParseFormat {
    return requireMeshFormat(this.doc?.route, why);
  }

  /**
   * The mesh-source gate for an operation the kernel needs triangles for
   * (cad 3.16.0). Since cad 4.2 the five scene formats (Collada/AMF/USD/VRML/
   * FBX) have host-side Three.js loaders and are comparable; only `.3mf`
   * remains display-only — the host has no triangle parser for it, so the
   * provider refuses it *by name* through cad's own `displayOnlyMeshMessage`
   * builder (one accurate sentence saying to export to STL/OBJ/PLY/glTF first)
   * instead of the generic "requires an STL/OBJ/PLY/glTF source". `what` is
   * the operation, in the provider's own phrasing; `fallback` is the message
   * for every other non-three route.
   */
  private requireComparableMesh(what: string, fallback: string): MeshParseFormat {
    return requireComparableMeshFormat(this.doc?.route && this.panelMesh().route, what, fallback);
  }

  /** A drawing's source bytes: the file (OCCT reads it), or the 3MF boundary. */
  private async drawingSource(modelPath: string, route: FileRoute, warnings: string[]) {
    return route.format === "3mf" ? { bytes: await this.panelMesh().read(), format: "stl" as const } : this.readOcctSource(modelPath, route.format, warnings);
  }
  /** The open document as the triangle panels read it (3MF through meshio++). */
  private panelMesh() { return panelSource(this.doc!.route!, this.doc!.path, (file) => fs.readFile(file), cadCompute.convertToStlBoundary); }

  /**
   * A `.gltf` references its vertex data from sibling `.bin` files, so those
   * have to be read and handed alongside the document's own bytes (the
   * provider's `resolveGltfBuffersFor`). Returns undefined for every other
   * format, and skips a buffer that cannot be read — the parser reports the
   * gap far better than a failed open would.
   *
   * cad 3.14.0: a Draco/meshopt-compressed file additionally gets its decoded
   * geometry via the kernel worker (WASM decoders never run here) into the
   * reserved `decoded:` entries the synchronous parser consumes.
   */
  private async gltfBuffers(
    format: MeshParseFormat,
    bytes: Uint8Array
  ): Promise<GltfExternalBuffers | undefined> {
    if (!this.doc || format !== "gltf") return undefined;
    const dir = path.dirname(this.doc.path);
    return resolveExternalBuffers(
      bytes,
      async (relative) => {
        try {
          return new Uint8Array(await fs.readFile(path.join(dir, relative)));
        } catch {
          return undefined;
        }
      },
      (raw, external) => cadCompute.decodeGltfGeometry(this.runtimePath, raw, external)
    );
  }

  private async handleBRep(
    modelPath: string,
    format: Extract<CadFormat, "step" | "iges" | "brep" | "csg" | "scad" | "fcstd" | "xao">,
    ops: EditOp[],
    autoFit = true
  ): Promise<HandleBRepFacts | undefined> {
    const epoch = this.epoch;
    return runHandleBRep({
      readOcctSource: (warnings) => this.readOcctSource(modelPath, format, warnings),
      loadBRep: (bytes, fmt, runOps) =>
        cadCompute.loadBRepCachedInWorker(
          this.sessionId,
          this.runtimePath,
          bytes,
          fmt as OcctSourceFormat,
          runOps,
          // Read the quality fresh on every load (cheap) rather than caching
          // it at open time — a Settings change should take effect on the
          // next edit, matching the provider's own "always re-read" rule.
          tessellationParamsFor(normalizeTessellationQuality(
            stateStore.get(CAD_DEFAULT_KEYS.tessellationQuality, DEFAULT_TESSELLATION_QUALITY)
          )),
          // cad 3.14.0's deferred STEP assembly read crashes the kernel
          // (SIGSEGV) on the reload after a second File > Save, so the read
          // is synchronous until that is fixed upstream. The
          // `assemblyPending` upgrade stays wired and dormant while false.
          {
            deferAssemblyTree: false,
            detailEdgeAreaRatio: normalizeDetailEdgeAreaRatio(stateStore.get(CAD_DEFAULT_KEYS.detailEdgeAreaRatio)),
          }
        ),
      bakedThrough: () => this.currentBakedThrough,
      bakedPrefixKinds: () => this.currentEdits.slice(0, this.currentBakedThrough).map((o) => o.op),
      rememberOpOutcomes: (outcomes) => { this.lastOpOutcomes = outcomes; },
      resolveAssemblyTree: () => cadCompute.resolveAssemblyTreeForDocument(this.sessionId, this.runtimePath),
      stepColourGate: () => ({
        readEnabled: STEP_COLOUR_READ,
        wanted: stateStore.get<boolean>(CAD_DEFAULT_KEYS.showStepColors, true) !== false,
        bakedThisSession: this.bakedThisSession,
      }),
      readStepFaceColours: (bytes) => cadCompute.readStepFaceColours(this.runtimePath, bytes),
      readStepPmiFacts: (bytes) => cadCompute.readStepPmiFacts(this.runtimePath, bytes),
      partsSidecarEmpty: async () => (await readParts(modelPath)).length === 0,
      readStepLayerFacts: (bytes) => cadCompute.readStepLayerFacts(this.runtimePath, bytes),
      isCurrent: () => epoch === this.epoch,
      post: (message) => this.post(message),
    }, { format, ops, autoFit });
  }

  /**
   * meshio++-only formats (VTK/VTU/MED/CGNS/Exodus/XDMF/MDPA) — converts the
   * raw file to an STL boundary surface and posts it as `loadMeshBytes`, so
   * the webview treats it exactly like a native `.stl` open (port of
   * provider.handleMeshio).
   *
   * Owns the parts round trip for this route: when the sidecar is still empty,
   * regions correlated onto the boundary auto-create one Part each, persisted
   * immediately so a reopen needn't recompute the correlation. The
   * per-triangle `regionAssignment` rides along on EVERY open where the
   * correlation succeeded — the webview needs it each time to reproduce the
   * same region-aware facet split those ids were computed against. Returns the
   * parts actually in effect so the caller can keep `currentParts` in sync.
   */
  private async handleMeshio(modelPath: string, format: CadFormat): Promise<Part[]> {
    const epoch = this.epoch;
    return runHandleMeshio({
      readSourceFile: () => fs.readFile(modelPath),
      convertBoundary: (bytes, fmt) => cadCompute.convertToStlBoundaryWithRegions(bytes, fmt),
      readMetadata: (bytes, fmt) => cadCompute.readMeshioMetadata(bytes, fmt),
      readProvenance: (bytes, fmt) => cadCompute.readMeshioProvenance(bytes, fmt),
      readExistingParts: () => readParts(modelPath),
      buildParts: (stlBytes, regions) => cadCompute.buildPartsFromMeshioRegions(stlBytes, regions),
      writeParts: (parts) => writeParts(modelPath, parts),
      isCurrent: () => epoch === this.epoch,
      post: (message) => this.post(message),
    }, { format });
  }

  /**
   * Loads the parts sidecar (if any), sends it, and returns it so the caller
   * can keep `currentParts` in sync — without that, a Save right after load
   * flushes a stale `[]` over the sidecar.
   */
  private async sendParts(): Promise<PartsFile> {
    if (!this.doc) return emptyPartsFile();
    try {
      const stored = await readPartsFile(this.doc.path), { parts, poses, joints } = stored;
      this.post({ type: "parts", parts });
      this.post({ type: "namedPoses", poses });
      this.post({ type: "joints", joints });
      return stored;
    } catch {
      this.post({ type: "parts", parts: [] });
      this.post({ type: "namedPoses", poses: [] });
      this.post({ type: "joints", joints: [] });
      return emptyPartsFile();
    }
  }

  /** Design rules and exploded views of the open document (provider's rulesHost and assemblyHost). */
  private openRules(stored: PartsFile): void {
    const doc = this.doc, epoch = this.epoch;
    if (!doc) return;
    [this.rules, this.assembly] = openStored({
      brep: doc.route?.strategy === "occt",
      state: () => ({ ops: this.currentEdits, variables: this.currentVariables, config: this.configState(), bakedThrough: this.currentBakedThrough, planes: this.currentPlanes, parts: this.currentParts }),
      read: () => this.readOcctSource(doc.path, doc.route!.format, []),
      kernel: cadCompute, runtimePath: this.runtimePath,
      save: () => this.saveParts(doc.path),
      progress: () => progressToast("Analysing tolerances…", true),
      post: (message) => { if (epoch === this.epoch) this.post(message); },
    }, stored);
  }

  private async sendMeshOptions(): Promise<void> {
    if (!this.doc) return;
    // cad 3.33.0 (provider.sendMeshOptions): fields the stored sidecar predates
    // are reported as status lines, not silently defaulted.
    const { options, legacyNotes } = await readMeshOptionsWithNotes(this.doc.path);
    this.currentMeshOptions = options;
    this.post({ type: "meshingOptions", options });
    for (const note of legacyNotes) this.post({ type: "status", text: `Mesh options: ${note}` });
  }

  /** Posts the merged frame-profile table for the current document (cad 4.5.0). */
  private async sendFrameProfiles(): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    await sendFrameProfilesTo(stateStore.get<unknown>(CAD_DEFAULT_KEYS.frameProfileLibraryPaths, []), doc.path, (m) => {
      if (this.doc?.path === doc.path) this.post(m);
    });
  }

  displayAxis: "y" | "z" = "y";
  refreshMaterials(): void {
    this.post({ type: "projectMaterials", presets: this.hooks.projectMaterials?.() ?? [] });
  }

  /**
   * The cross-document viewer defaults (provider.sendViewerDefaults). The
   * extension reads them from `cadPreview.*` settings; KKSS has no vscode
   * configuration, so they come from `stateStore` under the CAD_DEFAULT_KEYS
   * below — written by Settings ▸ CAD Viewer (app/main/menu.ts) and clamped by
   * the submodule's own `normalizeViewerDefaults`. They are only ever *initial*
   * state: a per-document sidecar value or a runtime toggle still wins.
   */
  private sendViewerDefaults(): void {
    this.displayAxis = stateStore.get(CAD_DEFAULT_KEYS.upAxis) === "z" ? "z" : "y";
    this.post({
      type: "viewerDefaults",
      uiLocale: currentLocale(),
      ...normalizeViewerDefaults({
        background: stateStore.get(CAD_DEFAULT_KEYS.background),
        meshSizePreset: stateStore.get(CAD_DEFAULT_KEYS.meshSizePreset),
        showGridAndAxes: stateStore.get(CAD_DEFAULT_KEYS.showGridAndAxes),
        upAxis: this.displayAxis,
        singleKeyCommands: stateStore.get(CAD_DEFAULT_KEYS.singleKeyCommands),
        navigationPreset: stateStore.get(CAD_DEFAULT_KEYS.navigationPreset),
        ribbon: stateStore.get(CAD_DEFAULT_KEYS.ribbon) ?? true,
        ribbonCommands: stateStore.get(CAD_DEFAULT_KEYS.ribbonCommands),
        // cad 3.44.0: the Browser's Document group shows the tessellation
        // quality and re-reads it from `viewerDefaults` on every geometry post.
        tessellationQuality: stateStore.get(CAD_DEFAULT_KEYS.tessellationQuality),
        keymap: stateStore.get(CAD_DEFAULT_KEYS.keymap),
      }),
    });
  }

  /**
   * See provider.resolveMeshInput — B-rep re-exports to STEP so edits are
   * baked. `unit` defaults to "mm": interactive Generate always meshes at the
   * native unit (its overlay is display-only), only the FE Mesh panel's Export
   * passes a real one.
   */
  private async resolveMeshInput(
    stl: string | undefined,
    unit: DisplayUnit = "mm"
  ): Promise<MeshGenerationInput | undefined> {
    const doc = this.doc!;
    if (doc.route && doc.route.strategy === "occt") {
      // Conversion chatter is deliberately dropped here rather than
      // status-posted: the document's own load path already surfaced the
      // identical warnings on open and re-surfaces them on every edit reload,
      // so repeating them on every meshing call would be spam for a condition
      // that has not changed. A missing binary still throws and reaches the
      // caller's catch, exactly like any other load failure.
      const src = await this.readOcctSource(doc.path, doc.route.format, []);
      const sourceBytes = src.bytes;
      // labelStepUnit: false — Gmsh's STEP importer reinterprets a correctly
      // labelled header and would undo this scale entirely. The intermediate
      // file is meshing input only, so it stays labelled "mm" while its
      // geometry is genuinely scaled (see exportBRep's doc comment).
      const stepBytes = await cadCompute.exportBRep(
        this.runtimePath,
        sourceBytes,
        src.format as OcctSourceFormat,
        "step",
        replayTail(this.effectiveEdits(), this.currentBakedThrough),
        unit,
        false
      );
      return { kind: "brep", stepBytes };
    }
    if (!doc.route) return undefined;
    const warnings: string[] = [];
    const input = await resolveCadMeshInput(doc.path, doc.route,
      replayTail(this.effectiveEdits(), this.currentBakedThrough), stl, unit, cadCompute, warnings);
    for (const text of warnings) this.post({ type: "status", text });
    return input;
  }

  /**
   * See provider.resolveMeshPartsAndOptions. The unit rescale runs LAST, after
   * the STL single-part size override, so that override's raw-mm value is
   * carried into the target unit's space too.
   */
  private async resolveMeshPartsAndOptions(
    input: MeshGenerationInput,
    options: MeshOptions,
    unit: DisplayUnit = "mm"
  ): Promise<{ parts: Part[]; options: MeshOptions }> {
    const rawParts = await readParts(this.doc!.path);
    const { parts, options: sized } =
      input.kind === "brep"
        ? { parts: rawParts, options }
        : { parts: [], options: applyStlPartSizeOverride(options, rawParts) };
    const factor = unitScaleFactor(unit);
    return { parts: scalePartsMeshSizeForUnit(parts, factor), options: scaleMeshOptionsForUnit(sized, factor) };
  }

  /** Port of provider.handleExport (quick-pick + save dialog + write). */
  private async handleExport(modelPath: string, route: FileRoute): Promise<void> {
    await runExportModel({
      pickTarget: async () => {
        const choices = exportTargetChoices(route);
        if (choices.length === 0) return undefined;
        return (await showQuickPick(choices, { placeHolder: "Export model as…" })) ?? undefined;
      },
      pickUnitFor: async (format) =>
        UNIT_CONVERTIBLE_FORMATS.has(format) ? this.pickExportUnit() : "mm",
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(modelPath, ext, filterLabel, getBytes),
      readOcctSource: (warnings) => this.readOcctSource(modelPath, route.format, warnings),
      tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
      exportBRep: (bytes, srcFormat, targetFormat, ops, unit) =>
        cadCompute.exportBRep(this.runtimePath, bytes, srcFormat as OcctSourceFormat, targetFormat, ops, unit, true, this.currentParts),
      requestMeshFromView: async (format, unit) => {
        const requestId = this.pendingExports.nextId();
        const reply = this.pendingExports.await<{ data: string; binary: boolean }>(requestId, null, "");
        this.post({ type: "exportMesh", requestId, format, unit });
        return reply;
      },
      postStatus: (text) => this.post({ type: "status", text }),
    }, { modelPath, route });
  }

  /**
   * The export-unit step (provider.pickExportUnit) — a real geometric scale on
   * the exported file, distinct from the webview's display-unit selector.
   * Defaults to "mm" both as the first item and on Escape: declining this
   * optional step must never cancel the export, unlike declining the format.
   */
  private async pickExportUnit(): Promise<DisplayUnit> {
    const picked = await showQuickPick(
      exportUnitChoices().map((choice) => ({ label: choice.label, unit: choice.unit })),
      { placeHolder: "Export unit…" }
    );
    return picked?.unit ?? "mm";
  }

  /**
   * File ▸ New Blank Model… (provider.newBlankModelDialog, cad 1.10.0) —
   * creates an empty B-rep document and opens it, so the Edits panel's creation
   * vocabulary (primitives, 2D sketch profiles, bottom-up wireframe modeling,
   * booleans, fillets, patterns) can be used from scratch rather than only on
   * top of an existing model.
   *
   * The source file is an EMPTY COMPOUND and stays that way: everything the
   * user authors lives in the replayable `<file>.brep.edits.json` op-list,
   * exactly as it does for an edited STEP, so the read-only-CAD invariant is
   * untouched. `.brep` rather than `.step` because BREP is OCCT's own
   * serialization and carries no unit header to declare for geometry that isn't
   * there yet.
   *
   * Session-free, like `loadPreprocessDialog`: it creates a document rather
   * than acting on one, so it must work with no CAD tab focused. The new file
   * goes through `hooks.onOpenRequest` — index.ts opens it into a tab the same
   * way the Open dialog does.
   */
  private async newBlankModelDialog(): Promise<void> {
    await runNewBlankModel({
      showSaveDialog: async (defaultPath) =>
        (await showSaveDialog({ defaultPath, filters: [{ name: "CAD (B-rep)", extensions: ["brep"] }] })) ?? undefined,
      defaultPath: () => blankModelDefaultPath(this.doc ? path.dirname(this.doc.path) : undefined, projectRoot.effective()),
      exists: (file) => fs.stat(file).then(() => true).catch(() => false),
      buildEmpty: async () => (await cadCompute.buildPrimitivesFile(this.runtimePath, [], "brep", "mm")).bytes,
      writeFile: (file, bytes) => fs.writeFile(file, bytes),
      allowRootDir: (dir) => allowRoot(dir),
      onOpenRequest: (pathToOpen) => this.hooks.onOpenRequest(pathToOpen),
      postStatus: (text) => this.post({ type: "status", text }),
      postError: (message) => this.post({ type: "error", message }),
    });
  }

  /**
   * Re-resolves any stored `Part.selector` against the current model and
   * persists the result (provider's on-open half of cad 1.9.0's selector
   * synthesis). A part whose query still hits gets exact ids back; one whose
   * producing op changed kind freezes on its cached ids with a status line,
   * rather than silently resolving against the wrong op.
   *
   * Gated to documents that actually carry a selector, which is every sidecar
   * written before 1.9.0 — for those this costs nothing at all.
   */
  private async healPartSelectors(): Promise<void> {
    const doc = this.doc;
    if (!doc?.route || doc.route.strategy !== "occt") return;
    if (!this.currentParts.some((p) => p.selector !== undefined)) return;
    const epoch = this.epoch;
    await runHealPartSelectors({
      readOcctSource: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
      tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
      resolveSelectors: (bytes, format, ops, parts) =>
        cadCompute.resolvePartSelectors(this.runtimePath, bytes, format as OcctSourceFormat, ops, parts),
      currentParts: () => this.currentParts,
      applyHealedParts: async (parts) => {
        this.currentParts = parts;
        await this.saveParts(doc.path, parts);
        this.post({ type: "parts", parts });
      },
      isCurrent: () => epoch === this.epoch,
      postStatus: (text) => this.post({ type: "status", text }),
      postError: (message) => this.post({ type: "error", message }),
    });
  }

  /**
   * File ▸ Save Preprocess… (provider.handleSavePreprocess): bundles the CAD
   * source plus whichever sidecars exist into one `.zip`. Callers must flush
   * the debounced sidecar writes first, so the archive reflects what is on
   * screen rather than a stale on-disk state.
   */
  private async handleSavePreprocess(modelPath: string): Promise<void> {
    await runSavePreprocess({
      showSaveDialog: async (defaultPath) =>
        (await showSaveDialog({ defaultPath, filters: [{ name: "Preprocess Archive", extensions: ["zip"] }] })) ?? undefined,
      readSource: () => fs.readFile(modelPath),
      readOptionalSidecar: (key) => fs.readFile(`${modelPath}${CAD_SIDECAR[key]}`, "utf8").catch(() => undefined),
      writeFile: (file, bytes) => fs.writeFile(file, bytes),
      postStatus: (text) => this.post({ type: "status", text }),
      postError: (message) => this.post({ type: "error", message }),
    }, { modelPath });
  }

  /**
   * File ▸ Load Preprocess… (provider.loadPreprocessDialog): restores a `.zip`
   * next to a chosen destination and opens it. Works with no document open,
   * which is why it is a plain method rather than a message-loop branch only.
   *
   * The destination extension is checked against the archive's own source
   * format — the save dialog's filter is advisory on some platforms, and
   * restoring a STEP archive to `restored.stl` used to succeed silently.
   */
  private async loadPreprocessDialog(): Promise<void> {
    await runLoadPreprocess({
      pickArchive: async () => {
        const picked = await showOpenDialog({
          openLabel: "Load Preprocess Archive",
          filters: [{ name: "Preprocess Archive", extensions: ["zip"] }],
        });
        return picked?.[0];
      },
      readFile: (file) => fs.readFile(file),
      showSaveDialog: async ({ defaultPath, extension }) =>
        (await showSaveDialog({ defaultPath, filters: [{ name: "CAD / Mesh", extensions: [extension] }] })) ?? undefined,
      writeSource: (destPath, bytes) => fs.writeFile(destPath, bytes),
      allowRootDir: (dir) => allowRoot(dir),
      writePartsSidecar: (destPath, text) => writeParts(destPath, parsePartsJson(text)),
      writeLayersSidecar: async (destPath, text) => {
        const parsedLayers = parseLayersFile(text);
        await writeLayers(destPath, parsedLayers.layers, parsedLayers.nextId);
      },
      writeAnnotationsSidecar: (destPath, text) => writeAnnotations(destPath, parseAnnotationsJson(text)),
      writeEditsSidecar: async (destPath, text) => {
        const parsed = parseEditsJson(text);
        await writeEdits(destPath, parsed.ops, parsed.variables, parsed.bakedThrough, {
          configurations: parsed.configurations,
          activeConfiguration: parsed.activeConfiguration,
        }, parsed.sketchConstraints);
      },
      writeMeshOptionsSidecar: async (destPath, text) => {
        const options = parseMeshJson(text);
        await writeMeshOptions(destPath, options);
        await writeGeoScript(destPath, options);
      },
      writeScadOverridesSidecar: (destPath, text) => writeScadOverrides(destPath, parseScadOverridesJson(text)),
      onOpenRequest: (pathToOpen) => this.hooks.onOpenRequest(pathToOpen),
      postError: (message) => this.post({ type: "error", message }),
    });
  }

  /**
   * Saves the current 3D view as a PNG (provider.handleScreenshot) — the same
   * `pending` round trip handleExport's mesh branch uses, minus the format
   * quick-pick.
   */
  private async handleScreenshot(modelPath: string): Promise<void> {
    await this.promptSaveAndWrite(modelPath, "png", "PNG Image", async () => {
      const requestId = this.pendingExports.nextId();
      const reply = this.pendingExports.await<{ data: string; binary: boolean }>(requestId, null, "");
      this.post({ type: "screenshotRequest", requestId });
      const result = await reply;
      return Buffer.from(result.data, "base64");
    });
  }

  /**
   * Port of provider.promptSaveAndWrite. Returns the written path on success,
   * or undefined when the user cancels the dialog or the write fails.
   */
  /**
   * Layer-filter pick for drawing exports (provider.pickLayersFilter, cad
   * f53c7ed). `undefined` = draw everything (no filter); `null` = refused —
   * the caller returns without exporting. Mesh sources refuse an explicit
   * filter choice; B-rep sources resolve names through `resolveLayerDrawFilter`.
   */
  private async pickLayersFilter(route: FileRoute): Promise<LayerDrawSubset[] | undefined | null> {
    const full = layersWithDefault(this.currentLayers);
    if (layerFilterOmitted(full)) return undefined;
    const picked = await showQuickPick(layerFilterChoices(full), { placeHolder: "Drawing layers…" });
    if (!picked || picked.pick === "all") return undefined;
    const names = layerFilterNames(picked.pick, full);
    if (route.strategy !== "occt") {
      this.post({ type: "error", message: LAYER_FILTER_BREP_ONLY_MESSAGE });
      return null;
    }
    const { subsets, warnings } = resolveLayerDrawFilter(full, names);
    for (const w of warnings) this.post({ type: "status", text: w });
    if (subsets.length === 0) {
      this.post({ type: "error", message: LAYER_FILTER_EMPTY_MESSAGE });
      return null;
    }
    return subsets;
  }
  /**
   * File ▾ ▸ Export Silhouette SVG/DXF… and Export Technical Drawing…
   * (provider.handleExportSvg). The drawing variant shares this whole
   * view/unit/save flow deliberately — the only difference is that the
   * pipeline solves hidden-line removal rather than tracing an outline.
   */
  private async handleExportSilhouette(format: "svg" | "dxf", hiddenLines: boolean): Promise<void> {
    const doc = this.doc;
    if (!doc?.route) return;
    await runExportSilhouette({
      pickView: async () =>
        (await showQuickPick(silhouetteViewChoices(this.currentViewState), { placeHolder: "Silhouette view…" })) ?? undefined,
      pickLayersFilter: (route) => this.pickLayersFilter(route),
      pickUnit: () => this.pickExportUnit(),
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(doc.path, ext, filterLabel, getBytes),
      readOcctSource: (warnings) => this.drawingSource(doc.path, doc.route!, warnings),
      tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
      gltfBuffers: (bytes) => this.gltfBuffers("gltf", bytes),
      exportSilhouette: (source, options) =>
        cadCompute.exportSvgSilhouette(this.runtimePath, source, options),
      annotations: () => this.currentAnnotations,
      postStatus: (text) => this.post({ type: "status", text }),
      postError: (message) => this.post({ type: "error", message }),
    }, { docPath: doc.path, route: this.panelMesh().route, format, hiddenLines });
  }

  /** File ▸ Export Drawing Sheet… (provider.handleExportSheet): cad's own settings form. */
  private async handleExportSheet(modelPath: string, route: FileRoute): Promise<void> {
    await exportSheet({
      askSettings: showDrawingSheetForm,
      pickPatFile: async () => (await showOpenDialog({ filters: [{ name: "Hatch patterns", extensions: ["pat", "PAT"] }] }))?.[0],
      askTemplateName: () => showInputBox({ prompt: "Template name", placeHolder: "e.g. company-a3" }),
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(modelPath, ext, filterLabel, getBytes),
      readOcctSource: (warnings) => this.drawingSource(modelPath, route, warnings),
      tailOps: () => replayTail(this.effectiveEdits(), this.currentBakedThrough),
      gltfBuffers: (bytes) => this.gltfBuffers("gltf", bytes),
      exportDrawingSheet: (source, options) => cadCompute.exportDrawingSheet(this.runtimePath, source, options),
      post: (message) => this.post(message),
    }, {
      modelPath, route: this.panelMesh().route, runtimePath: this.runtimePath, parts: this.currentParts, explodedViews: this.assembly?.views ?? [], layers: this.currentLayers, annotations: this.currentAnnotations,
      selectedFaces: selectedFaces(this.selection),
    });
  }

  /** Mesh Health ▸ Promote to B-rep (provider.handlePromoteToBrep). */
  private async handlePromoteToBrep(mergeFacets = false): Promise<void> {
    const doc = this.doc;
    if (!doc?.route) return;
    const mesh = this.panelMesh();
    await runPromoteToBrep({
      pickFormat: async () => (await showQuickPick(promoteFormatChoices(), { placeHolder: "Promote to B-rep as…" })) ?? undefined,
      pickUnit: () => this.pickExportUnit(),
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(doc.path, ext, filterLabel, getBytes),
      readSource: mesh.read,
      gltfBuffers: (bytes) => this.gltfBuffers(mesh.route.format as MeshParseFormat, bytes),
      promote: (bytes, sourceFormat, targetFormat, unit, external, options) =>
        cadCompute.promoteMeshToBrep(
          this.runtimePath, bytes, sourceFormat, targetFormat, unit, external,
          ...(options ? [options] : []),
        ),
      postError: (message) => this.post({ type: "error", message }),
    }, { route: mesh.route, mergeFacets });
  }

  /**
   * Mesh Health ▸ Repair (robust) (provider.handleRepairMesh). Writes a NEW
   * watertight STL by tetrahedralizing with fTetWild and taking the volume
   * mesh's own boundary — watertight by construction however broken the input
   * was. The user reviews the result and re-runs Check Healability themselves;
   * chaining it automatically is deliberately not done.
   */
  private async handleRepairMesh(): Promise<void> {
    const doc = this.doc;
    if (!doc?.route) return;
    const mesh = this.panelMesh();
    await runRepairMesh({
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(doc.path, ext, filterLabel, getBytes),
      readSource: mesh.read,
      gltfBuffers: (bytes) => this.gltfBuffers(mesh.route.format as MeshParseFormat, bytes),
      repair: (bytes, format, external) => cadCompute.repairMesh(this.runtimePath, bytes, format, external),
      postError: (message) => this.post({ type: "error", message }),
    }, { route: mesh.route });
  }

  /**
   * B-rep Health panel's **Rebuild valid solid…** button (cad 4.3.0):
   * one-shot export of the edited B-rep as a NEW valid STEP via fine skin →
   * fTetWild → meshio++ fitCad. The source is never overwritten, and the
   * final message carries fitCad's own validity/deviation facts.
   */
  private async handleRebuildBrep(): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    await rebuildBrep(doc.path, {
      brep: doc.route?.strategy === "occt", post: (message) => this.post(message),
      pickPath: (defaultPath) => showSaveDialog({ defaultPath, filters: [{ name: "STEP", extensions: ["step"] }] }),
      read: (warnings) => this.readOcctSource(doc.path, doc.route!.format, warnings),
      rebuild: (bytes, format) => cadCompute.rebuildBrepFromSurface(this.runtimePath, bytes, format, replayTail(this.effectiveEdits(), this.currentBakedThrough), {}),
    });
  }

  /**
   * Surface Tools panel (cad 3.32.0, meshio++ 17.23): `project_to_cad` and
   * `grow_prism_layers` over the OPEN document's STEP/IGES source, ported
   * message-for-message from provider.handleSurfaceTool. The host owns the
   * dialogs (project: the mesh to snap, then a save path; prism: a save path);
   * the compute worker does the work on raw bytes, so pending edits are NOT
   * baked (the panel says so). Neither the CAD source nor the picked mesh is
   * ever written. Replies `surfaceToolResult` or `surfaceToolError`.
   */
  private async handleSurfaceTool(
    modelPath: string,
    route: FileRoute,
    msg: Extract<WebviewToHost, { type: "surfaceToolRequest" }>
  ): Promise<void> {
    const epoch = this.epoch;
    await runSurfaceTool({
      readFile: (file) => fs.readFile(file),
      pickMeshFile: async () => {
        const picked = await showOpenDialog({
          openLabel: "Project this mesh",
          title: "Mesh to snap onto this model (must carry cad:face — a mesh_cad_surface .msh / .vtk / .vtu)",
          filters: [{ name: "Surface mesh", extensions: ["msh", "vtk", "vtu"] }],
          defaultPath: path.dirname(modelPath),
        });
        return picked?.[0];
      },
      showSaveDialog: async ({ defaultPath, filterName, extensions }) =>
        (await showSaveDialog({ defaultPath, filters: [{ name: filterName, extensions }] })) ?? undefined,
      projectMeshToCad: (meshBytes, meshFormat, cadBytes, cadFormat, ext, options) =>
        cadCompute.projectMeshToCad(meshBytes, meshFormat, cadBytes, cadFormat, ext, options),
      growPrismLayers: (source, ext, options) => cadCompute.growPrismLayersModel(source, ext, options),
      writeFile: (file, bytes) => fs.writeFile(file, bytes),
      isCurrent: () => epoch === this.epoch,
      post: (message) => this.post(message),
    }, {
      requestId: msg.requestId, tool: msg.tool, modelPath, route,
      maxDistance: msg.tool === "projectToCad" ? msg.maxDistance : undefined,
      targetSize: msg.tool === "prismLayers" ? msg.targetSize : undefined,
      firstHeight: msg.tool === "prismLayers" ? msg.firstHeight : undefined,
      numLayers: msg.tool === "prismLayers" ? msg.numLayers : undefined,
      growth: msg.tool === "prismLayers" ? msg.growth : undefined,
      reverse: msg.tool === "prismLayers" ? msg.reverse : undefined,
    });
  }

  /**
   * cad 3.19.0's Fit to CAD (meshio++'s `fitCad`) — the *analytic* counterpart
   * of `handlePromoteToBrep`: promotion SEWS the triangles into a B-rep, this
   * REPLACES them with exact faces (planes/spheres/cylinders/cones/tori,
   * fillets, freeform B-splines where nothing else fits). The same gate, plus a
   * closed, consistently wound skin (upstream's error names the open edges).
   * Always a STEP in the mesh's own coordinates, so there is nothing to choose.
   * The final message carries the fit's report: an invalid solid is still
   * written and must be stated as such (provider.handleFitMeshToCad).
   */
  private async handleFitMeshToCad(): Promise<void> {
    const doc = this.doc;
    if (!doc?.route) return;
    const mesh = this.panelMesh();
    await runFitMeshToCad({
      pickLevel: async () => {
        const picked = await showQuickPick(fitLevelChoices(), { title: "Fit to CAD", placeHolder: "How should the surface patches be fitted?" });
        return fitLevelByLabel(picked?.label);
      },
      showSaveDialog: async (defaultPath) =>
        (await showSaveDialog({ defaultPath, filters: [{ name: "STEP", extensions: ["step"] }] })) ?? undefined,
      readSource: mesh.read,
      gltfBuffers: (bytes) => this.gltfBuffers(mesh.route.format as MeshParseFormat, bytes),
      fit: (bytes, format, options, external) => cadCompute.fitMeshToCad(bytes, format, options, external),
      writeFile: (file, bytes) => fs.writeFile(file, bytes),
      post: (message) => this.post(message),
      postError: (message) => this.post({ type: "error", message }),
    }, { route: mesh.route, docPath: doc.path });
  }

  /**
   * Primitives panel (Tier 2 "Primitive-recognition panel") — the interactive
   * half of `cad__decompose_to_primitives`. A ONE-SHOT EXPORT (recognize each
   * solid, emit parametric creation ops, write them as a brand-new
   * STEP/IGES/BREP file the user opens separately), not an in-place
   * reclassification of this document — the same export model
   * `handlePromoteToBrep` follows. Emission is computed fresh here rather
   * than trusting a client snapshot. A document with zero recognized solids
   * posts an explanatory error rather than writing an empty file.
   */
  private async handleDecomposeExport(modelPath: string, route: FileRoute): Promise<void> {
    await runDecomposeExport({
      pickFormat: async () => (await showQuickPick(promoteFormatChoices(), { placeHolder: "Export recognized primitives as…" })) ?? undefined,
      pickUnit: () => this.pickExportUnit(),
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(modelPath, ext, filterLabel, getBytes),
      recognizeAndEmit: async () => {
        const scadWarnings: string[] = [];
        const src = await this.readOcctSource(modelPath, route.format, scadWarnings);
        for (const w of scadWarnings) this.post({ type: "status", text: w });
        const report = await cadCompute.recognizePrimitives(
          this.runtimePath, src.bytes, src.format as OcctSourceFormat,
          replayTail(this.effectiveEdits(), this.currentBakedThrough)
        );
        return emitPrimitiveOps(report, { existingVariableNames: this.currentVariables.map((v) => v.name) });
      },
      buildPrimitivesFile: (ops, format, unit) => cadCompute.buildPrimitivesFile(this.runtimePath, ops, format, unit),
      postStatus: (text) => this.post({ type: "status", text }),
      postError: (message) => this.post({ type: "error", message }),
    }, { route });
  }

  /**
   * Primitives panel, Save-macro variant — the same emission as
   * handleDecomposeExport, saved as a reusable parameterized macro into this
   * document's folder macro library (the same file macroSaveCurrent and the
   * MCP save_parametric_script tool write, so a macro recorded here is
   * directly runnable by an agent and vice versa) instead of a B-rep file.
   * The emitted script is dry-compiled against its own declared defaults
   * before saving, so a broken macro never enters the library silently.
   */
  private async handleDecomposeSaveMacro(modelPath: string, route: FileRoute): Promise<void> {
    try {
      await runDecomposeSaveMacro({
      recognizeAndEmit: async () => {
        const scadWarnings: string[] = [];
        const src = await this.readOcctSource(modelPath, route.format, scadWarnings);
        for (const w of scadWarnings) this.post({ type: "status", text: w });
        const report = await cadCompute.recognizePrimitives(
          this.runtimePath, src.bytes, src.format as OcctSourceFormat,
          replayTail(this.effectiveEdits(), this.currentBakedThrough)
        );
        return emitPrimitiveOps(report, { existingVariableNames: this.currentVariables.map((v) => v.name) });
      },
        promptName: (opsCount, variablesCount) => showInputBox({
          title: "Save primitives as macro",
          prompt: primitiveMacroNamePrompt(opsCount, variablesCount),
          placeHolder: "recognized-primitives",
        }),
        readLibrary: () => readMacros(modelPath),
        writeLibrary: (library) => writeMacros(modelPath, library),
        refresh: () => this.sendMacros(),
        postStatus: (text) => this.post({ type: "status", text }),
        postError: (message) => this.post({ type: "error", message }),
      }, { route });
    } catch (err) {
      this.post({ type: "error", message: (err as Error).message });
    }
  }

  /**
   * Mesh-operations panel (Tier 2 "Mesh-operations panel for meshio
   * sources") — runs one validated meshio++ operation over the current
   * meshio++-imported source and writes the result to a NEW file at a
   * save-dialog-chosen path (the export model, like `mesh__transform_mesh`'s
   * `outputPath` — the source is never modified). Mirrors `handleRepairMesh`'s
   * structure via the shared `promptSaveAndWrite`, but keeps the source's own
   * extension (including the compound `.post.msh`) so the output stays in
   * the same format family the user opened. Returns the per-step report for
   * the `meshioOpsResult` post, or `null` when the save dialog was dismissed
   * (a quiet no-op, never an error). A step that cannot run is reported and
   * skipped by `runMeshioOps` itself, never silent — those warnings surface
   * both in the result post and as status lines.
   */
  private async handleMeshioOps(
    modelPath: string,
    route: FileRoute,
    ops: MeshioOpSpec[]
  ): Promise<{ steps: Array<{ op: string; applied: boolean; detail: string }>; warnings: string[] } | null> {
    return runMeshioOpsSaveFlow({
      promptSaveAndWrite: (ext, filterLabel, getBytes) => this.promptSaveAndWrite(modelPath, ext, filterLabel, getBytes),
      readSource: () => fs.readFile(modelPath),
      runOps: (bytes, format, runOpsList, ext) => cadCompute.runMeshioOps(bytes, format, runOpsList, ext),
      postStatus: (text) => this.post({ type: "status", text }),
    }, { modelPath, route, ops });
  }

  /**
   * MMG remesh's unused-path guard (provider remeshRequest): the output .med
   * AND its Parts sidecar must both be absent — checked before the worker runs
   * and again after, since remeshing can take minutes. A present file is never
   * overwritten; the user picks another name.
   */
  private async assertRemeshTargetsAbsent(savePath: string): Promise<void> {
    for (const target of remeshTargets(savePath)) {
      try {
        await fs.stat(target);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw err;
      }
      throw new Error(remeshAlreadyExistsMessage(target));
    }
  }

  /**
   * Sibling files a meshio++ reader may need (XDMF's .h5, TetGen/Triangle/
   * EnSight/GiD stem siblings) — the node:fs twin of provider
   * resolveMeshioCompanionsFor. Missing siblings read as absent; any other
   * read failure propagates.
   */
  private async resolveMeshioCompanions(
    modelPath: string,
    format: string,
    bytes: Uint8Array
  ): Promise<MeshioCompanion[]> {
    const base = path.basename(modelPath);
    const primaryText = format === "xdmf" ? Buffer.from(bytes).toString("utf8") : undefined;
    const names = meshioCompanionCandidates(base, format, primaryText);
    const dir = path.dirname(modelPath);
    const resolved = await Promise.all(
      names.map(async (name): Promise<MeshioCompanion | undefined> => {
        try {
          return { name, bytes: new Uint8Array(await fs.readFile(path.join(dir, name))) };
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
          throw err;
        }
      })
    );
    return resolved.filter((c): c is MeshioCompanion => c !== undefined);
  }

  private async promptSaveAndWrite(
    modelPath: string,
    ext: string,
    filterLabel: string,
    getBytes: (savePath: string) => Promise<Uint8Array>,
    beforeWrite?: () => void
  ): Promise<string | undefined> {
    const savePath = await showSaveDialog({
      defaultPath: exportDefaultPathOf(modelPath, ext),
      filters: [{ name: filterLabel, extensions: [ext] }],
    });
    if (!savePath) return undefined;
    try {
      const bytes = await getBytes(savePath);
      beforeWrite?.();
      await fs.writeFile(savePath, bytes);
      this.post({ type: "status", text: `Exported to ${savePath}` });
      return savePath;
    } catch (err) {
      this.post({ type: "error", message: `Export failed: ${(err as Error).message}` });
      return undefined;
    }
  }
}
