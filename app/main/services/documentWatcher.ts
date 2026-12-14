/**
 * Per-tab external-change watcher for open CAD and Mesh documents and their
 * sidecars (`sidecarSuffixes.ts`).
 *
 * Pure Node + chokidar (`watcher.ts`), Electron-free so `test/` can import it
 * directly. Ignores the app's own writes by comparing the changed file's
 * SHA-256 against `atomicWrite.isOwnWriteHash`.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { hashWriteContent, isOwnWriteHash } from "./atomicWrite";
import {
  CAD_SIDECAR_SUFFIXES,
  MESH_MONITORS_SIDECAR,
  MESH_RULES_SIDECAR,
  MESH_RUN_SIDECAR,
  MESH_VIEW_SIDECAR,
} from "./sidecarSuffixes";
import { createFileSystemWatcher, type FileWatcher } from "./watcher";

export type DocumentMode = "cad" | "mesh";

export interface ExternalChangeEvent {
  tabId: string;
  mode: DocumentMode;
  filePath: string;
  changedPath: string;
  kind: "document" | "sidecar";
}

export interface DocumentWatcherOptions {
  debounceMs?: number;
  onExternalChange: (event: ExternalChangeEvent) => void;
}

const MESH_SIDECARS = [
  MESH_RUN_SIDECAR,
  MESH_VIEW_SIDECAR,
  MESH_MONITORS_SIDECAR,
  MESH_RULES_SIDECAR,
] as const;

/** Computes the document path and its mode-specific sidecar paths. */
export function watchedPathsForDocument(
  mode: DocumentMode,
  filePath: string
): { document: string; sidecars: string[] } {
  const resolved = path.resolve(filePath);
  if (mode === "cad") {
    return {
      document: resolved,
      sidecars: CAD_SIDECAR_SUFFIXES.map((suffix) => `${resolved}${suffix}`),
    };
  }
  const dir = path.dirname(resolved);
  const stem = path.join(dir, path.basename(resolved, path.extname(resolved)));
  return {
    document: resolved,
    sidecars: MESH_SIDECARS.map((suffix) => `${stem}${suffix}`),
  };
}

interface TabWatch {
  tabId: string;
  mode: DocumentMode;
  filePath: string;
  sidecars: Set<string>;
  watcher: FileWatcher;
  disposables: { dispose(): void }[];
  timers: Map<string, ReturnType<typeof setTimeout>>;
  lastObservedHashes: Map<string, string>;
  externallyChanged: boolean;
}

export class DocumentWatcher {
  private readonly tabs = new Map<string, TabWatch>();
  private readonly debounceMs: number;
  private readonly onExternalChange: (event: ExternalChangeEvent) => void;

  constructor(options: DocumentWatcherOptions) {
    this.debounceMs = options.debounceMs ?? 150;
    this.onExternalChange = options.onExternalChange;
  }

  /** Starts watching `filePath` and its sidecars for `tabId`, replacing any prior watch. */
  watchTab(tabId: string, mode: DocumentMode, filePath: string): void {
    this.unwatchTab(tabId);
    const { document, sidecars } = watchedPathsForDocument(mode, filePath);
    const sidecarSet = new Set(sidecars);
    const dir = path.dirname(document);
    const watcher = createFileSystemWatcher(dir, "*");
    const entry: TabWatch = {
      tabId,
      mode,
      filePath: document,
      sidecars: sidecarSet,
      watcher,
      disposables: [],
      timers: new Map(),
      lastObservedHashes: new Map(),
      externallyChanged: false,
    };

    const onEvent = (fsPath: string) => {
      const resolved = path.resolve(fsPath);
      if (resolved !== entry.filePath && !entry.sidecars.has(resolved)) return;
      const existing = entry.timers.get(resolved);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        entry.timers.delete(resolved);
        void this.handlePathChange(tabId, resolved);
      }, this.debounceMs);
      timer.unref?.();
      entry.timers.set(resolved, timer);
    };

    entry.disposables.push(
      watcher.onDidChange(onEvent),
      watcher.onDidCreate(onEvent)
    );
    this.tabs.set(tabId, entry);
  }

  /** Stops watching `tabId` and clears its external-change state. */
  unwatchTab(tabId: string): void {
    const entry = this.tabs.get(tabId);
    if (!entry) return;
    this.tabs.delete(tabId);
    for (const timer of entry.timers.values()) clearTimeout(timer);
    entry.timers.clear();
    for (const d of entry.disposables) d.dispose();
    entry.watcher.dispose();
  }

  /** Clears the external-change flag for `tabId` (after reload or Keep mine). */
  clearExternalChange(tabId: string): void {
    const entry = this.tabs.get(tabId);
    if (entry) entry.externallyChanged = false;
  }

  isExternallyChanged(tabId: string): boolean {
    return this.tabs.get(tabId)?.externallyChanged ?? false;
  }

  /** Unique file paths of open tabs whose document or sidecar changed externally. */
  externallyChangedFiles(): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const entry of this.tabs.values()) {
      if (!entry.externallyChanged || seen.has(entry.filePath)) continue;
      seen.add(entry.filePath);
      out.push(entry.filePath);
    }
    return out;
  }

  /**
   * Evaluates a changed path immediately (exported for deterministic tests and
   * used by the debounced watcher callback). Returns true if an external change
   * was emitted.
   */
  async handlePathChange(tabId: string, changedPath: string): Promise<boolean> {
    const entry = this.tabs.get(tabId);
    if (!entry) return false;
    const resolved = path.resolve(changedPath);
    const kind: "document" | "sidecar" | undefined =
      resolved === entry.filePath ? "document" : entry.sidecars.has(resolved) ? "sidecar" : undefined;
    if (!kind) return false;

    let bytes: Buffer;
    try {
      bytes = await fs.promises.readFile(resolved);
    } catch {
      return false;
    }
    const hex = hashWriteContent(bytes);
    if (isOwnWriteHash(resolved, hex)) {
      entry.lastObservedHashes.set(resolved, hex);
      return false;
    }
    if (entry.lastObservedHashes.get(resolved) === hex) {
      return false;
    }
    entry.lastObservedHashes.set(resolved, hex);
    entry.externallyChanged = true;
    this.onExternalChange({
      tabId,
      mode: entry.mode,
      filePath: entry.filePath,
      changedPath: resolved,
      kind,
    });
    return true;
  }

  dispose(): void {
    for (const tabId of [...this.tabs.keys()]) {
      this.unwatchTab(tabId);
    }
  }
}
