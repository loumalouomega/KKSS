/**
 * Session restore orchestration (roadmap item 36 seam from index.ts): the
 * synchronous half of relaunch — prune first, open each saved tab in its
 * saved mode (append, never replace, no recents), keep evicted cloud
 * documents as pending slots filled later by `cloudRestore.ts`, restore
 * screen/panels, refocus. Pure orchestration with every effect injected;
 * the plan itself is `sessionCore.planRestore`'s, loaded by the caller.
 */
import type { PendingCloudTab } from "./cloudRestore";
import {
  captureSession, modeSnapshotOf,
  type RestorePlan, type SessionCloudRef, type SessionPanelSizes, type SessionScreen, type SessionState,
} from "./sessionCore";

export type RestoreMode = "cad" | "mesh";
export type RestorePanel = "terminal" | "chat" | "jobs" | "study" | "project";

/** Effects of session restore, injected. `Ref` is the caller's cloud-ref type. */
export interface RestoreSessionDeps<Ref extends { provider: string }> {
  hasMain: () => boolean;
  restoreEnabled: () => boolean;
  loadPlan: () => RestorePlan | undefined;
  setRestoring: (restoring: boolean) => void;
  starterTabId: (mode: RestoreMode) => string | undefined;
  createTab: (mode: RestoreMode) => { id: string };
  hasCloudLayer: () => boolean;
  rememberPendingCloud: (tabId: string, entry: { mode: RestoreMode; path: string; ref: Ref }) => void;
  closeTab: (mode: RestoreMode, tabId: string) => void;
  openPathFor: (mode: RestoreMode, tabId: string, file: string) => void;
  /** Re-applies the saved side-by-side pair by document path, when restored. */
  applySplit?: (mode: RestoreMode, left: string, right: string) => void;
  trackIfStaged: (file: string) => void;
  setActiveTab: (mode: RestoreMode, tabId: string) => void;
  syncTabs: (mode: RestoreMode) => void;
  setScreen: (screen: string) => void;
  panelVisible: (kind: RestorePanel) => boolean;
  togglePanel: (kind: RestorePanel) => void;
  focusActiveTabView: (screen: RestoreMode) => void;
  toastMissing: (count: number) => void;
  whenShellUp: (run: () => void) => void;
  scheduleCloudFills: (fills: PendingCloudTab<Ref>[]) => void;
  saveSessionSoon: () => void;
}

/**
 * Restore the last session (extracted from index.ts's restoreSession).
 * Missing files were already dropped by the plan — both hosts' openPath
 * never stats, so a vanished path would become a ghost tab. Each mode's
 * blank starter tab is closed once its restored tabs exist; a launch-time
 * file wins the screen (the deferred open applies it afterwards). Returns
 * whether anything was restored.
 */
export function runRestoreSession<Ref extends { provider: string }>(
  deps: RestoreSessionDeps<Ref>,
  args: { hasLaunchFile: boolean },
): boolean {
  if (!deps.hasMain() || !deps.restoreEnabled()) return false;
  const state = deps.loadPlan();
  if (!state) return false;
  const { missing } = state;
  const fills: PendingCloudTab<Ref>[] = [];

  deps.setRestoring(true);
  try {
    for (const mode of ["cad", "mesh"] as RestoreMode[]) {
      const { slots, activeFile, split } = state[mode];
      if (slots.length === 0) continue;
      // The blank starter tab this mode was seeded with; without closing it,
      // every launch would leave a leading empty tab behind.
      const starter = deps.starterTabId(mode);
      let focusId: string | undefined;
      const tabIdByPath = new Map<string, string>();
      for (const { path: file, ref: saved } of slots) {
        const tab = deps.createTab(mode);
        if (saved && deps.hasCloudLayer()) {
          // An evicted cloud document: keep its slot now, fill it once the
          // download lands (restoreCloudTabs). Restore itself stays synchronous.
          const ref = { ...saved, provider: saved.provider } as unknown as Ref;
          deps.rememberPendingCloud(tab.id, { mode, path: file, ref });
          fills.push({ tabId: tab.id, path: file, ref });
        } else if (saved) {
          // No cloud layer to fetch it with: same outcome as before — dropped.
          deps.closeTab(mode, tab.id);
          continue;
        } else {
          // openPath, not openFile: the mode is already known (re-routing a
          // restored .stl through modeForFile could flip it), tabs must be
          // appended rather than replaced, and a restore is not a user open, so
          // it must not touch the recents list.
          deps.openPathFor(mode, tab.id, file);
          // Restore bypasses stage()/stagedPath(), the only other places a staging
          // directory starts being watched — without this a restored cloud tab
          // would show the ☁ mark and silently never upload an edit again.
          deps.trackIfStaged(file);
        }
        tabIdByPath.set(file, tab.id);
        if (file === activeFile) focusId = tab.id;
      }
      if (starter) deps.closeTab(mode, starter);
      if (focusId) deps.setActiveTab(mode, focusId);
      if (split && deps.applySplit) {
        const left = tabIdByPath.get(split[0]), right = tabIdByPath.get(split[1]);
        if (left && right) deps.applySplit(mode, split[0], split[1]);
      }
      deps.syncTabs(mode);
    }

    // A launch-time file wins and takes the screen (see the deferred open).
    if (!args.hasLaunchFile) deps.setScreen(state.screen);

    // These are toggles with no setVisible(bool), hence the guards.
    if (state.terminal && !deps.panelVisible("terminal")) deps.togglePanel("terminal");
    if (state.chat && !deps.panelVisible("chat")) deps.togglePanel("chat");
    if (state.jobs && !deps.panelVisible("jobs")) deps.togglePanel("jobs");
    if (state.study && !deps.panelVisible("study")) deps.togglePanel("study");
    if (state.project && !deps.panelVisible("project")) deps.togglePanel("project");
    // Both panels focus themselves when shown, so the document the user was
    // last working in gets the focus back.
    if (!args.hasLaunchFile && (state.screen === "cad" || state.screen === "mesh")) {
      deps.focusActiveTabView(state.screen);
    }
  } finally {
    deps.setRestoring(false);
  }

  if (missing > 0) {
    // The shell page may still be mid-first-load at this point in the launch,
    // and toast() silently drops anything sent before it is up.
    deps.toastMissing(missing);
  }
  if (fills.length) deps.whenShellUp(() => deps.scheduleCloudFills(fills));
  deps.saveSessionSoon();
  return true;
}

/** Effects of session capture, injected (index.ts reads the live window/hosts). */
export interface CaptureSessionDeps {
  tabsFor: (mode: RestoreMode) => readonly { id: string }[];
  activeTabId: (mode: RestoreMode) => string | undefined;
  hostFile: (mode: RestoreMode, tabId: string) => string | undefined;
  pendingCloudFor: (tabId: string) => { path: string; ref: SessionCloudRef } | undefined;
  cloudRefFor: (file: string) => SessionCloudRef | undefined;
  screen: () => string;
  terminalVisible: () => boolean;
  chatVisible: () => boolean;
  jobsVisible: () => boolean;
  studyVisible: () => boolean;
  projectVisible: () => boolean;
  panelSizes: () => SessionPanelSizes | undefined;
  /** The live split pair's tab ids per mode, when split. */
  splitTabIds?: (mode: RestoreMode) => readonly [string, string] | undefined;
  windowBounds: () => { x: number; y: number; width: number; height: number; maximized?: boolean } | undefined;
}

/**
 * What a relaunch would reopen (extracted from index.ts's currentSession):
 * each mode's documents in tab order with the focused path, the screen,
 * panel visibility/sizes and window bounds. A restored cloud tab still
 * waiting on its download has no document yet; it keeps its saved path
 * (and ref) so quitting mid-download does not lose it — only while the
 * tab is still blank.
 */
export function currentSessionOf(deps: CaptureSessionDeps): SessionState {
  const snapshot = (mode: RestoreMode) =>
    modeSnapshotOf({
      tabIds: deps.tabsFor(mode).map((t) => t.id),
      activeTabId: deps.activeTabId(mode),
      currentFileOf: (tabId) => deps.hostFile(mode, tabId),
      pendingOf: (tabId) => (deps.hostFile(mode, tabId) ? undefined : deps.pendingCloudFor(tabId)),
      cloudRefFor: (file) => deps.cloudRefFor(file),
      splitTabIds: deps.splitTabIds?.(mode),
    });
  return captureSession({
    cad: snapshot("cad"),
    mesh: snapshot("mesh"),
    screen: deps.screen() as SessionScreen,
    terminal: deps.terminalVisible(),
    chat: deps.chatVisible(),
    jobs: deps.jobsVisible(),
    study: deps.studyVisible(),
    project: deps.projectVisible(),
    panels: deps.panelSizes(),
    window: deps.windowBounds(),
  });
}
