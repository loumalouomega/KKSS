/**
 * Rename/delete planning for Project-panel documents (roadmap item 21,
 * main-process only).
 *
 * Kept out of `projectPanelCore` because the sidecar list comes from the
 * cloud staging layer's `sidecarNamesFor`, which imports `node:crypto` —
 * the panel renderer imports the core (flattening/messages) and must stay
 * browser-bundleable. The plan itself is pure over the folder's basenames.
 */
import { sidecarNamesFor } from "./cloud/cachePathCore";
import { meshExtname } from "../../../mesh-host/src/parser/meshFormats";

/** A new basename for rename: one segment, bounded, and the same extension
 *  as the current name (a renamed document stays the same kind of file —
 *  routing is extension-driven). */
export function renameNameError(currentPath: string, newName: unknown): string | undefined {
  if (typeof newName !== "string") return "The new name must be text.";
  const name = newName.trim();
  if (!name) return "The new name is empty.";
  if (name.length > 200) return "The new name is too long.";
  if (name.includes("/") || name.includes("\\") || name.includes("\0") || name === "." || name === "..") {
    return "The new name must be a plain file name, without folders.";
  }
  const currentBase = currentPath.split("/").pop() ?? currentPath;
  if (meshExtname(name).toLowerCase() !== meshExtname(currentBase).toLowerCase()) {
    return "Keep the same file extension so the renamed file stays openable as the same kind of document.";
  }
  return undefined;
}

export interface DocumentFilePlan {
  /** Project-relative paths, document first then its existing sidecars. */
  files: string[];
}

/**
 * Which files move/trash with a document: itself plus the sidecars that are
 * actually present beside it (`sidecarNamesFor`, the cloud layer's list, so
 * panel, sync and tree always agree). `dirNames` is the folder's basenames.
 */
export function planDocumentFiles(dirNames: readonly string[], docRelPath: string): DocumentFilePlan {
  const slash = docRelPath.lastIndexOf("/");
  const dir = slash < 0 ? "" : docRelPath.slice(0, slash);
  const base = slash < 0 ? docRelPath : docRelPath.slice(slash + 1);
  const present = new Set(dirNames);
  const files = [docRelPath];
  for (const sidecar of sidecarNamesFor(base)) {
    if (present.has(sidecar)) files.push(dir ? `${dir}/${sidecar}` : sidecar);
  }
  return { files };
}

/** Rename plan: every planned file's new path, or the reason it is refused.
 *  One file moving keeps the set together — sidecars are named from the
 *  document, so a bare document rename would orphan them. */
export function planDocumentRename(
  dirNames: readonly string[],
  docRelPath: string,
  newName: string,
): { moves: Array<{ from: string; to: string }> } | { error: string } {
  const nameError = renameNameError(docRelPath, newName);
  if (nameError) return { error: nameError };
  const slash = docRelPath.lastIndexOf("/");
  const dir = slash < 0 ? "" : docRelPath.slice(0, slash);
  const base = slash < 0 ? docRelPath : docRelPath.slice(slash + 1);
  const name = newName.trim();
  if (name === base) return { error: "That is already the file's name." };
  const { files } = planDocumentFiles(dirNames, docRelPath);
  // Pair each present sidecar with its renamed twin by position: both lists
  // come from sidecarNamesFor, whose order (CAD suffixes, then mesh stem
  // sidecars) is fixed, so index i on each side is the same sidecar kind.
  const oldSidecars = sidecarNamesFor(base);
  const newSidecars = sidecarNamesFor(name);
  const moves = files.map((from, i) => {
    if (i === 0) return { from, to: dir ? `${dir}/${name}` : name };
    const fromBase = from.slice(from.lastIndexOf("/") + 1);
    const toBase = newSidecars[oldSidecars.indexOf(fromBase)] ?? name;
    return { from, to: dir ? `${dir}/${toBase}` : toBase };
  });
  const present = new Set(dirNames);
  const sources = new Set(files.map(f => f.slice(f.lastIndexOf("/") + 1)));
  const clash = moves.find(m => {
    const toBase = m.to.slice(m.to.lastIndexOf("/") + 1);
    return present.has(toBase) && !sources.has(toBase);
  });
  if (clash) return { error: `A file named ${clash.to.split("/").pop()} already exists in this folder.` };
  return { moves };
}
