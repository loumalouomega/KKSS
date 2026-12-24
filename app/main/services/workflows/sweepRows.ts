/** Leaving single rows of a previewed sweep out before it is queued. */
import type { Study, Task } from "./contracts";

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
