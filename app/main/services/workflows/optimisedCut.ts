/**
 * Checking an optimised shape (roadmap): from a finished topology run and a
 * density cut, two ordinary static studies with the run's supports and loads,
 * one on the solid part and one on what the cut leaves. Nothing is solved here.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { writeMdpa } from "../../../../mesh-host/src/parser/writers/mdpaWriter";
import { parseMdpa } from "../../../../mesh-host/src/parser/mdpaParser";
import { defaultCaseState } from "../../../../mesh-host/src/problemtype/api";
import { structural } from "../../../../mesh-host/src/problemtype/builtins/structural";
import { caseMeshOf, cutShape } from "../../../../mesh-host/src/problemtype/optimization/thresholdCompare";
import { writeFileAtomic } from "../atomicWrite";
import type { AppTool } from "../chat/appTools";
import type { Json, Study } from "./contracts";
import { duplicateStudy, fileRevision, fingerprint, ProjectStore, reference } from "./project";

type State = Record<string, any>;

/** The optimisation case without the optimisation: the same primal settings, supports, loads and materials. */
export function staticCaseOf(settings: State): State {
  const state = defaultCaseState(structural.decl) as unknown as State;
  for (const [section, fields] of Object.entries(state.values as Record<string, State>)) {
    for (const id of Object.keys(fields)) {
      if (settings.values?.[section]?.[id] !== undefined) fields[id] = structuredClone(settings.values[section][id]);
    }
  }
  const known = new Set(["parts", ...structural.decl.conditions.map(c => c.id)]);
  state.assignments = structuredClone((settings.assignments ?? []).filter((a: State) => known.has(a.conditionId)));
  state.materials = structuredClone(settings.materials ?? []);
  return state;
}

export async function studiesFromCut(store: ProjectStore, studyId: string, runId: string, threshold: number): Promise<Record<string, unknown>> {
  const project = await store.read();
  const source = project?.studies.find(s => s.id === studyId);
  const run = source?.runs.find(r => r.id === runId);
  if (!source || !run) throw new Error("No such run of that study.");
  const settings = run.settings as State | undefined;
  if (settings?.problemtypeId !== "optimization" || run.state !== "succeeded") throw new Error("Only a succeeded structural optimisation run can be cut.");
  const caseDir = path.join(store.root, ".kkss", "runs", runId, "input");
  const caseMesh = await fs.stat(caseDir).then(() => caseMeshOf(caseDir), () => undefined);
  if (!caseMesh) throw new Error("The run’s case folder no longer holds its mesh.");
  // Refuses loose pieces and cut-through supports or loads, before anything is created.
  const { row, model } = await cutShape(caseDir, { densityField: "DENSITY", threshold });

  return store.update(async p => {
    const original = p.studies.find(s => s.id === studyId)!;
    const percent = Math.round(threshold * 100);
    const attach = async (study: Study, text: string) => {
      const file = path.join(store.root, ".kkss", "sources", `${study.id}.mdpa`);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await writeFileAtomic(file, text);
      const revision = await fileRevision(file);
      study.mesh = reference(store.root, file, revision);
      study.meshSourceRevision = study.source.revision;
      study.meshOptionsRevision = fingerprint(study.meshing);
      study.caseMeshRevision = revision;
      p.studies.push(study);
    };
    const solid = duplicateStudy(original, `${original.name} solid part`, false, staticCaseOf(settings) as Json);
    const solidText = await fs.readFile(caseMesh, "utf8");
    parseMdpa(solidText);
    await attach(solid, solidText);
    const cut = duplicateStudy(solid, `${original.name} cut at ${percent}%`, false);
    await attach(cut, writeMdpa(model));
    return {
      solidStudyId: solid.id, cutStudyId: cut.id, threshold,
      volumeKeptPercent: Math.round(row.volumeFraction * 1000) / 10, regions: row.regions,
      note: "Two static studies with the same supports, loads and materials. Plan and run both, then compare their displacement and stress. The cut surface is stair-free but not smoothed, so peak stresses at corners depend on the mesh.",
    };
  });
}

export function optimisedCutTool(root: () => string | undefined): AppTool {
  return {
    name: "app__study_from_cut",
    description: "Check an optimised shape: from a succeeded structural topology optimisation run, create two NEW static studies with the same supports, loads and materials — the solid part, and what is left where the density is at least the threshold (a fraction of full material, default 0.5). Refused, creating nothing, when the cut leaves loose pieces or removes part of a support or loaded face; loads are never moved. It solves nothing.",
    inputSchema: { type: "object", properties: { studyId: { type: "string" }, runId: { type: "string" }, threshold: { type: "number" } }, required: ["studyId", "runId"] },
    invoke: async args => {
      const folder = root();
      if (!folder) throw new Error("Open a project folder first.");
      return studiesFromCut(new ProjectStore(folder), String(args.studyId), String(args.runId), args.threshold === undefined ? 0.5 : Number(args.threshold));
    },
  };
}
