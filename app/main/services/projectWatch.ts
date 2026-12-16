/**
 * Watcher-driven Project-panel refresh (roadmap item 21): the explicit
 * project root is watched (depth-capped — the tree walk's own cap is
 * deeper, so a very deep add still needs the manual Refresh, and vendored
 * trees chokidar cannot ignore are filtered out of the *events* here) and
 * external changes refresh the panel debounced. The app's own writes are
 * not special-cased: a panel rename/delete refreshes through the same
 * path, and `.kkss/` store writes are filtered out by the predicate.
 *
 * One watcher at a time, following the explicit root exactly like
 * problemtype discovery: no explicit root, no watch.
 */
import * as path from "node:path";
import { createFileSystemWatcher, type FileWatcher } from "./watcher";
import { createTrailingDebouncer, isProjectWatchEvent } from "./projectPanelCore";

/** Chokidar depth below the root (the tree walk caps at 8 path segments;
 *  watching every level of a vendored tree would cost more than it saves). */
export const PROJECT_WATCH_DEPTH = 6;
/** Quiet period after the last event before the tree is rebuilt. */
export const PROJECT_WATCH_DEBOUNCE_MS = 800;

export interface ProjectWatchDeps {
  onChange: () => void;
}

export class ProjectWatchService {
  private watcher: FileWatcher | undefined;
  private root: string | undefined;
  private readonly debouncer = createTrailingDebouncer(
    {
      setTimeout: (cb, ms) => setTimeout(cb, ms),
      clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    },
    PROJECT_WATCH_DEBOUNCE_MS,
    () => this.deps.onChange(),
  );

  constructor(private readonly deps: ProjectWatchDeps) {}

  /** Point the watch at a new explicit root (undefined stops watching). */
  setRoot(root: string | undefined): void {
    if (root === this.root) return;
    this.debouncer.cancel();
    this.watcher?.dispose();
    this.watcher = undefined;
    this.root = root;
    if (!root) return;
    const watcher = createFileSystemWatcher(root, "**", { depth: PROJECT_WATCH_DEPTH });
    const onEvent = (fsPath: string): void => {
      const rel = path.relative(root, fsPath).split(path.sep).join("/");
      if (isProjectWatchEvent(rel)) this.debouncer.trigger();
    };
    watcher.onDidCreate(onEvent);
    watcher.onDidChange(onEvent);
    watcher.onDidDelete(onEvent);
    this.watcher = watcher;
  }

  dispose(): void {
    this.debouncer.cancel();
    this.watcher?.dispose();
    this.watcher = undefined;
    this.root = undefined;
  }
}
