/**
 * Pure text/path fix-ups of the CAD meshing-export flows, extracted from
 * cadHost's meshingExport branch (roadmap item 36): companion-file naming
 * and reference rewriting for the geoUnrolled (.xao) and XDMF (.h5)
 * exports, partitioned-MDPA stem/status text, and the overwrite prompt
 * wording. The partition naming/manifest/warnings themselves stay cad's
 * (mdpaPartition.ts); only the KKSS-side assembly lives here.
 */
import * as path from "node:path";
import { partitionManifestName, rankFileName, type PartitionReport } from "../../../cad/src/mdpaPartition";
import { encodeBuffer, type HostToWebview } from "../../../cad/src/protocol";
import { SWEEP_NOTE, type MeshSweepOutcome } from "../../../cad/src/meshSweep";
import { DISPLAY_UNITS, UNIT_LABELS, type DisplayUnit } from "../../../cad/src/lengthUnits";
import type { remeshMesh } from "../../../cad/src/meshioService";

type RemeshOutcome = Awaited<ReturnType<typeof remeshMesh>>;
import type { MeshResult } from "../../../cad/src/gmshService";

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

/** The partitioned-export overwrite prompt (the dialog named only the stem). */
export function overwriteExistingMessage(names: string[]): string {
  return `${names.length} existing file${names.length === 1 ? "" : "s"} would be replaced: ${names.join(", ")}`;
}
