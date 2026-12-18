/**
 * Incremental local vault index for Studio research notes (Electron-free).
 *
 * The persisted cache is keyed by a digest of the canonical vault root and
 * stores each file's stat plus parsed note metadata (frontmatter properties,
 * aliases, tags, headings, links, attachment references and backlinks) — never
 * note text. A refresh walks the same exclusions as Studio's file listing and
 * re-parses only notes whose mtime/size changed; deleted files remove their
 * metadata and attachment existence is recomputed. A corrupt or version-
 * mismatched cache is ignored and rebuilt. The cache is local user data and
 * can be deleted at any time.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { writeFileAtomic } from "../atomicWrite";
import {
  parseVaultNote,
  queryVaultNotes,
  resolveVaultRelations,
  type ParsedNote,
  type VaultQueryResult,
} from "../../../shared/vaultQuery";
import type { Note } from "../../../shared/studio";

export const VAULT_INDEX_VERSION = 1 as const;
export const VAULT_INDEX_MAX_FILES = 100000;
export const VAULT_INDEX_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const VAULT_INDEX_MAX_TOTAL_BYTES = 256 * 1024 * 1024;

export interface VaultIndexFile {
  kind: "note" | "asset";
  mtimeMs: number;
  size: number;
}

export interface VaultIndexData {
  version: typeof VAULT_INDEX_VERSION;
  rootDigest: string;
  updatedAt: number;
  files: Record<string, VaultIndexFile>;
  notes: Record<string, ParsedNote>;
  truncated: boolean;
  warnings: string[];
}

export interface VaultIndexStats {
  elapsedMs: number;
  totalFiles: number;
  noteCount: number;
  reused: number;
  parsed: number;
  added: number;
  removed: number;
  truncated: boolean;
  cacheFile?: string;
}

export interface VaultIndexResult {
  index: VaultIndexData;
  stats: VaultIndexStats;
}

export function vaultRootDigest(root: string): string {
  return createHash("sha256").update(path.resolve(root)).digest("hex");
}

export function defaultVaultCacheFile(userData: string, root: string): string {
  return path.join(userData, "vault-index", `${vaultRootDigest(root)}.json`);
}

async function walkVault(root: string): Promise<{
  files: Record<string, VaultIndexFile>;
  noteFiles: string[];
  truncated: boolean;
  warnings: string[];
}> {
  const files: Record<string, VaultIndexFile> = {};
  const noteFiles: string[] = [];
  const warnings: string[] = [];
  let truncated = false;
  let totalBytes = 0;
  let fileCount = 0;
  const stack: string[] = [""];
  const skippedDirs = /(^|\/)(build|bin|dist|out|venv|node_modules|__pycache__)$/i;
  while (stack.length) {
    const folder = stack.pop()!;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(folder ? path.join(root, folder) : root, { withFileTypes: true });
    } catch {
      if (folder === "") throw new Error("The vault folder cannot be read.");
      warnings.push(`Skipped unreadable folder: ${folder}`);
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const directories: string[] = [];
    for (const entry of entries) {
      const rel = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) {
        if (!skippedDirs.test(rel)) directories.push(rel);
        continue;
      }
      if (!entry.isFile()) continue; // symlinks are excluded, matching Studio's listing
      if (fileCount >= VAULT_INDEX_MAX_FILES) {
        truncated = true;
        warnings.push(`Vault index reached ${VAULT_INDEX_MAX_FILES} files; remaining entries were skipped.`);
        break;
      }
      const isNote = /\.(md|bib)$/i.test(entry.name);
      if (!isNote) {
        files[rel] = { kind: "asset", mtimeMs: 0, size: 0 };
        fileCount++;
        continue;
      }
      try {
        const stat = await fs.stat(path.join(root, rel));
        if (stat.size > VAULT_INDEX_MAX_FILE_BYTES) {
          truncated = true;
          warnings.push(`Skipped oversized note (${stat.size} bytes): ${rel}`);
          continue;
        }
        if (totalBytes + stat.size > VAULT_INDEX_MAX_TOTAL_BYTES) {
          truncated = true;
          warnings.push(`Vault index reached ${VAULT_INDEX_MAX_TOTAL_BYTES} bytes of note text; remaining notes were skipped.`);
          break;
        }
        totalBytes += stat.size;
        files[rel] = { kind: "note", mtimeMs: stat.mtimeMs, size: stat.size };
        fileCount++;
        noteFiles.push(rel);
      } catch {
        warnings.push(`Skipped unreadable note: ${rel}`);
      }
    }
    if (truncated) break;
    for (const dir of directories.reverse()) stack.push(dir);
  }
  return { files, noteFiles, truncated, warnings };
}

export async function readVaultIndexCache(cacheFile: string, rootDigest: string): Promise<VaultIndexData | undefined> {
  try {
    const raw = JSON.parse(await fs.readFile(cacheFile, "utf8")) as Partial<VaultIndexData>;
    if (!raw || raw.version !== VAULT_INDEX_VERSION || raw.rootDigest !== rootDigest) return undefined;
    if (!raw.files || typeof raw.files !== "object" || Array.isArray(raw.files)) return undefined;
    if (!raw.notes || typeof raw.notes !== "object" || Array.isArray(raw.notes)) return undefined;
    for (const [file, entry] of Object.entries(raw.files)) {
      if (!entry || typeof entry !== "object" || (entry.kind !== "note" && entry.kind !== "asset")
        || typeof entry.mtimeMs !== "number" || typeof entry.size !== "number") return undefined;
      if (!file) return undefined;
    }
    for (const [file, note] of Object.entries(raw.notes)) {
      if (!note || typeof note !== "object" || note.file !== file || !Array.isArray(note.links) || !Array.isArray(note.tags) || !Array.isArray(note.keys)) return undefined;
    }
    return {
      version: VAULT_INDEX_VERSION,
      rootDigest,
      updatedAt: typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
      files: raw.files,
      notes: raw.notes,
      truncated: raw.truncated === true,
      warnings: Array.isArray(raw.warnings) ? raw.warnings.filter((item): item is string => typeof item === "string").slice(0, 100) : [],
    };
  } catch {
    return undefined;
  }
}

export async function writeVaultIndexCache(cacheFile: string, index: VaultIndexData): Promise<void> {
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  await writeFileAtomic(cacheFile, JSON.stringify(index));
}

export async function refreshVaultIndex(
  root: string,
  options: { previous?: VaultIndexData; cacheFile?: string; now?: number; persist?: boolean } = {},
): Promise<VaultIndexResult> {
  const started = performance.now();
  const canonical = await fs.realpath(root);
  const rootDigest = vaultRootDigest(canonical);
  let previous = options.previous;
  if (previous && (previous.version !== VAULT_INDEX_VERSION || previous.rootDigest !== rootDigest)) previous = undefined;
  if (!previous && options.cacheFile) previous = await readVaultIndexCache(options.cacheFile, rootDigest);
  const { files, noteFiles, truncated, warnings } = await walkVault(canonical);
  const prevFiles = previous?.files ?? {};
  const prevNotes = previous?.notes ?? {};
  let reused = 0, parsed = 0;
  const parsedNotes: ParsedNote[] = [];
  for (const file of noteFiles) {
    const current = files[file];
    const before = prevFiles[file];
    const cached = prevNotes[file];
    if (before?.kind === "note" && before.mtimeMs === current.mtimeMs && before.size === current.size && cached) {
      parsedNotes.push(cached);
      reused++;
      continue;
    }
    try {
      const text = await fs.readFile(path.join(canonical, file), "utf8");
      parsedNotes.push(parseVaultNote(file, text));
      parsed++;
    } catch {
      warnings.push(`Skipped unreadable note: ${file}`);
      delete files[file];
    }
  }
  const allFiles = new Set(Object.keys(files));
  const relations = resolveVaultRelations(parsedNotes, allFiles);
  const notesMap: Record<string, ParsedNote> = {};
  for (const note of relations.notes) notesMap[note.file] = note;
  const noteKeys = Object.keys(notesMap);
  const added = Object.keys(files).filter(file => !(file in prevFiles)).length;
  const removed = Object.keys(prevFiles).filter(file => !(file in files)).length;
  const index: VaultIndexData = {
    version: VAULT_INDEX_VERSION,
    rootDigest,
    updatedAt: options.now ?? Date.now(),
    files,
    notes: notesMap,
    truncated,
    warnings: [...new Set(warnings)].slice(0, 100),
  };
  if (options.cacheFile && options.persist !== false) await writeVaultIndexCache(options.cacheFile, index);
  return {
    index,
    stats: {
      elapsedMs: performance.now() - started,
      totalFiles: allFiles.size,
      noteCount: noteKeys.length,
      reused,
      parsed,
      added,
      removed,
      truncated,
      ...(options.cacheFile ? { cacheFile: options.cacheFile } : {}),
    },
  };
}

/** Query the in-memory index using the shared metadata query syntax. */
export function queryVaultIndex(index: VaultIndexData, raw: string): VaultQueryResult {
  return queryVaultNotes(Object.values(index.notes), raw);
}

/** Note summaries for Studio's Research view (compatible with the old scan index shape). */
export function vaultNotes(index: VaultIndexData): Note[] {
  return Object.values(index.notes).sort((a, b) => a.file.localeCompare(b.file));
}
