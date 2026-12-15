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

/** Validates an untrusted panel message; anything malformed is dropped, never guessed. */
export function parseProjectMessage(raw: unknown): ProjectToHost | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "projectReady": case "hide": case "refresh": return { type: m.type };
    case "open": case "reveal": case "attach": case "delete":
      return isProjectRelativePath(m.path) ? { type: m.type, path: m.path } : undefined;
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
