/**
 * IPC dispatch decisions (roadmap item 36 seam from index.ts's whenReady
 * registration block): the OS-drop file pipeline and the Home screen's
 * to-host message routing, extracted pure with every effect injected.
 * index.ts keeps the ipcMain registrations, sender checks and Electron
 * calls; these runners own ordering and message-shape decisions.
 */
import * as path from "node:path";
import type { HomeToHost, ShellToHost, TabsToHost } from "../ipc";
import type { OpenMode } from "./openPipeline";

/** The absolute string paths in a dropped-files payload (single file or list). */
export function dropPathsOf(file: unknown): string[] {
  return (Array.isArray(file) ? file : [file]).filter(
    (p): p is string => typeof p === "string" && path.isAbsolute(p),
  );
}

/** Effects of the drop-files pipeline, injected. */
export interface DropFilesDeps {
  openFirst: (path: string) => Promise<unknown>;
  modeFor: (path: string) => OpenMode | undefined;
  reportUnsupported: (path: string) => void;
  createTabFor: (mode: OpenMode) => string;
  openInTab: (mode: OpenMode, tabId: string, path: string) => void;
  trackStaged: (path: string) => void;
  recordRecent: (path: string, mode: OpenMode) => void;
  syncTabs: (mode: OpenMode) => void;
}

/**
 * OS-dropped files: the first goes through the guarded replace path (dirty
 * prompt included); the rest each open in their own new tab — appending
 * never discards, so no prompt, but recents and cloud staging track them
 * like any user open. Unroutable extras are reported unsupported.
 */
export async function runDropFiles(deps: DropFilesDeps, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await deps.openFirst(paths[0]);
  for (const extra of paths.slice(1)) {
    const mode = deps.modeFor(extra);
    if (!mode) {
      deps.reportUnsupported(extra);
      continue;
    }
    const tabId = deps.createTabFor(mode);
    deps.openInTab(mode, tabId, extra);
    deps.trackStaged(extra);
    deps.recordRecent(extra, mode);
    deps.syncTabs(mode);
  }
}

/** The text blocks of a tool result joined (the wire shape Home renders). */
export function toolResultText(content: readonly { type: string; text?: string }[]): string {
  return content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
}

/** A workflow result value: JSON-parsed when it parses, raw text otherwise. */
export function workflowResultValue(content: readonly { type: string; text?: string }[]): unknown {
  const value = toolResultText(content);
  try { return JSON.parse(value) as unknown; }
  catch { return value; }
}

/** Effects of the Home to-host dispatch, injected. `Item` is the caller's recovery-list entry type. */
export interface HomeMessageDeps<Item> {
  hasMain: () => boolean;
  replayHomeState: () => void;
  listedRecovery: (key: string) => Item | undefined;
  restoreRecovery: (key: string) => void;
  showInFolder: (path: string) => void;
  recoveryListPath: (item: Item) => string;
  discardRecovery: (item: Item) => Promise<void>;
  pushRecovery: () => Promise<void>;
  checkEnvironment: () => void;
  callAppTool: (tool: string, args: unknown) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>;
  setUserPrediction: (args: Record<string, unknown>) => Promise<unknown>;
  sendWorkflowResult: (value: unknown) => void;
  sendWorkflowError: (message: string) => void;
  pushWorkflows: () => Promise<void>;
  queueTaskOutput: (taskId: string, offset?: number) => Promise<unknown>;
  sendQueueTaskOutput: (value: unknown) => void;
  wizardStart: (kind: "example" | "own" | "ownConfirm", id: string | undefined, token?: string) => void;
  installKratosSolver: () => void;
  retrySimulationTools: (install: boolean) => Promise<void>;
  openRecentEntry: (path: string, mode: OpenMode) => void;
  clearRecents: () => void;
  chooseProjectRoot: () => void;
  clearProjectRoot: () => void;
  setScreen: (screen: "cad" | "mesh" | "home") => void;
  openEditor: () => void;
  openSettings: () => void;
  showAbout: () => void;
}

/**
 * One Home-to-host message (sender already verified by the caller):
 * homeReady replays recents/project-root/workflows/recovery; recovery
 * actions resolve their opaque key through the listed map (unknown keys
 * are silent no-ops); workflow calls answer on the Home channel with the
 * parsed-or-raw result value; queue-task output and the rest route
 * one-to-one. Unknown message types are ignored.
 */
export function runHomeMessage<Item>(deps: HomeMessageDeps<Item>, hasMain: boolean, senderOk: boolean, raw: unknown): void {
  if (!senderOk) return;
  const msg = raw as HomeToHost;
  if (!hasMain) return;
  if (msg.type === "homeReady") {
    // The home page may finish loading long after a recents change (or after
    // a crash reload) — replay it, the same way shellReady replays below.
    deps.replayHomeState();
    return;
  }
  if (msg.type === "recoveryRestore" || msg.type === "recoveryShow" || msg.type === "recoveryDiscard") {
    const item = typeof msg.key === "string" ? deps.listedRecovery(msg.key) : undefined;
    if (!item) return;
    if (msg.type === "recoveryRestore") deps.restoreRecovery(msg.key);
    else if (msg.type === "recoveryShow") deps.showInFolder(deps.recoveryListPath(item));
    else void deps.discardRecovery(item).then(deps.pushRecovery);
    return;
  }
  if (msg.type === "checkEnvironment") { deps.checkEnvironment(); return; }
  if (msg.type === "prediction") {
    void deps.setUserPrediction({ studyId: msg.studyId, prediction: msg.prediction }).then((value) => {
      deps.sendWorkflowResult(value);
      void deps.pushWorkflows();
    }).catch((error) => deps.sendWorkflowError(error instanceof Error ? error.message : String(error)));
    return;
  }
  if (msg.type === "workflow") {
    void deps.callAppTool(msg.tool, msg.args).then((result) => {
      if (result.isError) deps.sendWorkflowError(toolResultText(result.content));
      else deps.sendWorkflowResult(workflowResultValue(result.content));
      void deps.pushWorkflows();
    }).catch((error) => deps.sendWorkflowError(String(error)));
    return;
  }
  if (msg.type === "queueTaskOutput") {
    if (typeof msg.taskId === "string" && msg.taskId) {
      void deps.queueTaskOutput(msg.taskId, typeof msg.offset === "number" ? msg.offset : undefined)
        .then((value) => deps.sendQueueTaskOutput(value))
        .catch((error) => deps.sendQueueTaskOutput({ taskId: msg.taskId, error: String(error) }));
    }
    return;
  }
  if (msg.type === "wizardStart") {
    if (msg.kind === "example" || msg.kind === "own" || msg.kind === "ownConfirm") {
      deps.wizardStart(msg.kind, msg.id, typeof msg.token === "string" ? msg.token : undefined);
    }
    return;
  }
  if (msg.type === "installKratosSolver") { deps.installKratosSolver(); return; }
  if (msg.type === "retrySimulationTools") {
    void deps.retrySimulationTools(msg.install).catch((error) => deps.sendWorkflowError(String(error)));
    return;
  }
  if (msg.type === "openRecent") {
    deps.openRecentEntry(msg.path, msg.mode);
    return;
  }
  if (msg.type === "clearRecents") {
    deps.clearRecents();
    return;
  }
  if (msg.type === "chooseProjectRoot") {
    deps.chooseProjectRoot();
    return;
  }
  if (msg.type === "clearProjectRoot") {
    deps.clearProjectRoot();
    return;
  }
  if (msg.type !== "action") return;
  switch (msg.action) {
    case "preprocessing":
      deps.setScreen("cad");
      break;
    case "postprocessing":
      deps.setScreen("mesh");
      break;
    case "editor":
      deps.openEditor();
      break;
    case "settings":
      deps.openSettings();
      break;
    case "help":
      deps.showAbout();
      break;
  }
}

/** Effects of the shell to-host dispatch, injected. */
export interface ShellMessageDeps {
  hasWindow: () => boolean;
  publishJobs: () => void;
  pushPanels: () => void;
  markShellUp: () => void;
  flushShellUpCallbacks: () => void;
  currentScreen: () => string;
  currentZoom: () => number;
  sendScreen: (screen: string) => void;
  sendZoom: (factor: number) => void;
  pushProjectRoot: () => void;
  takeDeferredToast: () => { kind: "info" | "warning" | "error"; text: string; action?: unknown } | undefined;
  toast: (kind: "info" | "warning" | "error", text: string, action?: unknown) => void;
  setScreen: (screen: string) => void;
  toggleTerminal: () => void;
  toggleJobs: () => void;
  stopRuns: () => void;
  toggleStudy: () => void;
  toggleProject: () => void;
  markBellSeen: () => void;
  resetBellThrottle: () => void;
  terminalVisible: () => boolean;
  showWarnings: () => void;
  toggleChat: () => void;
  activeHostFile: () => string | undefined;
  openEditorPath: (path: string) => void;
  toastNoFileOpen: () => void;
  openFileForCurrentMode: () => void;
  setUiZoom: (factor: number) => void;
  handleToastButton: (id: number, button: string) => void;
  chooseProjectRoot: () => void;
}

/**
 * One shell-to-host message (window liveness checked first; the caller
 * supplies sender identity as `fromShell`, consulted only by the cases
 * that historically gate on it — jobs/study/project toggles and the bell).
 * shellReady replays panels/screen/zoom/project-root and any deferred
 * crash toast, exactly as the inline handler did.
 */
export function runShellMessage(deps: ShellMessageDeps, fromShell: boolean, raw: unknown): void {
  if (!deps.hasWindow()) return;
  const msg = raw as ShellToHost;
  switch (msg.type) {
    case "shellReady":
      deps.publishJobs();
      deps.pushPanels();
      deps.markShellUp();
      deps.flushShellUpCallbacks();
      // The shell page may finish loading after a CLI file-open already ran
      // (or after a reload) — replay the current screen + zoom. Tab strips
      // replay from the tabs page's own tabsReady handshake below.
      deps.sendScreen(deps.currentScreen());
      deps.sendZoom(deps.currentZoom());
      deps.pushProjectRoot();
      {
        const deferred = deps.takeDeferredToast();
        if (deferred) deps.toast(deferred.kind, deferred.text, deferred.action);
      }
      break;
    case "setMode":
      deps.setScreen(msg.mode);
      break;
    case "goHome":
      deps.setScreen("home");
      break;
    case "toggleTerminal":
      deps.toggleTerminal();
      break;
    case "toggleJobs":
      if (fromShell) deps.toggleJobs();
      break;
    case "toggleStudy":
      if (fromShell) deps.toggleStudy();
      break;
    case "toggleProject":
      if (fromShell) deps.toggleProject();
      break;
    case "stopRuns":
      if (fromShell) deps.stopRuns();
      break;
    case "bellOpened": {
      if (!fromShell) break;
      deps.markBellSeen();
      deps.resetBellThrottle();
      if (!deps.terminalVisible()) deps.toggleTerminal();
      deps.showWarnings();
      deps.pushPanels();
      break;
    }
    case "toggleChat":
      deps.toggleChat();
      break;
    case "editCurrentFile": {
      const file = deps.activeHostFile();
      if (file) deps.openEditorPath(file);
      else deps.toastNoFileOpen();
      break;
    }
    case "openFile":
      deps.openFileForCurrentMode();
      break;
    case "setZoom":
      deps.setUiZoom(msg.factor);
      break;
    case "toastButton":
      deps.handleToastButton(msg.id, msg.button);
      break;
    case "chooseProjectRoot":
      deps.chooseProjectRoot();
      break;
  }
}

/**
 * The per-mode `initialState` reply both mode preloads read synchronously
 * on load: theme, flowgraph split orientation and the tab strip's last
 * measured width. Value assembly only — the caller supplies the settings
 * reads (registry effective value, store) and the width.
 */
export function initialStateOf<O>(
  mode: OpenMode,
  deps: { theme: () => string | undefined; flowgraphOrientation: () => O; tabsWidth: () => number },
): { mode: OpenMode; theme: string | undefined; flowgraphOrientation: O; tabsWidth: number } {
  return {
    mode,
    theme: deps.theme(),
    flowgraphOrientation: deps.flowgraphOrientation(),
    tabsWidth: deps.tabsWidth(),
  };
}

/** Effects of the tab-strip to-host dispatch, injected. */
export interface TabsMessageDeps {
  hasWindow: () => boolean;
  currentScreen: () => string;
  sendScreen: (screen: string) => void;
  syncTabs: (mode: OpenMode) => void;
  newTab: (mode: OpenMode) => void;
  closeTab: (mode: OpenMode, tabId: string) => void;
  selectTab: (mode: OpenMode, tabId: string) => void;
  reorderTab: (mode: OpenMode, tabId: string, toIndex: number) => void;
  toggleSplit: (mode: OpenMode, tabId: string) => void;
  showTabContextMenu: (mode: OpenMode, tabId: string) => void;
  recordTabsWidth: (width: number) => void;
}

/**
 * One tab-strip-to-host message: only the strip's own sender is honoured
 * (checked by the caller as `fromTabStrip`); tabsReady replays the current
 * screen + both strips, like shellReady.
 */
export function runTabsMessage(deps: TabsMessageDeps, fromTabStrip: boolean, raw: unknown): void {
  if (!deps.hasWindow()) return;
  if (!fromTabStrip) return;
  const msg = raw as TabsToHost;
  switch (msg.type) {
    case "tabsReady":
      deps.sendScreen(deps.currentScreen());
      deps.syncTabs("cad");
      deps.syncTabs("mesh");
      break;
    case "newTab":
      deps.newTab(msg.mode);
      break;
    case "closeTab":
      deps.closeTab(msg.mode, msg.tabId);
      break;
    case "selectTab":
      deps.selectTab(msg.mode, msg.tabId);
      break;
    case "tabContextMenu":
      deps.showTabContextMenu(msg.mode, msg.tabId);
      break;
    case "reorderTab":
      if (typeof msg.tabId === "string" && typeof msg.toIndex === "number" && Number.isFinite(msg.toIndex)) {
        deps.reorderTab(msg.mode, msg.tabId, msg.toIndex);
      }
      break;
    case "toggleSplit":
      if (typeof msg.tabId === "string") deps.toggleSplit(msg.mode, msg.tabId);
      break;
    case "tabsWidth":
      deps.recordTabsWidth(msg.width);
      break;
  }
}
