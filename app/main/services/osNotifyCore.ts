/**
 * Operating-system notifications — the pure half. Which events deserve one and
 * what they say; `osNotify.ts` shows them. Nothing here reads or stores any
 * state beyond the previous task states it is handed.
 */
export type NoticeKind = "info" | "warning" | "error";
export interface Notice {
  title: string;
  body: string;
  kind: NoticeKind;
  /** Run after focusing the window when the notice is clicked — the OS-level
   *  twin of the matching toast's action button (Show / Restore view …). */
  show?: () => void;
}

interface TaskLike { id: string; state: string }

/** States in which a task is still in flight. */
const ACTIVE = new Set(["waiting", "dispatching", "running"]);
const TERMINAL = new Set(["succeeded", "failed", "cancelled", "blocked", "uncertain"]);

/**
 * A notice when a plan that had work in flight has just settled, so one plan is
 * one notification rather than one per task. `before` is the previous task
 * states by id (empty when the queue was idle).
 */
export function planNotice(before: ReadonlyMap<string, string>, tasks: readonly TaskLike[]): Notice | undefined {
  const wasActive = [...before.values()].some(s => s === "dispatching" || s === "running");
  if (!wasActive || tasks.length === 0) return undefined;
  if (tasks.some(t => ACTIVE.has(t.state))) return undefined;
  if (!tasks.every(t => TERMINAL.has(t.state) || t.state === "held")) return undefined;
  const states = tasks.map(t => t.state);
  if (states.includes("uncertain")) return { kind: "warning", title: "Queue finished uncertain", body: "A task ended uncertain and is never retried automatically. Inspect its receipt." };
  if (states.some(s => s === "failed" || s === "blocked" || s === "held")) return { kind: "error", title: "Queue failed", body: "At least one task did not succeed." };
  if (states.every(s => s === "cancelled")) return undefined;
  return { kind: "info", title: "Queue finished", body: "Every task succeeded." };
}

/** A Kratos MCP job reaching a terminal state; `undefined` for anything else, including history. */
export function jobNotice(job: { state: string; case_dir: string }, name: string): Notice | undefined {
  if (job.state === "succeeded") return { kind: "info", title: "Kratos job finished", body: `${name} succeeded.` };
  if (job.state === "failed") return { kind: "error", title: "Kratos job failed", body: `${name} failed.` };
  return undefined;
}

/** A cloud sync conflict: the local copy was never touched, the remote got a
 *  conflict copy beside it — worth a notice only because a toast alone is
 *  easy to miss while unfocused. */
export function conflictNotice(name: string, providerLabel: string): Notice {
  return { kind: "warning", title: "Sync conflict", body: `${name} changed on ${providerLabel}; your copy was uploaded as a conflict copy and the local file is untouched.` };
}

/** An app update finished downloading and is ready to install. */
export function updateReadyNotice(version: string): Notice {
  return { kind: "info", title: "Update ready to install", body: `Version ${version} has been downloaded. Open About KKSS to install it.` };
}

/** A view crashed beyond the recovery budget: the toast carries the Show
 *  action, and the notice click performs it. */
export function crashNotice(label: string, reason: string): Notice {
  return { kind: "error", title: "View crashed", body: `${label} keeps crashing (${reason}). Your files on disk are untouched.` };
}

/** Unread warnings+errors for the shell bell: entries after the last visit. */
export function unreadWarnings(entries: readonly { at: string; level: string }[], lastSeenAt: string | undefined): number {
  let count = 0;
  for (const e of entries) {
    if (e.level !== "warn" && e.level !== "error") continue;
    if (lastSeenAt !== undefined && e.at <= lastSeenAt) continue;
    count++;
  }
  return count;
}

/** The only gate: the setting, a window that is not focused, and no e2e run. */
export function shouldShow(enabled: boolean, windowFocused: boolean, e2e: boolean): boolean {
  return enabled && !windowFocused && !e2e;
}
