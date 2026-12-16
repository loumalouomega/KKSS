/**
 * The project-folder tree the assistant (and, later, the Project panel)
 * reads (roadmap item 21, pure).
 *
 * An explicit project folder held only dialog defaults and the terminal's
 * cwd; nothing showed what was in it, so the assistant had to ask for paths.
 * This module shapes a capped directory walk into one tree: routable
 * documents (`modeForFile`), their sidecars folded under them (the cloud
 * layer's own `isSidecarOf`, so the two can never disagree about what a
 * sidecar is), folders nested by path, and the study store's runs grouped
 * under their study from `.kkss/project.json`. Everything under `.kkss/`
 * except runs is the app's own bookkeeping and is not listed as documents
 * (its `sources/` copies would duplicate the real geometry). The walk
 * apportions no meaning to file contents and executes nothing it finds.
 */
import { isSidecarOf } from "./cloud/cachePathCore";
import { CAD_SIDECAR_SUFFIXES, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR, MESH_RUN_SIDECAR, MESH_VIEW_SIDECAR } from "./sidecarSuffixes";

const MESH_STEM_SIDECAR_SUFFIXES: readonly string[] = [MESH_RUN_SIDECAR, MESH_VIEW_SIDECAR, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR];

export type ProjectMode = "cad" | "mesh";

export interface ProjectTreeEntry {
  /** Names of studies whose source or mesh reference is this document
   *  (the rename/delete dependency warning), when any. */
  referencedBy?: string[];
  path: string;
  name: string;
  kind: "document" | "sidecar" | "folder" | "study" | "run" | "material";
  mode?: ProjectMode;
  /** Owning document (project-relative) for a folded sidecar. */
  document?: string;
  studyId?: string;
  studyName?: string;
  runId?: string;
  state?: string;
  children?: ProjectTreeEntry[];
}

export interface ProjectTreeStudy {
  id: string;
  name: string;
  runs: Array<{ id: string; state: string }>;
  /** Project-relative source/mesh paths, for `referencedBy` warnings. */
  sourcePath?: string;
  meshPath?: string;
}

export interface ProjectTreeFile { path: string; isDirectory: boolean }

export const PROJECT_TREE_MAX_FILES = 2000;
export const PROJECT_TREE_MAX_DEPTH = 8;
/** Directory names never descended into (vendored trees and build output;
 *  listing them would spend the whole entry cap on noise). */
export const PROJECT_TREE_SKIP_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git"]);

/** Whether `candidate` (a basename) is a sidecar of `document` (a basename):
 *  the cloud staging layer's own predicate, so tree and sync never disagree
 *  about what folds under a document. */
export const isSidecarBasename = isSidecarOf;

/** Whether a basename has a sidecar shape at all: a CAD `${model}${suffix}`
 *  name whose stem still routes as a document, or a mesh stem sidecar
 *  (`<stem>.kratosview.json` and kin — names only KKSS writes). */
function looksLikeSidecar(name: string, routable: (path: string) => ProjectMode | undefined): boolean {
  for (const suffix of CAD_SIDECAR_SUFFIXES) {
    if (name.endsWith(suffix) && name.length > suffix.length) {
      const stemDocument = name.slice(0, -suffix.length);
      if (routable(stemDocument)) return true;
    }
  }
  return MESH_STEM_SIDECAR_SUFFIXES.some(s => name.endsWith(s) && name.length > s.length);
}

/** The project material library folder (mesh's default extraPath): preset
 *  files there are listed as material rows so the panel can import/export
 *  them, even though they are not openable documents. */
export const MATERIAL_LIBRARY_PREFIX = ".kratos/materials/";
export function isMaterialPresetPath(path: string): boolean {
  return path.startsWith(MATERIAL_LIBRARY_PREFIX) && path.endsWith(".json") && path.length > MATERIAL_LIBRARY_PREFIX.length + ".json".length;
}

const baseName = (p: string): string => p.split("/").pop() ?? p;
const dirName = (p: string): string => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
};

/**
 * Shape walked files into the tree. `routable` is `modeForFile` (injected so
 * the core stays free of the router's tables); studies come from the parsed
 * project store. Truncation is reported, never silent.
 */
export function buildProjectTree(
  files: readonly ProjectTreeFile[],
  studies: readonly ProjectTreeStudy[],
  routable: (path: string) => ProjectMode | undefined,
): { root: ProjectTreeEntry[]; truncated: boolean; fileCount: number } {
  let truncated = files.length > PROJECT_TREE_MAX_FILES;
  const considered = files.slice(0, PROJECT_TREE_MAX_FILES);
  const overDepth = considered.some(f => f.path.split("/").length > PROJECT_TREE_MAX_DEPTH);
  truncated = truncated || overDepth;
  const usable = considered.filter(f => f.path.split("/").length <= PROJECT_TREE_MAX_DEPTH);

  // Documents first, keyed by project-relative path.
  const documents = new Map<string, ProjectTreeEntry>();
  for (const file of usable) {
    if (file.isDirectory || file.path.startsWith(".kkss/")) continue;
    const mode = routable(file.path);
    if (mode) {
      const referencedBy = studies
        .filter(s => s.sourcePath === file.path || s.meshPath === file.path)
        .map(s => s.name);
      documents.set(file.path, {
        path: file.path, name: baseName(file.path), kind: "document", mode, children: [],
        ...(referencedBy.length ? { referencedBy } : {}),
      });
    }
  }
  const byDirectory = new Map<string, ProjectTreeEntry[]>();
  for (const doc of documents.values()) {
    const dir = dirName(doc.path);
    byDirectory.set(dir, [...(byDirectory.get(dir) ?? []), doc]);
  }

  // Sidecars fold under their document in the same directory; orphan
  // sidecars (their document is gone) stay visible as their own entries.
  // Only sidecar-shaped names qualify — an unrelated file is neither.
  const orphans: ProjectTreeEntry[] = [];
  for (const file of usable) {
    if (file.isDirectory || file.path.startsWith(".kkss/") || documents.has(file.path)) continue;
    const dir = dirName(file.path), name = baseName(file.path);
    const owner = (byDirectory.get(dir) ?? []).find(d => isSidecarBasename(d.name, name));
    if (!owner && !looksLikeSidecar(name, routable)) continue;
    const entry: ProjectTreeEntry = {
      path: file.path, name, kind: "sidecar",
      ...(owner ? { document: owner.path } : {}),
    };
    if (owner) owner.children?.push(entry);
    else orphans.push(entry);
  }

  // Nest documents and orphan sidecars under their folders.
  const folderOf = new Map<string, ProjectTreeEntry>();
  const ensureFolder = (dir: string): ProjectTreeEntry | undefined => {
    if (!dir) return undefined;
    const existing = folderOf.get(dir);
    if (existing) return existing;
    const parent = ensureFolder(dirName(dir));
    const folder: ProjectTreeEntry = { path: dir, name: baseName(dir), kind: "folder", children: [] };
    folderOf.set(dir, folder);
    (parent?.children ?? root).push(folder);
    return folder;
  };
  const root: ProjectTreeEntry[] = [];
  const place = (entry: ProjectTreeEntry): void => {
    const folder = ensureFolder(dirName(entry.path));
    (folder?.children ?? root).push(entry);
  };
  for (const doc of documents.values()) place(doc);
  for (const orphan of orphans) place(orphan);
  // Material presets: not documents (nothing opens them as geometry), but
  // first-class project files the panel imports/exports.
  for (const file of usable) {
    if (file.isDirectory || !isMaterialPresetPath(file.path)) continue;
    place({ path: file.path, name: baseName(file.path), kind: "material" });
  }

  // Studies and their runs, synthesized from the store (the walk lists no
  // .kkss contents): one folder holding one entry per study, runs beneath.
  if (studies.length > 0) {
    const kkss: ProjectTreeEntry = { path: ".kkss", name: ".kkss", kind: "folder", children: [] };
    for (const study of studies) {
      const studyEntry: ProjectTreeEntry = {
        path: `.kkss/studies/${study.id}`, name: study.name, kind: "study",
        studyId: study.id, studyName: study.name, children: [],
      };
      for (const run of study.runs) {
        studyEntry.children?.push({
          path: `.kkss/runs/${run.id}`, name: run.id, kind: "run",
          studyId: study.id, studyName: study.name, runId: run.id, state: run.state,
        });
      }
      kkss.children?.push(studyEntry);
    }
    root.push(kkss);
  }

  const sortEntries = (entries: ProjectTreeEntry[]): void => {
    entries.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
    for (const e of entries) if (e.children) sortEntries(e.children);
  };
  sortEntries(root);
  for (const doc of documents.values()) if (doc.children?.length === 0) delete doc.children;
  return { root, truncated, fileCount: usable.length };
}
