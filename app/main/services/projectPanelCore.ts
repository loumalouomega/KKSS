/**
 * The Project panel's pure half (roadmap item 21): validation of the
 * panel's untrusted messages and the flat row list its renderer draws.
 * The tree itself comes from `projectTreeCore` (`app__project_tree`'s data)
 * — this module only decides what the panel may ask for and how the nested
 * entries flatten into rows. Paths are project-relative by construction:
 * absolute paths, `..` segments and backslashes are refused here, so a
 * panel message can never point the open/reveal actions outside the folder.
 */
import type { ProjectToHost } from "../ipc";
import type { ProjectTreeEntry } from "./projectTreeCore";

const MAX_PATH_CHARS = 500;

/** Structural check for a rename target (one plain segment); the semantic
 *  rules (same extension, no clash) are the main-side plan's job — see
 *  projectPanelPlan.ts, which the renderer must not import (node:crypto). */
function isPlainFileName(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const n = name.trim();
  return n.length > 0 && n.length <= 200 && !n.includes("/") && !n.includes("\\") && !n.includes("\0") && n !== "." && n !== "..";
}

/** A project-relative path the panel may open or reveal: no leading slash,
 *  no backslash, no empty/`..` segment, bounded length. */
export function isProjectRelativePath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > MAX_PATH_CHARS) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  return path.split("/").every(seg => seg.length > 0 && seg !== "." && seg !== "..");
}

/** The project material library folder (mesh's default extraPath): preset
 *  files there are listed as material rows so the panel can import/export
 *  them. Defined here (pure) because the renderer imports this module and
 *  must never pull in the cloud layer the tree core sits beside. */
export const MATERIAL_LIBRARY_PREFIX = ".kratos/materials/";
export function isMaterialPresetPath(path: string): boolean {
  return path.startsWith(MATERIAL_LIBRARY_PREFIX) && path.endsWith(".json") && path.length > MATERIAL_LIBRARY_PREFIX.length + ".json".length;
}

/** Validates an untrusted panel message; anything malformed is dropped, never guessed. */
export function parseProjectMessage(raw: unknown): ProjectToHost | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "projectReady": case "hide": case "refresh": return { type: m.type };
    case "open": case "reveal": case "attach": case "delete":
      return isProjectRelativePath(m.path) ? { type: m.type, path: m.path } : undefined;
    case "materialImport": return { type: "materialImport" };
    case "materialExport":
      return isProjectRelativePath(m.path) && isMaterialPresetPath(m.path) ? { type: "materialExport", path: m.path } : undefined;
    case "rename":
      return isProjectRelativePath(m.path) && isPlainFileName(m.name) ? { type: "rename", path: m.path, name: (m.name as string).trim() } : undefined;
    default: return undefined;
  }
}


export interface ProjectPanelRow {
  depth: number;
  kind: ProjectTreeEntry["kind"];
  name: string;
  path: string;
  mode?: ProjectTreeEntry["mode"];
  state?: string;
  referencedBy?: string[];
}

/**
 * Whether a watcher event under the project root should refresh the tree:
 * app bookkeeping (`.kkss/` — its changes are the store's, already pushed
 * through the workflow snapshot) and vendored/build trees never count.
 * Everything else does, including files the tree itself will filter out —
 * the walk is the authority on listing, this only decides freshness.
 */
export function isProjectWatchEvent(relPath: string): boolean {
  if (!relPath || relPath.startsWith("/") || relPath.includes("\\")) return false;
  const segments = relPath.split("/");
  if (segments[0] === ".kkss") return false;
  return !segments.some(seg => seg === "node_modules" || seg === ".git");
}

export interface DebounceScheduler {
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Trailing-edge debouncer with the scheduler injected (unit-testable
 *  without real timers): a burst of triggers fires once, delayMs after the
 *  last one. `cancel()` drops a pending fire (root changed / disposing). */
export function createTrailingDebouncer(
  scheduler: DebounceScheduler,
  delayMs: number,
  onFire: () => void,
): { trigger(): void; cancel(): void; pending(): boolean } {
  let handle: unknown;
  let scheduled = false;
  return {
    trigger(): void {
      if (scheduled) scheduler.clearTimeout(handle);
      scheduled = true;
      handle = scheduler.setTimeout(() => {
        scheduled = false;
        handle = undefined;
        onFire();
      }, delayMs);
    },
    cancel(): void {
      if (scheduled) scheduler.clearTimeout(handle);
      scheduled = false;
      handle = undefined;
    },
    pending(): boolean {
      return scheduled;
    },
  };
}

/** Depth-first flattening for the renderer's indented list. Sidecars sit one
 *  level under their document (their nesting in the tree), runs under their
 *  study, exactly as `buildProjectTree` shaped them. */
export function flattenProjectTree(entries: readonly ProjectTreeEntry[]): ProjectPanelRow[] {
  const out: ProjectPanelRow[] = [];
  const visit = (entry: ProjectTreeEntry, depth: number): void => {
    out.push({
      depth, kind: entry.kind, name: entry.name, path: entry.path,
      ...(entry.mode ? { mode: entry.mode } : {}),
      ...(entry.state ? { state: entry.state } : {}),
      ...(entry.referencedBy?.length ? { referencedBy: entry.referencedBy } : {}),
    });
    for (const child of entry.children ?? []) visit(child, depth + 1);
  };
  for (const entry of entries) visit(entry, 0);
  return out;
}
