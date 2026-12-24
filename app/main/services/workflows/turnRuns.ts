/** Takes back the runs one assistant turn put in the queue, for Undo this turn. */
import * as path from "node:path";
import type { ProjectRuns } from "../chat/turnUndo";
import type { Project } from "./contracts";
import { fileRevision, resolveReference, type ProjectStore } from "./project";

const unique = (ids: string[]) => [...new Set(ids)];

/** `discard` puts a run folder somewhere it can be got back from (the system trash). */
export function turnRuns(store: () => ProjectStore, discard: (folder: string) => Promise<void>): ProjectRuns {
  const current = (): ProjectStore | undefined => { try { return store(); } catch { return undefined; } };
  return {
    async snapshot() {
      const project = await current()?.read();
      return {
        runs: unique([...(project?.queue.tasks.map(t => t.runId) ?? []), ...(project?.studies.flatMap(s => s.runs.map(r => r.id)) ?? [])]),
        studies: project?.studies.map(s => s.id) ?? [],
      };
    },
    async remove(runs, studies) {
      const at = current();
      if (!at) throw new Error("The project these runs belong to is not open.");
      const gone = new Set(runs);
      const check = async (project: Project) => {
        const tasks = project.queue.tasks.filter(t => gone.has(t.runId));
        if (tasks.some(t => t.state === "running" || t.state === "dispatching")) throw new Error("A run is still working. Cancel it or wait, then undo.");
        if (tasks.some(t => t.state === "uncertain")) throw new Error("A run may still be working, so nothing was touched.");
        const ids = new Set(tasks.map(t => t.id));
        if (project.queue.tasks.some(t => !gone.has(t.runId) && t.dependencies.some(d => ids.has(d)))) throw new Error("A later run depends on these, so nothing was touched.");
        for (const study of project.studies) {
          for (const run of study.runs) {
            if (!gone.has(run.id)) {
              const from = run.restartedFrom?.runId ?? run.adaptedFrom?.runId;
              if (from && gone.has(from)) throw new Error("A later run was made from these, so nothing was touched.");
              continue;
            }
            for (const artifact of run.artifacts) {
              const file = resolveReference(at.root, artifact.reference);
              if (await fileRevision(file).catch(() => "") !== artifact.reference.revision) throw new Error(`${path.basename(file)} has changed since the run, so nothing was touched.`);
            }
          }
        }
        for (const id of studies) {
          const study = project.studies.find(s => s.id === id);
          if (study?.runs.some(r => !gone.has(r.id)) || project.studies.some(s => !studies.includes(s.id) && (s.parentId === id || s.quantityBindings?.some(b => JSON.stringify(b).includes(id))))) throw new Error(`The study "${study?.name ?? id}" made by this turn is in use since, so nothing was touched.`);
        }
      };
      await at.update(async project => {
        await check(project);
        project.queue.tasks = project.queue.tasks.filter(t => !gone.has(t.runId));
        if (project.queue.dispatchScope) project.queue.dispatchScope = project.queue.dispatchScope.filter(id => project.queue.tasks.some(t => t.id === id));
        for (const study of project.studies) study.runs = study.runs.filter(r => !gone.has(r.id));
        project.studies = project.studies.filter(s => !studies.includes(s.id));
        if (project.activeRunId && gone.has(project.activeRunId)) delete project.activeRunId;
        if (project.activeStudyId && studies.includes(project.activeStudyId)) delete project.activeStudyId;
      });
      for (const id of runs) if (/^[\w-]+$/.test(id)) await discard(path.join(at.root, ".kkss", "runs", id)).catch(() => undefined);
    },
  };
}
