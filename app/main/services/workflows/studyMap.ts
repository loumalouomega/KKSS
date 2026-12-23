/**
 * What depends on what in a study, and what is out of date. Pure: the caller
 * supplies the recorded readiness (project.ts).
 */
import type { Study } from "./contracts";

export type MapState = "current" | "out-of-date" | "missing" | "unknown";
export interface MapNode { id: string; kind: "geometry" | "mesh" | "case" | "run" | "study"; label: string; state: MapState; reason?: string; dependsOn: string[]; fix?: string }

export function studyMap(study: Study, readiness: Record<string, string>, studies: readonly Study[]): MapNode[] {
  const of = (s: string): MapState => s === "ready" ? "current" : s === "stale" ? "out-of-date" : s === "missing" ? "missing" : "unknown";
  const nodes: MapNode[] = [];
  const geometry = of(readiness.geometry!);
  nodes.push({ id: "geometry", kind: "geometry", label: study.source.path, state: geometry, dependsOn: [],
    ...(geometry === "current" ? {} : { reason: geometry === "missing" ? "The file cannot be read, so nothing built from it can be verified." : "The file changed since it was recorded.", fix: "app__study_relink_source" }) });
  // Nothing built on a file that cannot be read may show as up to date.
  const upstream = (state: MapState, parents: MapState[]): MapState => state === "current" && parents.some(p => p === "missing" || p === "unknown") ? "unknown" : state;
  const mesh = upstream(of(readiness.mesh!), [geometry]);
  nodes.push({ id: "mesh", kind: "mesh", label: study.mesh?.path ?? "no mesh", state: mesh, dependsOn: ["geometry"],
    ...(mesh === "out-of-date" ? { reason: "The geometry or the mesh settings changed after it was made.", fix: "app__queue_plan_preview" }
      : mesh === "missing" ? { reason: "No mesh is attached or the file is gone.", fix: "app__queue_plan_preview" }
        : mesh === "unknown" ? { reason: "Its geometry cannot be read." } : {}) });
  const caseState = upstream(of(readiness.case!), [mesh]);
  nodes.push({ id: "case", kind: "case", label: "case settings", state: caseState, dependsOn: ["mesh"],
    ...(caseState === "out-of-date" ? { reason: "The mesh it was written for is not current.", fix: "app__queue_plan_preview" }
      : caseState === "missing" ? { reason: "No case settings yet." } : caseState === "unknown" ? { reason: "Its mesh cannot be verified." } : {}) });
  for (const run of study.runs) {
    let state: MapState = "current", reason: string | undefined;
    if (run.sourceRevision !== study.source.revision) { state = "out-of-date"; reason = "Solved from an earlier geometry."; }
    else if (study.mesh && run.meshRevision !== study.mesh.revision) { state = "out-of-date"; reason = "Solved on an earlier mesh."; }
    else if (mesh === "out-of-date" || caseState === "out-of-date") { state = "out-of-date"; reason = "The mesh or case it used is out of date."; }
    else if (geometry === "out-of-date") { state = "out-of-date"; reason = "The geometry file changed after the run."; }
    else if (mesh !== "current") { state = "unknown"; reason = "The mesh cannot be verified."; }
    nodes.push({ id: `run:${run.id}`, kind: "run", label: `${run.state} run ${run.id.slice(0, 8)}`, state, dependsOn: ["case"], ...(reason ? { reason, fix: "app__queue_plan_preview" } : {}) });
  }
  // A copy holds its own files, so it is not out of date just because this study changed.
  for (const other of studies.filter(s => s.parentId === study.id)) nodes.push({ id: `study:${other.id}`, kind: "study", label: other.name, state: "unknown", dependsOn: ["case"], reason: "A separate copy with its own state; open its map to check it." });
  return nodes;
}
