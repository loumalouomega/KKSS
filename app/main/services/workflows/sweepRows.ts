/** Leaving single rows of a previewed sweep out before it is queued. */
import type { Study, Task } from "./contracts";
import type { ProjectStore } from "./project";
import type { VariantComparison } from "./comparison";

/** Kept on the source study, so a comparison can say why a row is not there. */
export async function recordLeftOut(store: ProjectStore, studyId: string, names: readonly string[]): Promise<void> {
  await store.update(project => {
    const study = project.studies.find(s => s.id === studyId);
    if (study) study.leftOutRows = [...new Set([...(study.leftOutRows ?? []), ...names])].slice(-200);
  });
}

export function withoutRows(tasks: Task[], studies: Study[], skip: readonly string[]): { tasks: Task[]; studies: Study[]; skipped: string[] } {
  if (!skip.length) return { tasks, studies, skipped: [] };
  const unknown = skip.filter(id => !studies.some(s => s.id === id));
  if (unknown.length) throw new Error("A row to leave out is not part of this preview.");
  const kept = tasks.filter(t => !skip.includes(t.studyId));
  if (!kept.length) throw new Error("Every row is switched off; nothing to queue.");
  const ids = new Set(kept.map(t => t.id));
  if (kept.some(t => t.dependencies.some(d => !ids.has(d)))) {
    throw new Error("A kept row waits for a row you switched off (warm start). Plan the sweep again without warm start.");
  }
  return { tasks: kept, studies: studies.filter(s => !skip.includes(s.id)), skipped: studies.filter(s => skip.includes(s.id)).map(s => s.name) };
}

/** Says in the comparison that these rows are absent because the user left them out. */
export function noteLeftOut(comparison: VariantComparison, parent: Study): void {
  if (!parent.leftOutRows?.length) return;
  comparison.leftOutByUser = [...parent.leftOutRows];
  comparison.findings.push(`Left out by you and never run: ${parent.leftOutRows.join(", ")}.`);
}
