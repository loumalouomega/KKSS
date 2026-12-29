import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { meshStem } from "../../../../mesh-host/src/parser/meshFormats";
import { writeFileAtomic } from "../atomicWrite";
import type { Project, Study } from "./contracts";
import { fingerprint, resolveReference, type ProjectStore } from "./project";
import { applyRenames, parseRenames, renamePath, type RenameEntry } from "./regionReferences";

async function monitorEdit(root: string, study: Study, renames: RenameEntry[]) {
  if (study.mesh?.kind !== "project") return;
  const mesh = resolveReference(root, study.mesh);
  const file = path.join(path.dirname(mesh), meshStem(mesh) + ".kratosmonitors.json");
  let original: string;
  try {
    const relative = path.relative(await fs.realpath(root), await fs.realpath(file));
    if (relative.startsWith("..") || path.isAbsolute(relative) || !(await fs.lstat(file)).isFile())
      throw Error("Monitor edits require a regular file inside the project.");
    original = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const doc = JSON.parse(original);
  if (doc?.version !== 1 || !Array.isArray(doc.monitors)) throw Error("Cannot safely rename monitors in " + file);
  const ids: string[] = [];
  for (const monitor of doc.monitors) {
    const source = monitor?.source;
    if (source?.type !== "region" || typeof source.submodelpart !== "string") continue;
    const before = source.submodelpart;
    for (const { from, to } of renames) source.submodelpart = renamePath(source.submodelpart, from, to);
    if (before !== source.submodelpart) ids.push(String(monitor.id ?? monitor.name));
  }
  const updated = JSON.stringify(doc, null, 2) + "\n";
  const replace = (before: string, after: string) => writeFileAtomic(file, after, {
    beforeRename: () => {
      if (readFileSync(file, "utf8") !== before) throw Error("Monitors changed. Preview the rename again.");
      return true;
    },
  });
  return { ids, revision: fingerprint([study.mesh, original, renames]),
    apply: () => replace(original, updated), rollback: () => replace(updated, original) };
}

/** A sidecar belongs to a mesh, potentially shared by several studies. Editing
 * it requires a separate preview token. Existing callers remain settings-only. */
export async function renameRegions(store: ProjectStore, args: Record<string, unknown>) {
  const renames = parseRenames(args.renames);
  const apply = args.apply === true;
  if (apply && !args.expectedSettingsRevision) throw Error("expectedSettingsRevision is required to apply.");
  let rollback: (() => Promise<void>) | undefined;
  async function run(project: Project) {
    const study = project.studies.find(s => s.id === args.studyId);
    if (!study) throw Error("Unknown study.");
    if (study.caseSettings === null) throw Error("This study has no case settings to rename in.");
    const { settings, changed } = applyRenames(study.caseSettings, renames);
    const settingsRevision = fingerprint(study.caseSettings);
    const edit = args.includeMonitors === true ? await monitorEdit(store.root, study, renames) : undefined;
    const monitors = edit?.ids ?? [];
    const monitorRevision = edit?.revision ?? "absent";
    if (!apply) return { applied: false, wouldChange: changed + monitors.length, settingsRevision, monitors, monitorRevision };
    if (settingsRevision !== args.expectedSettingsRevision) throw Error("The study settings changed since preview. Preview again.");
    if (args.includeMonitors === true && args.expectedMonitorRevision !== monitorRevision)
      throw Error("Monitors changed or missing preview. Preview again.");
    if (edit && monitors.length) {
      await edit.apply();
      rollback = edit.rollback;
    }
    study.caseSettings = settings;
    return { applied: true, changed: changed + monitors.length, monitors, settingsRevision: fingerprint(settings) };
  }
  if (!apply) {
    const project = await store.read();
    if (!project) throw Error("No project studies.");
    return run(project);
  }
  try {
    return await store.update(run);
  } catch (err) {
    await rollback?.();
    throw err;
  }
}
