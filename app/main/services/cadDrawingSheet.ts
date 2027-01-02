/**
 * File ▸ Export Drawing Sheet… and the two stage-4 answers of cad's provider.ts
 * that read the saved model: the hexahedra check and the beam export. The form,
 * its settings and the sheet options are cad's own; cadHost injects the kernel,
 * the document and the dialogs.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { showDrawingSheetForm } from "../../../cad/src/drawingSheetForm";
import { parsePatFile } from "../../../cad/src/hatchFile";
import { readHatchFile } from "../../../cad/src/hatchFileStore";
import { resolveLayerDrawFilter, type LayerDrawSubset } from "../../../cad/src/layersSidecar";
import { exportFrameMeshTool, type Pipeline } from "../../../cad/src/mcpTools";
import type { CompareSource } from "../../../cad/src/modelDiffHost";
import type { ExplodedView } from "../../../cad/src/explodedViews";
import type { Annotation, HostToWebview, Layer, Part } from "../../../cad/src/protocol";
import type { EditOp } from "../../../cad/src/editOps";
import type { FileRoute } from "../../../cad/src/fileRouter";
import type { GltfExternalBuffers } from "../../../cad/src/gltfParser";
import { needsParts, sheetExportOptions, sheetPartOptions } from "../../../cad/src/sheetParts";
import { resolveSheetSettings, type SheetSettingsInput } from "../../../cad/src/sheetSettings";
import { bundledSheetTemplatesPath, mergeSheetTemplates, parseSheetTemplatesJson, serializeSheetTemplatesJson, USER_SHEET_TEMPLATES_FILE } from "../../../cad/src/sheetTemplates";
import type { DrawingSheetOptions, DrawingSheetResult } from "../../../cad/src/svgSilhouetteHost";
import type { HexReadiness } from "../../../cad/src/hexReadiness";
import { writeFileAtomic } from "./atomicWrite";
import { compareSourceOf, drawingSheetRefusal } from "./cadExportText";
import type { OcctSourceFormat } from "./cadConfigState";
import type { cadCompute } from "../cadComputeClient";
import type { SelectionSummary } from "./selectionSummary";

const textOf = (file: string): Promise<string> => fs.readFile(file, "utf8").catch(() => "");

export interface SheetDeps {
  askSettings: typeof showDrawingSheetForm;
  pickPatFile: () => Promise<string | undefined>;
  askTemplateName: () => Promise<string | undefined>;
  promptSaveAndWrite: (ext: string, filterLabel: string, getBytes: () => Promise<Uint8Array>) => Promise<unknown>;
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  tailOps: () => EditOp[];
  gltfBuffers: (bytes: Uint8Array) => Promise<GltfExternalBuffers | undefined>;
  exportDrawingSheet: (source: CompareSource, options: DrawingSheetOptions) => Promise<DrawingSheetResult>;
  post: (message: HostToWebview) => void;
}

export interface SheetDocument {
  modelPath: string;
  route: FileRoute;
  runtimePath: string;
  parts: Part[];
  explodedViews: readonly ExplodedView[];
  layers: Layer[];
  annotations: Annotation[];
  selectedFaces: string[];
}

/** The selected faces, when the viewer could name all of them. A part of the selection would dimension the wrong holes. */
export function selectedFaces(selection: SelectionSummary | undefined): string[] {
  const faces = (selection?.sample ?? []).map((s) => s.id).filter((id) => id.startsWith("face-"));
  return faces.length === selection?.counts.surface ? faces : [];
}

/** The last settings used, offered again for the next sheet until the app closes. */
let lastSettings: SheetSettingsInput | undefined;

/** Asks for the settings in cad's form and writes the sheet (provider.handleExportSheet). */
export async function exportSheet(deps: SheetDeps, doc: SheetDocument): Promise<void> {
  const status = (text: string): void => deps.post({ type: "status", text });
  const fail = (message: string): void => deps.post({ type: "error", message });
  const refusal = drawingSheetRefusal(doc.route);
  if (refusal) return fail(refusal);
  const name = path.basename(doc.modelPath), brep = doc.route.strategy === "occt";
  const libraryPath = path.join(path.dirname(doc.modelPath), USER_SHEET_TEMPLATES_FILE);
  const input = await deps.askSettings({
    defaultTitle: name,
    initial: lastSettings,
    layers: doc.layers.map((l) => ({ id: l.id, name: l.name })),
    ...(brep && doc.selectedFaces.length > 0 ? { selectedFaces: doc.selectedFaces } : {}),
    ...(brep ? { explodedViews: doc.explodedViews.map((v) => ({ name: v.name, steps: v.steps.length })) } : {}),
    templates: async () => {
      const user = parseSheetTemplatesJson(await textOf(libraryPath));
      const { merged } = mergeSheetTemplates(parseSheetTemplatesJson(await textOf(bundledSheetTemplatesPath(doc.runtimePath))), user);
      return Object.values(merged).map((t) => ({ ...t, readOnly: !(t.name in user) }));
    },
    pickHatchFile: async () => {
      const file = await deps.pickPatFile();
      if (!file) return undefined;
      const { patterns, skipped } = parsePatFile(await readHatchFile(doc.modelPath, file));
      return { file, names: [...patterns.values()].map((p) => p.name), skipped };
    },
    saveTemplate: async (settings) => {
      const templateName = (await deps.askTemplateName())?.trim();
      if (!templateName) return undefined;
      const library = parseSheetTemplatesJson(await textOf(libraryPath));
      library[templateName] = { ...settings, name: templateName };
      await writeFileAtomic(libraryPath, serializeSheetTemplatesJson(library));
      return templateName;
    },
  });
  if (!input) return;
  lastSettings = input;
  try {
    const settings = resolveSheetSettings(input, undefined, { title: name });
    settings.warnings.forEach(status);
    let layerFilter: LayerDrawSubset[] | undefined;
    if (settings.layers !== undefined) {
      const resolved = resolveLayerDrawFilter(doc.layers, settings.layers);
      resolved.warnings.forEach(status);
      if (resolved.subsets.length === 0) return fail("None of the checked layers matched — the sheet would be empty.");
      if (!brep) return fail("The layers filter in drawing exports is B-rep only in this version — mesh sources draw unfiltered.");
      layerFilter = resolved.subsets;
    }
    const { format } = settings;
    await deps.promptSaveAndWrite(format, `${format.toUpperCase()} Drawing`, async () => {
      const warnings: string[] = [];
      const src = await deps.readOcctSource(warnings);
      warnings.forEach(status);
      const source = compareSourceOf(doc.route, src.bytes, src.format, deps.tailOps(), doc.route.format === "gltf" ? await deps.gltfBuffers(src.bytes) : undefined);
      const hatchText = settings.hatchPatterns ? await readHatchFile(doc.modelPath, settings.hatchPatterns.file) : undefined;
      const fromParts = sheetPartOptions(settings, needsParts(settings) ? doc.parts : [], source.kind === "brep", hatchText, doc.explodedViews);
      fromParts.warnings.forEach(status);
      const result = await deps.exportDrawingSheet(source, {
        ...sheetExportOptions(settings, fromParts, layerFilter),
        annotations: doc.annotations,
        date: new Date().toISOString().slice(0, 10),
      });
      result.warnings.forEach(status);
      status(`Drawing sheet: ${result.views.length} views at ${result.scaleLabel}`);
      return Buffer.from(result.content, "utf8");
    });
  } catch (err) {
    fail((err as Error).message);
  }
}

/** FE Mesh ▸ Struct ▸ Check: which solids take structured or swept hexahedra. */
export async function answerHexReadiness(
  requestId: string,
  deps: {
    brep: boolean;
    read: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
    check: (bytes: Uint8Array, format: OcctSourceFormat) => Promise<HexReadiness>;
    post: (message: HostToWebview) => void;
  },
): Promise<void> {
  try {
    if (!deps.brep) throw new Error("The hexahedra check needs a B-rep source; a mesh has no faces or edges to count.");
    const warnings: string[] = [];
    const src = await deps.read(warnings);
    for (const text of warnings) deps.post({ type: "status", text });
    deps.post({ type: "hexReadinessResult", requestId, report: await deps.check(src.bytes, src.format as OcctSourceFormat) });
  } catch (err) {
    deps.post({ type: "hexReadinessError", requestId, message: (err as Error).message });
  }
}

/** Frame ▸ Export beams…: cad's `export_frame_mesh` tool, which reads the saved edits. */
export async function exportFrameBeams(
  modelPath: string,
  deps: { pickPath: (suggested: string) => Promise<string | undefined>; pipeline: Pipeline; runtimePath: string; post: (message: HostToWebview) => void },
): Promise<void> {
  const outputPath = await deps.pickPath(`${modelPath.replace(/\.[^.]+$/, "")}-beams.mdpa`);
  if (!outputPath) return;
  try {
    const result = await exportFrameMeshTool({ pipeline: deps.pipeline, extensionPath: deps.runtimePath }, { path: modelPath, outputPath });
    deps.post({ type: "status", text: `Exported ${result.memberCount} beam(s) to ${result.outputPath}. ${result.warnings.join(" ")}` });
  } catch (err) {
    const { code, path: file, message } = err as NodeJS.ErrnoException;
    deps.post({ type: "error", message: `Beam export failed: ${code === "EEXIST" ? `${file} already exists. Choose a new name.` : message}` });
  }
}

/** B-rep Health ▸ Rebuild valid solid… (provider.handleRebuildBrep): writes a new STEP file, never the source. */
export async function rebuildBrep(
  modelPath: string,
  deps: {
    brep: boolean;
    pickPath: (suggested: string) => Promise<string | undefined>;
    read: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
    rebuild: (bytes: Uint8Array, format: OcctSourceFormat) => ReturnType<typeof cadCompute.rebuildBrepFromSurface>;
    post: (message: HostToWebview) => void;
  },
): Promise<void> {
  const fail = (message: string): void => deps.post({ type: "error", message });
  if (!deps.brep) return fail("Rebuild valid solid needs a B-rep source (STEP/IGES/BREP/CSG/SCAD).");
  const savePath = await deps.pickPath(path.join(path.dirname(modelPath), `${path.basename(modelPath).replace(/\.[^.]+$/, "")}-rebuilt.step`));
  if (!savePath) return;
  if (savePath === modelPath) return fail("Choose a new file — rebuild never overwrites the CAD source.");
  try {
    const warnings: string[] = [];
    const src = await deps.read(warnings);
    for (const text of warnings) deps.post({ type: "status", text });
    const { stepBytes, report: r } = await deps.rebuild(src.bytes, src.format as OcctSourceFormat);
    await fs.writeFile(savePath, stepBytes);
    const summary =
      `${r.fit.numFaces} faces (${r.fit.numFacetedFaces} faceted), ` +
      `volume ratio ${r.fit.volumeRatio === null ? "n/a" : r.fit.volumeRatio.toFixed(4)}, ` +
      `max deviation ${r.fit.maxDeviation.toExponential(2)}, ${r.rebuilt.valid ? "valid" : "invalid"}`;
    if (r.fit.valid && r.rebuilt.valid) deps.post({ type: "status", text: `Rebuilt solid: ${summary} — saved to ${savePath}` });
    else fail(`The rebuilt solid failed OpenCASCADE's B-rep check (${summary}) — written to ${savePath}, but inspect it before relying on it.`);
  } catch (err) {
    fail(`Rebuild solid failed: ${(err as Error).message}`);
  }
}
