/**
 * Tab orchestration wiring (roadmap item 36 seam from index.ts): create a
 * tab's view and host together (never split across two owners
 * mid-construction), close a tab through the dirty-confirm path with its
 * bookkeeping, and select a tab. Pure orchestration with every effect
 * injected; index.ts wires the real Electron views, hosts and maps. The
 * registry state machine itself lives in `tabRegistry.ts`.
 */

import * as path from "node:path";
import type { ShellTabInfo } from "../ipc";
import type { ScreenState } from "./editSurface";
import { tabInfoOf, windowTitleOf } from "./tabInfo";
import { latestResultFile } from "../../../mesh-host/src/problemtype/runCore";
import { lastStageOutputFolder } from "../../../mesh-host/src/problemtype/outputDiscovery";
import { findGroupForFile, groupVtkFiles } from "../../../mesh-host/src/parser/vtkFileGroup";
import { TIMELINE_EXTENSIONS } from "../../../mesh-host/src/parser/meshFormats";

export type TabOrchestrationMode = "cad" | "mesh";

/** The opened tab surface createTab works with (windows.ts's Tab, structurally). */
export interface OpenedTab<V> {
  id: string;
  view: V;
}

/** Effects of tab creation, injected. */
export interface CreateTabDeps<V> {
  hasMain: () => boolean;
  openTabView: (mode: TabOrchestrationMode) => OpenedTab<V>;
  constructCadHost: (tab: OpenedTab<V>) => void;
  constructMeshHost: (tab: OpenedTab<V>) => void;
  ensureMeshShared: () => void;
  pipeConsole: (mode: TabOrchestrationMode, view: V) => void;
  setActiveTab: (mode: TabOrchestrationMode, tabId: string) => void;
  syncTabs: (mode: TabOrchestrationMode) => void;
}

/**
 * Create a tab: open its view, construct the mode's host in the same step
 * (mesh shared services — flowgraph/runs/recents — are ensured exactly
 * once, on first mesh tab), pipe webview console output, activate, sync
 * the strip. Throws when the main window is not ready (callers construct
 * tabs only after createMainWindow, as before).
 */
export function runCreateTab<V>(
  deps: CreateTabDeps<V>,
  mode: TabOrchestrationMode,
): OpenedTab<V> {
  if (!deps.hasMain()) throw new Error("main window not ready");
  const tab = deps.openTabView(mode);
  if (mode === "cad") {
    deps.constructCadHost(tab);
  } else {
    deps.ensureMeshShared();
    deps.constructMeshHost(tab);
  }
  // Pipe webview console output through main for headless debugging/e2e.
  deps.pipeConsole(mode, tab.view);
  deps.setActiveTab(mode, tab.id);
  deps.syncTabs(mode);
  return tab;
}

/** Effects of closing a tab, injected. */
export interface CloseTabDeps<H> {
  hasMain: () => boolean;
  hostFor: (mode: TabOrchestrationMode, tabId: string) => H | undefined;
  confirmDiscard: (host: H) => Promise<boolean>;
  disposeHost: (host: H) => void;
  forgetHost: (mode: TabOrchestrationMode, tabId: string) => void;
  forgetPendingCloud: (tabId: string) => void;
  forgetWatcherTab: (tabId: string) => void;
  unwatchTab: (tabId: string) => void;
  clearUnresponsive: (mode: TabOrchestrationMode, tabId: string) => void;
  closeViewTab: (mode: TabOrchestrationMode, tabId: string) => void;
  untrackIfOrphaned: (file: string) => void;
  activeTabId: (mode: TabOrchestrationMode) => string | undefined;
  remainingTabs: (mode: TabOrchestrationMode) => readonly { id: string }[];
  setActiveTab: (mode: TabOrchestrationMode, tabId: string) => void;
  syncTabs: (mode: TabOrchestrationMode) => void;
}

/**
 * Close a tab through the dirty-confirm path: a refused confirmation
 * leaves everything untouched. Otherwise dispose the host, drop every
 * per-tab registry (host map, pending cloud tab, document watcher,
 * unresponsive prompt), close the view, stop tracking a cloud staging
 * file no tab holds any more, activate the last remaining sibling when
 * the active tab went away, and sync the strip.
 */
export async function runCloseTab<H extends { currentFile?: string }>(
  deps: CloseTabDeps<H>,
  args: { mode: TabOrchestrationMode; tabId: string },
): Promise<void> {
  if (!deps.hasMain()) return;
  const { mode, tabId } = args;
  const host = deps.hostFor(mode, tabId);
  if (host && !(await deps.confirmDiscard(host))) return;
  const closing = host?.currentFile;
  if (host) deps.disposeHost(host);
  deps.forgetHost(mode, tabId);
  deps.forgetPendingCloud(tabId);
  deps.forgetWatcherTab(tabId);
  deps.unwatchTab(tabId);
  deps.clearUnresponsive(mode, tabId); // a closed tab has nothing to ask about
  deps.closeViewTab(mode, tabId);
  // Stop watching the staging directory once no tab holds the document any
  // more. A pending upload still finishes — closing a tab must not discard a
  // change the user already made.
  if (closing) deps.untrackIfOrphaned(closing);
  if (!deps.activeTabId(mode)) {
    const remaining = deps.remainingTabs(mode);
    const sibling = remaining[remaining.length - 1];
    if (sibling) deps.setActiveTab(mode, sibling.id);
  }
  deps.syncTabs(mode);
}

/** Effects of selecting a tab, injected. */
export interface SelectTabDeps {
  hasMain: () => boolean;
  setActiveTab: (mode: TabOrchestrationMode, tabId: string) => void;
  syncTabs: (mode: TabOrchestrationMode) => void;
  syncSharedLayersFor: (mode: TabOrchestrationMode, tabId: string) => void;
}

/** Effects of the window-close sequence, injected. */
export interface WindowCloseDeps<H> {
  isHeadlessStopping: () => boolean;
  dirtyHosts: () => readonly H[];
  closeMayPrompt: () => boolean;
  confirmDiscard: (host: H) => Promise<boolean>;
  editorDirty: () => boolean;
  editorConfirmClose: () => void;
  destroyWindow: () => void;
}

/**
 * The window-close sequence (extracted from index.ts's win.on("close")):
 * closing is the one destructive path for unsaved buffers, so dirty tabs
 * (CAD and mesh) are confirmed first — one dialog per dirty tab,
 * sequentially, a Cancel aborting the whole close before the editor is
 * even asked. If the editor is also dirty its own confirmClose owns the
 * destroy; otherwise the window destroys itself once every tab resolved.
 * `closeMayPrompt` false (a quit already in flight) lets the close
 * through untouched.
 */
export async function runWindowClose<H>(
  deps: WindowCloseDeps<H>,
  event: { preventDefault: () => void },
): Promise<void> {
  if (deps.isHeadlessStopping()) return;
  const dirty = deps.dirtyHosts();
  if (!deps.closeMayPrompt()) return;
  event.preventDefault();
  for (const host of dirty) {
    if (!(await deps.confirmDiscard(host))) return;
  }
  if (deps.editorDirty()) {
    deps.editorConfirmClose();
    return;
  }
  deps.destroyWindow();
}

/** One existing mesh tab as the pre→post sync reads it. */
export interface MeshExportTabLike {
  id: string;
  file: string | undefined;
  dirty: boolean;
}

export type MeshExportSyncPlan =
  | { action: "none" }
  | { action: "refresh"; tabId: string }
  | { action: "open-new" };

/**
 * Pre → post sync decision (extracted from cadHostHooks.onMeshExported):
 * a mesh exported from CAD that post mode can display refreshes a matching
 * CLEAN tab showing the same resolved path, or opens a NEW mesh tab.
 * Unrelated documents and dirty tabs are preserved; unroutable exports
 * (shared formats, CAD-only outputs) never jump.
 */
export function meshExportSyncPlan(
  tabs: readonly MeshExportTabLike[],
  resolved: string,
  routableToMesh: boolean,
): MeshExportSyncPlan {
  if (!routableToMesh) return { action: "none" };
  const match = tabs.find((t) => !t.dirty && t.file && path.resolve(t.file) === resolved);
  return match ? { action: "refresh", tabId: match.id } : { action: "open-new" };
}

/** Effects of the pre→post mesh-export sync, injected. */
export interface MeshExportSyncDeps {
  hasMain: () => boolean;
  routableToMesh: (fsPath: string) => boolean;
  existingMeshTabs: () => readonly MeshExportTabLike[];
  refreshTab: (tabId: string, resolved: string) => void;
  focusMeshTab: (tabId: string) => void;
  openNewMeshTab: (resolved: string) => void;
  syncLayers: (sourcePath: string, resolved: string) => void;
}

/**
 * Run the pre→post sync for one exported mesh: refresh-or-open per the
 * plan, then translate layer structure from the source CAD layers into
 * the target's sidecar (the caller owns the sync + its toasts).
 */
export function runMeshExportSync(
  deps: MeshExportSyncDeps,
  args: { fsPath: string; sourcePath: string },
): void {
  if (!deps.hasMain()) return;
  const resolved = path.resolve(args.fsPath);
  const plan = meshExportSyncPlan(deps.existingMeshTabs(), resolved, deps.routableToMesh(args.fsPath));
  if (plan.action === "none") return;
  if (plan.action === "refresh") {
    deps.refreshTab(plan.tabId, resolved);
    deps.focusMeshTab(plan.tabId);
  } else {
    deps.openNewMeshTab(resolved);
  }
  deps.syncLayers(args.sourcePath, resolved);
}

/** Effects of a WebGL context-lost offer, injected (both mode hooks share the shape). */
export interface ContextLostOfferDeps {
  hasHost: () => boolean;
  logEvent: (label: string, file: string | undefined) => void;
  toastWarning: (text: string, actionLabel: string, run: () => void) => void;
  texts: () => { message: string; restoreLabel: string };
  markRestored: () => void;
  recover: () => void;
}

/**
 * The context-lost offer both mode hooks make (extracted from the CAD and
 * mesh onContextLost hooks, which differed only in wording): a lost WebGL
 * context leaves the page alive but blank with no render-process-gone
 * event, so offer the crash path's replay from the user's click — never
 * counted against the crash-loop budget. A closed tab offers nothing.
 */
export function runContextLostOffer(
  deps: ContextLostOfferDeps,
  args: { label: string; file: string | undefined },
): void {
  if (!deps.hasHost()) return;
  deps.logEvent(args.label, args.file);
  const texts = deps.texts();
  deps.toastWarning(texts.message, texts.restoreLabel, () => {
    deps.markRestored();
    deps.recover();
  });
}

/** Effects of opening a case's latest results, injected. */
export interface OpenLatestResultsDeps {
  listDir: (dir: string) => string[];
  existingMeshTabs: () => readonly {
    openPanelPaths: () => readonly string[];
    revealLatestFrame: (path: string) => boolean;
  }[];
  openNewMeshTab: (path: string) => void;
  toastNoResults: (folder: string) => void;
}

/**
 * Open a case's latest results (extracted from index.ts's
 * openLatestResults, the mesh `kratos.vtk.openLatestResults` route): the
 * output folder is the caller's override, else the last stage's, else
 * `vtk_output`. If an open mesh tab is already showing this case's
 * series, jump THAT tab to the newest step rather than opening a
 * duplicate; otherwise open the latest file in a NEW mesh tab (results
 * never replace what the user has focused). No result files yet is a
 * named toast, not an error.
 */
export function runOpenLatestResults(
  deps: OpenLatestResultsDeps,
  args: { caseDir: string; excludeNewest?: boolean; outputFolder?: string },
): void {
  const folder = args.outputFolder ?? lastStageOutputFolder(args.caseDir) ?? "vtk_output";
  const outDir = path.join(args.caseDir, folder);
  let names: string[] = [];
  try {
    names = deps.listDir(outDir);
  } catch {
    /* reported below */
  }
  const latest = latestResultFile(names, { excludeNewest: args.excludeNewest });
  if (!latest) {
    deps.toastNoResults(folder);
    return;
  }
  const groups = groupVtkFiles(names, TIMELINE_EXTENSIONS);
  for (const host of deps.existingMeshTabs()) {
    for (const open of host.openPanelPaths()) {
      if (path.dirname(open) !== outDir) continue;
      if (!findGroupForFile(groups, path.basename(open))) continue;
      if (host.revealLatestFrame(open)) return;
    }
  }
  deps.openNewMeshTab(path.join(outDir, latest.fileName));
}

/** Effects of the tab-strip sync, injected. */
export interface SyncTabsDeps<H> {
  hasWindow: () => boolean;
  activeTabId: (mode: TabOrchestrationMode) => string | undefined;
  hostFor: (mode: TabOrchestrationMode, tabId: string) => H | undefined;
  hostFile: (host: H) => string | undefined;
  hostDirty: (host: H) => boolean | undefined;
  setWindowTitle: (title: string) => void;
  defaultTitle: string;
  tabsFor: (mode: TabOrchestrationMode) => readonly { id: string }[];
  watcherPathFor: (tabId: string) => string | undefined;
  rememberWatcherPath: (tabId: string, resolved: string) => void;
  watchTab: (tabId: string, mode: TabOrchestrationMode, resolved: string) => void;
  describeOrigin: (file: string) => { providerLabel: string; name: string } | undefined;
  /** The live split pair's tab ids for the mode, when split. */
  splitTabIds?: (mode: TabOrchestrationMode) => readonly [string, string] | undefined;
  sendTabsState: (state: { mode: TabOrchestrationMode; tabs: ShellTabInfo[]; activeTabId: string | undefined; splitTabIds?: string[] }) => void;
  saveSessionSoon: () => void;
}

/**
 * Resync one mode's whole tab strip (extracted from index.ts's syncTabs):
 * window title from the active tab's file, per-tab info with the document
 * watcher (re)armed when a tab's resolved path changed, cloud origin
 * labels, then the strip state out and a debounced session save — the
 * choke point for every open/close/focus/title change in a mode.
 */
export function runSyncTabs<H extends { currentFile?: string }>(
  deps: SyncTabsDeps<H>,
  mode: TabOrchestrationMode,
): void {
  // Hosts can finish an in-flight title/dirty notification as the user closes
  // the last window. The main-process state object remains allocated during
  // Electron teardown, but its BaseWindow methods throw after destruction.
  if (!deps.hasWindow()) return;
  const active = deps.activeTabId(mode);
  const activeHost = active ? deps.hostFor(mode, active) : undefined;
  const activeFile = activeHost ? deps.hostFile(activeHost) : undefined;
  deps.setWindowTitle(windowTitleOf(activeFile, deps.defaultTitle));
  const tabs = deps.tabsFor(mode).map((t) => {
    const host = deps.hostFor(mode, t.id);
    const file = host ? deps.hostFile(host) : undefined;
    if (file) {
      const resolved = path.resolve(file);
      if (deps.watcherPathFor(t.id) !== resolved) {
        deps.rememberWatcherPath(t.id, resolved);
        deps.watchTab(t.id, mode, resolved);
      }
    }
    const origin = file ? deps.describeOrigin(file) : undefined;
    return tabInfoOf(t.id, file, host ? deps.hostDirty(host) : undefined, origin);
  });
  const split = deps.splitTabIds?.(mode);
  const splitTabs = split ? tabs.map(t => ({ ...t, ...(split.includes(t.id) ? { split: true } : {}) })) : tabs;
  deps.sendTabsState({ mode, tabs: splitTabs, activeTabId: deps.activeTabId(mode), ...(split ? { splitTabIds: [...split] } : {}) });
  deps.saveSessionSoon();
}

/** The panel-visibility flags screenState reports (windows.ts's probes, injected). */
export interface ScreenVisibilityDeps {
  hasMain: () => boolean;
  screen: () => string;
  activeTabId: (mode: TabOrchestrationMode) => string | undefined;
  terminalVisible: () => boolean;
  chatVisible: () => boolean;
  studyVisible: () => boolean;
  jobsVisible: () => boolean;
  projectVisible: () => boolean;
}

/**
 * What the window is showing, for the Edit menu's surface resolver
 * (extracted from index.ts's screenState): without a main window the home
 * screen with every panel hidden — the safe default while tearing down.
 */
export function screenStateOf(deps: ScreenVisibilityDeps): ScreenState {
  if (!deps.hasMain()) {
    return { screen: "home", activeTabId: () => undefined, visible: { terminal: false, chat: false, study: false, jobs: false } };
  }
  return {
    screen: deps.screen() as ScreenState["screen"],
    activeTabId: (mode) => deps.activeTabId(mode),
    visible: {
      terminal: deps.terminalVisible(),
      chat: deps.chatVisible(),
      study: deps.studyVisible(),
      jobs: deps.jobsVisible(),
      project: deps.projectVisible(),
    },
  };
}

/** Clicking a tab in the strip: activate, sync, and run the shared-layer sync for the newly focused file. */
export function runSelectTab(
  deps: SelectTabDeps,
  args: { mode: TabOrchestrationMode; tabId: string },
): void {
  if (!deps.hasMain()) return;
  deps.setActiveTab(args.mode, args.tabId);
  deps.syncTabs(args.mode);
  deps.syncSharedLayersFor(args.mode, args.tabId);
}

/** Two new mesh tabs, left and right of a split view. */
export function openSidePair(
  deps: {
    main(): { setSplitTab(mode: "mesh", left: string, right: string): void; setActiveTab(mode: "mesh", id: string): void } | undefined;
    createTab(mode: "mesh"): { id: string };
    meshHosts: ReadonlyMap<string, { openPath(file: string): void }>;
    setScreen(screen: "mesh"): void;
    syncTabs(mode: "mesh"): void;
  },
  left: string,
  right: string,
): Promise<void> {
  const ids = [left, right].map(file => {
    const { id } = deps.createTab("mesh");
    deps.meshHosts.get(id)?.openPath(file);
    return id;
  });
  deps.setScreen("mesh");
  deps.main()?.setActiveTab("mesh", ids[0]!);
  deps.main()?.setSplitTab("mesh", ids[0]!, ids[1]!);
  deps.syncTabs("mesh");
  return Promise.resolve();
}
