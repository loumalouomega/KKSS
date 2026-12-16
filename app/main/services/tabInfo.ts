/**
 * Tab-strip info assembly (roadmap item 36 seam from index.ts syncTabs):
 * pure mapping from a host's snapshot (file, dirty, cloud origin) to the
 * shell's ShellTabInfo, plus the window-title derivation. The watcher
 * side-effect and the send stay in syncTabs.
 *
 * Dirty follows each host's own predicate (mesh 3.18.0's unsaved-edit
 * tracking; a CAD tab's unbaked tail — CadHost.isDirty, the document
 * chip's predicate), passed in by the caller.
 */
import * as path from "node:path";
import type { ShellTabInfo } from "../ipc";

export function tabInfoOf(
  id: string,
  file: string | undefined,
  dirty: boolean | undefined,
  cloud?: { providerLabel: string; name: string },
  split?: boolean,
): ShellTabInfo {
  return {
    id,
    ...(split ? { split: true } : {}),
    // A staged file keeps its own name — the sanitized local name and the
    // remote one are the same except where the OS forced a substitution.
    fileName: file ? path.basename(file) : null,
    cloud: cloud ? { provider: cloud.providerLabel, name: cloud.name } : undefined,
    dirty,
  };
}

/** Window title: the active document's basename, else the default title. */
export function windowTitleOf(activeFile: string | undefined, defaultTitle: string): string {
  return activeFile ? `${path.basename(activeFile)} — KKSS` : defaultTitle;
}
