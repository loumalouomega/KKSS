/**
 * Crash-recovery decisions (roadmap item 36 seam from index.ts): which
 * action a crashed view gets — replay its file through the owning host
 * (which also rejects the pending promises a crash would leak), reload
 * the bare view, or nothing (the tab is already gone). Pure: the caller
 * owns host lookup, reloading and toasts. Sibling of `recoveryBudget.ts`.
 */

/** The crash reference shape the decisions read (windows.ts's ViewRef, structurally). */
export interface CrashRefLike {
  kind: string;
  mode?: string;
  tabId?: string;
}

/** Stable per-view key for the recovery budget and the unresponsive guard. */
export function viewKeyOf(ref: CrashRefLike): string {
  return ref.kind === "tab" ? `tab:${ref.mode}:${ref.tabId}` : ref.kind;
}

/** The human label a crash toast names ("CAD viewer", "terminal view", …). */
export function crashViewLabel(ref: CrashRefLike): string {
  return ref.kind === "tab" ? (ref.mode === "cad" ? "CAD viewer" : "Mesh viewer") : `${ref.kind} view`;
}

export type CrashRecoveryAction = "none" | "replay-file" | "reload-view";

/**
 * The plan for one crashed view:
 * - tab crash without mode/tabId, or whose host is already gone: none
 *   (nothing to replay into);
 * - tab crash whose host still holds a file: replay-file — openPath
 *   reloads the view itself, so the caller must NOT also reloadView (the
 *   two reloads would race);
 * - everything else (tab host with no file, every non-tab view):
 *   reload-view.
 */
export function crashRecoveryAction(ref: CrashRefLike, hasHost: boolean, hasFile: boolean): CrashRecoveryAction {
  if (ref.kind === "tab") {
    if (!ref.mode || !ref.tabId) return "none";
    if (!hasHost) return "none";
    return hasFile ? "replay-file" : "reload-view";
  }
  return "reload-view";
}
