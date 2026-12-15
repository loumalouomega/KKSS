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

/** The partitioned-export overwrite prompt (the dialog named only the stem). */
export function overwriteExistingMessage(names: string[]): string {
  return `${names.length} existing file${names.length === 1 ? "" : "s"} would be replaced: ${names.join(", ")}`;
}
