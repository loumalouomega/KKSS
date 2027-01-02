/**
 * CAD sidecar stores (roadmap item 36, first seam): cadHost's node:fs
 * re-implementations of cad's *Store.ts files, extracted verbatim so they
 * are unit-testable without Electron (the cadSaveInPlace.ts precedent).
 * Every function keeps its tolerant-read contract (missing/unreadable =
 * empty/default) and writes through services/atomicWrite.ts; the purity
 * split lives in cad's own *Sidecar parse/serialize modules, imported
 * unmodified.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { CAD_SIDECAR, MACRO_LIBRARY_NAME, MESH_PRESET_LIBRARY_NAME } from "./services/sidecarSuffixes";
import { writeFileAtomic } from "./services/atomicWrite";
import { emptyPartsFile, parsePartsFile, parsePartsJson, serializePartsFile, type PartsFile } from "../../cad/src/partsSidecar";
import type { DesignRule } from "../../cad/src/designRules";
import type { ExplodedView } from "../../cad/src/explodedViews";
import { readFcstdAnalyses } from "../../cad/src/fcstdFem";
import { readXao } from "../../cad/src/xao";
import type { IntentPart } from "./services/workflows/contracts";
import type { NamedPose } from "../../cad/src/poseTransforms";
import type { Joint } from "../../cad/src/joints";
import { parseLayersFile, serializeLayersJson } from "../../cad/src/layersSidecar";
import { parseEditsJson, serializeEditsJson, type ParsedEdits } from "../../cad/src/editsSidecar";
import { parseAnnotationsJson, serializeAnnotationsJson } from "../../cad/src/annotationsSidecar";
import { parseViewStateJson, serializeViewStateJson } from "../../cad/src/viewStateSidecar";
import { parsePlanesJson, serializePlanesJson } from "../../cad/src/planesSidecar";
import { parseScadOverridesJson, serializeScadOverridesJson } from "../../cad/src/scadOverridesSidecar";
import { parseScriptLibraryJson, serializeScriptLibraryJson, type ScriptLibrary } from "../../cad/src/scriptLibrary";
import { bundledMacrosPath } from "../../cad/src/starterMacros";
import { bundledMeshPresetsPath, parseMeshPresetsJson, serializeMeshPresetsJson, type MeshPresetLibrary } from "../../cad/src/meshPresets";
import { bundledProcessLimitsPath, parseProcessLimits } from "../../cad/src/processLimits";
import { parseMeshJson, parseMeshJsonWithNotes, serializeMeshJson, generateGeoScript } from "../../cad/src/meshOptionsSidecar";
import { DEFAULT_MESH_OPTIONS, type MeshOptions } from "../../cad/src/meshOptions";
import type { EditOp } from "../../cad/src/editOps";
import type { ParamVariable } from "../../cad/src/editVariables";
import type { ConfigurationState } from "../../cad/src/configurations";
import type { SketchConstraint } from "../../cad/src/sketchConstraints";
import type { ScadValue } from "../../cad/src/scadParams";
import type { Annotation, ConstructionPlane, Layer, Part, ViewState } from "../../cad/src/protocol";

// ---- The three cad *Store.ts files, re-implemented on node:fs --------------

export const readPartsFile = async (
  modelPath: string
): Promise<PartsFile> => {
  try {
    return parsePartsFile(await fs.readFile(`${modelPath}${CAD_SIDECAR.parts}`, "utf8"));
  } catch {
    return emptyPartsFile();
  }
};
export const readParts = async (modelPath: string): Promise<Part[]> => {
  try {
    return parsePartsJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.parts}`, "utf8"));
  } catch {
    return [];
  }
};
/** The Parts of a model for the New simulation wizard. A FreeCAD document or XAO file that was never opened here has no sidecar yet, so its own set-up or groups speak for it. */
export const readIntentParts = async (modelPath: string): Promise<Pick<IntentPart, "name" | "role" | "condition">[]> => {
  const parts = await readParts(modelPath);
  if (parts.length === 0 && /\.xao$/i.test(modelPath)) return readXao(new Uint8Array(await fs.readFile(modelPath))).groups.filter((g) => g.elements.length > 0).map((g) => ({ name: g.name }));
  if (parts.length || !/\.fcstd$/i.test(modelPath)) {
    return parts.map((p) => ({ name: p.name, ...(p.role ? { role: p.role } : {}), ...(p.stated ? { condition: { kind: p.stated.kind } } : {}) }));
  }
  return readFcstdAnalyses(new Uint8Array(await fs.readFile(modelPath))).flatMap((a) =>
    a.conditions.flatMap((c) => (c.suppressed ? [] : [{ name: c.name, ...(c.role ? { role: c.role } : {}), condition: { kind: c.kind } }])));
};
/**
 * Writes the sidecar beside the model. What is not given stays as it is on disk
 * (cad's partsStore rule), so a Parts-panel write never drops named poses,
 * checking-only joints, design rules or exploded views.
 */
export const writeParts = async (
  modelPath: string,
  parts: Part[],
  poses?: readonly NamedPose[],
  joints?: readonly Joint[],
  rules?: readonly DesignRule[],
  explodedViews?: readonly ExplodedView[]
): Promise<void> => {
  const existing = poses === undefined || joints === undefined || rules === undefined || explodedViews === undefined ? await readPartsFile(modelPath) : undefined;
  await writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.parts}`,
    serializePartsFile(path.basename(modelPath), parts, poses ?? existing!.poses, joints ?? existing!.joints, rules ?? existing!.rules, explodedViews ?? existing!.explodedViews)
  );
};

// Presentation/drawing layers (cad f53c7ed, roadmap "Layers, distinct from
// Parts") — same node:fs re-implementation shape as readParts/writeParts.
export const readLayers = async (modelPath: string): Promise<{ layers: Layer[]; nextId: number }> => {
  try {
    return parseLayersFile(await fs.readFile(`${modelPath}${CAD_SIDECAR.layers}`, "utf8"));
  } catch {
    return { layers: [], nextId: 0 };
  }
};
export const writeLayers = (modelPath: string, layers: Layer[], nextId: number): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.layers}`,
    serializeLayersJson(path.basename(modelPath), layers, nextId)
  );

export const readEdits = async (modelPath: string): Promise<ParsedEdits> => {
  try {
    return parseEditsJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.edits}`, "utf8"));
  } catch {
    return { ops: [], variables: [], bakedThrough: 0 };
  }
};
/**
 * cad 3.35.0 stores Configurations (design table) in the same sidecar. Omitted
 * `configState` keeps whatever is already on disk — the extension's own
 * `editsStore.writeEdits` rule — so a caller that predates them never drops them.
 * cad 4.0.0's sketch constraints ride the same rule (and the same sidecar).
 */
export const writeEdits = async (
  modelPath: string,
  ops: EditOp[],
  variables: ParamVariable[],
  bakedThrough = 0,
  configState?: Partial<ConfigurationState>,
  sketchConstraints?: readonly SketchConstraint[]
): Promise<void> => {
  if (configState === undefined || sketchConstraints === undefined) {
    const existing = await readEdits(modelPath);
    if (configState === undefined) {
      configState = { configurations: existing.configurations, activeConfiguration: existing.activeConfiguration };
    }
    if (sketchConstraints === undefined) sketchConstraints = existing.sketchConstraints;
  }
  await writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.edits}`,
    serializeEditsJson(path.basename(modelPath), ops, variables, bakedThrough, configState, sketchConstraints)
  );
};

export const readAnnotations = async (modelPath: string): Promise<Annotation[]> => {
  try {
    return parseAnnotationsJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.annotations}`, "utf8"));
  } catch {
    return [];
  }
};
export const writeAnnotations = (modelPath: string, annotations: Annotation[]): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.annotations}`,
    serializeAnnotationsJson(path.basename(modelPath), annotations)
  );

export const readViewState = async (modelPath: string): Promise<ViewState | null> => {
  try {
    return parseViewStateJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.view}`, "utf8"));
  } catch {
    return null;
  }
};
export const writeViewState = (modelPath: string, view: ViewState): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.view}`,
    serializeViewStateJson(path.basename(modelPath), view)
  );

// cad 1.7.0's named construction planes. Stores resolved point+normal vectors,
// never a face reference, so it is deliberately outside entity rebinding and
// is never renumbered by an op replay.
export const readPlanes = async (modelPath: string): Promise<ConstructionPlane[]> => {
  try {
    return parsePlanesJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.planes}`, "utf8"));
  } catch {
    return [];
  }
};
export const writePlanes = (modelPath: string, planes: ConstructionPlane[]): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.planes}`,
    serializePlanesJson(path.basename(modelPath), planes)
  );

/**
 * cad 3.16.0's OpenSCAD Customizer overrides (scadOverridesStore.ts, the eighth
 * sidecar): the `-D` defines the panel's Apply persists, replayed by
 * `readOcctSource` on every `.scad` conversion. The model file itself is never
 * written. Same node:fs re-implementation shape as the six above — cad's own
 * store is vscode-coupled (`assertNotDirty` guards the interactive save path,
 * which has no counterpart here).
 */
export const readScadOverrides = async (modelPath: string): Promise<Record<string, ScadValue>> => {
  try {
    return parseScadOverridesJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.scadOverrides}`, "utf8"));
  } catch {
    return {};
  }
};
export const writeScadOverrides = (modelPath: string, overrides: Record<string, ScadValue>): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.scadOverrides}`,
    serializeScadOverridesJson(path.basename(modelPath), overrides)
  );

/**
 * cad 1.7.0's macro library — per folder, not per model, which is why two tabs
 * on models in one directory write the same path. writeFileAtomic serializes
 * them; a bare writeFile would have let them interleave.
 */
export const macroLibraryPath = (modelPath: string): string =>
  path.join(path.dirname(modelPath), MACRO_LIBRARY_NAME);

export const readMacros = async (modelPath: string): Promise<ScriptLibrary> => {
  try {
    return parseScriptLibraryJson(await fs.readFile(macroLibraryPath(modelPath), "utf8"));
  } catch {
    return {};
  }
};
export const writeMacros = (modelPath: string, library: ScriptLibrary): Promise<void> =>
  writeFileAtomic(macroLibraryPath(modelPath), serializeScriptLibraryJson(library));

/** cad 2.3.0's bundled starter macros, shipped read-only beside the runtime
 *  (dist/macros/starter-library.json) and shadow-merged under the folder's
 *  own library — a missing/unreadable file degrades to no starters. */
export const readBundledMacros = async (runtimePath: string): Promise<ScriptLibrary> => {
  try {
    return parseScriptLibraryJson(await fs.readFile(bundledMacrosPath(runtimePath), "utf8"));
  } catch {
    return {};
  }
};

/**
 * cad 2.7.0's meshing-preset library — per folder like the macro library, and
 * the very file the MCP preset tools take as an explicit `libraryPath`, so a
 * preset saved here is appliable by the assistant and vice versa. Missing or
 * unreadable reads as empty; writes go through writeFileAtomic for the same
 * two-tabs-one-folder reason as the macros.
 */
export const meshPresetLibraryPath = (modelPath: string): string =>
  path.join(path.dirname(modelPath), MESH_PRESET_LIBRARY_NAME);

export const readTextOrEmpty = async (file: string): Promise<string> => {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return "";
  }
};
export const readMeshPresets = async (modelPath: string): Promise<MeshPresetLibrary> =>
  parseMeshPresetsJson(await readTextOrEmpty(meshPresetLibraryPath(modelPath)));
export const writeMeshPresets = (modelPath: string, library: MeshPresetLibrary): Promise<void> =>
  writeFileAtomic(meshPresetLibraryPath(modelPath), serializeMeshPresetsJson(library));
/** The bundled starters (dist/mesh-presets/starter-presets.json), read-only. */
export const readBundledMeshPresets = async (runtimePath: string): Promise<MeshPresetLibrary> =>
  parseMeshPresetsJson(await readTextOrEmpty(bundledMeshPresetsPath(runtimePath)));

/** cad 3.18.0's bundled printability process limits and build plates
 *  (dist/process-limits/starter-limits.json), read-only. The panel can always
 *  pass explicit numbers instead, and those win; a missing or broken bundle
 *  degrades to "no starters", never an error (parseProcessLimits itself drops
 *  a bad row rather than the file). */
export const readBundledProcessLimits = async (runtimePath: string) =>
  parseProcessLimits(await readTextOrEmpty(bundledProcessLimitsPath(runtimePath)));

export const readMeshOptionsWithNotes = async (
  modelPath: string
): Promise<{ options: MeshOptions; legacyNotes: string[] }> => {
  try {
    return parseMeshJsonWithNotes(await fs.readFile(`${modelPath}${CAD_SIDECAR.meshOptions}`, "utf8"));
  } catch {
    return { options: DEFAULT_MESH_OPTIONS, legacyNotes: [] };
  }
};

export const readMeshOptions = async (modelPath: string): Promise<MeshOptions> => {
  try {
    return parseMeshJson(await fs.readFile(`${modelPath}${CAD_SIDECAR.meshOptions}`, "utf8"));
  } catch {
    return DEFAULT_MESH_OPTIONS;
  }
};
export const writeMeshOptions = (modelPath: string, options: MeshOptions): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.meshOptions}`,
    serializeMeshJson(path.basename(modelPath), options)
  );
export const writeGeoScript = (modelPath: string, options: MeshOptions): Promise<void> =>
  writeFileAtomic(
    `${modelPath}${CAD_SIDECAR.geoScript}`,
    generateGeoScript(path.basename(modelPath), options)
  );
