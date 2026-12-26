import { installCommandFinder } from "./services/commandFinder";
import { nextRegion } from "../shared/focus";
/**
 * Main window: one BaseWindow hosting stacked WebContentsViews —
 * a slim shell toolbar (mode toggle, Open, title, toasts), the two
 * mode screens (cad = CAD-Preview webview, mesh = MDPA/VTK webview), a
 * full-window home screen (main menu) shown on launch and via "Home", plus
 * lazily created panels shared by both modes: a bottom terminal and
 * mutually exclusive right-hand Chat and Jobs sidebars.
 *
 * Each mode screen can hold several open documents ("tabs"), each its own
 * `WebContentsView` — one full copy of the submodule's webview bundle per
 * tab, exactly like the terminal/chat panels' lazy-create-then-setVisible
 * precedent, just N-of-a-kind instead of one singleton. Only the active
 * mode's active tab is ever visible/bounded; every other tab (same mode or
 * the other one) stays hidden with its camera/history/scroll state intact —
 * nothing reloads on a tab switch. The tab strip is its own overlay view
 * floating over the mode view's menu-bar row (same level as the File bar),
 * sized to its measured content width; the webview's menubar clears that
 * width through --kkss-tabs-width.
 */
import { BaseWindow, ipcMain, WebContentsView } from "electron";
import * as path from "path";
import type { Mode, Screen } from "./ipc";
import { clampSidebarWidth, clampTerminalHeight, layoutMetrics, sidebarCanStack, splitBodyRects, stackedPanelRects } from "./layoutMetrics";
import {
  activateTab, closeTabFromRegistry, createTabRegistryState, findTabIn, isTabVisible, mintTab, moveTabInRegistry,
} from "./services/tabRegistry";

export const SHELL_HEIGHT = 40;
export const TAB_STRIP_HEIGHT = 34;
export const TERMINAL_HEIGHT = 280;
export const CHAT_WIDTH = 360;
export const DEFAULT_WINDOW_TITLE = "KKSS — Keep Kratos Simple Stupid";

/** Discrete interface-scale steps offered by the shell's zoom picker. */
export const ZOOM_PRESETS = [0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;
export const DEFAULT_ZOOM = 1;
const ZOOM_MIN = ZOOM_PRESETS[0];
const ZOOM_MAX = ZOOM_PRESETS[ZOOM_PRESETS.length - 1];
const clampZoom = (f: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, f));

/** One open document within a mode screen. */
export interface Tab {
  id: string;
  view: WebContentsView;
}

/** Which of the window's views a crash report is about. */
export type ViewKind = "shell" | "tabs" | "home" | "editor" | "terminal" | "chat" | "jobs" | "study" | "project" | "tab";

/** Identifies a view to the crash handler. `mode`/`tabId` are set for "tab". */
export interface ViewRef {
  kind: ViewKind;
  mode?: Mode;
  tabId?: string;
}

export interface ViewCrash extends ViewRef {
  /** Electron's `render-process-gone` reason, or a load-failure description. */
  reason: string;
}

export interface MainWindowHooks {
  /** A view's renderer died, or its main frame failed to load. windows.ts only
   *  reports — index.ts owns the hosts, so it decides what to replay. */
  onViewCrash?: (crash: ViewCrash) => void;
  /** A view stopped responding / responds again. Reported, never acted on here:
   *  it fires on any long synchronous task (a large mesh parse), so index.ts
   *  only ever turns it into a user prompt after a generous delay. */
  onViewUnresponsive?: (ref: ViewRef) => void;
  onViewResponsive?: (ref: ViewRef) => void;
  /**
   * A view's webContents gained focus. The Electron menu is static once built,
   * so the Edit menu's Undo/Redo — whose labels and disabled states describe
   * the focused surface — need to know when focus moved.
   */
  onFocusChanged?: (ref: ViewRef) => void;
  /** Ctrl+Tab / Ctrl+Shift+Tab in any view: cycle the active mode's tabs. */
  onCycleTab?: (dir: 1 | -1) => void;
  /** A splitter drag or step changed a persisted panel size (roadmap item 13);
   *  index.ts debounces it into the session save. */
  onPanelSizesChanged?: (sizes: { terminalHeight: number; sidebarWidth: number }) => void;
  /** Ctrl/Cmd+1…9 in any view: activate the nth tab of the active mode. */
  onGoToTab?: (index: number) => void;
  /** Ctrl+K in a view (roadmap item 12): return true when consumed (the
   *  command palette opened) — a focused CAD/mesh viewer keeps its own
   *  Ctrl+K command search, so the hook returns false there. */
  onPaletteKey?: (view: WebContentsView) => boolean;
}

export interface MainWindow {
  win: BaseWindow;
  shell: WebContentsView;
  home: WebContentsView;
  editor: WebContentsView;
  /** The tab-strip overlay view (one for both modes; main syncs its content). */
  tabStrip: WebContentsView;
  /** Open tabs for `mode`, in creation order. */
  tabs: (mode: Mode) => readonly Tab[];
  /** The focused tab within `mode`'s screen, if any are open. */
  activeTabId: (mode: Mode) => string | undefined;
  /** Creates a new (hidden) tab and its WebContentsView; does not focus it. */
  openTab: (mode: Mode) => Tab;
  /** Destroys a tab's WebContentsView. If it was focused, the caller must
   *  setActiveTab a sibling (or leave the mode with none open). */
  closeTab: (mode: Mode, tabId: string) => void;
  /** Focuses a tab — the only one of its mode left visible/bounded (or, while
   *  split, one of the pair). */
  setActiveTab: (mode: Mode, tabId: string) => void;
  /** Moves a tab to a new strip position (drag-to-reorder); order only. */
  reorderTab: (mode: Mode, tabId: string, toIndex: number) => void;
  /** Shows two tabs of a mode side by side (left first). The pair must
   *  contain the active tab; activating a tab outside the pair clears it. */
  setSplitTab: (mode: Mode, leftId: string, rightId: string) => void;
  /** Ends the side-by-side view for a mode (the active tab fills the body). */
  clearSplitTab: (mode: Mode) => void;
  /** The live split pair `[leftId, rightId]` for a mode, if one is showing. */
  splitPair: (mode: Mode) => readonly [string, string] | undefined;
  /** The CAD tab shown beside its exported mesh, if any. */
  linkedPair: () => { cad: string; mesh: string } | undefined;
  setLinkedPair: (pair: { cad: string; mesh: string } | undefined, onClear?: () => void) => void;
  /** Last active mode — stays valid while the home screen is shown. */
  mode: () => Mode;
  screen: () => Screen;
  setScreen: (screen: Screen) => void;
  terminalVisible: () => boolean;
  /** Shows/hides the terminal panel, creating its view on first use. */
  toggleTerminal: () => { view: WebContentsView; visible: boolean };
  jobsVisible: () => boolean;
  toggleJobs: () => { view: WebContentsView; visible: boolean };
  studyVisible: () => boolean;
  toggleStudy: () => { view: WebContentsView; visible: boolean };
  projectVisible: () => boolean;
  toggleProject: () => { view: WebContentsView; visible: boolean };
  /** Current splitter panel sizes (CSS px at zoom 1), for session capture. */
  panelSizes: () => { terminalHeight: number; sidebarWidth: number };
  /** Reset/seed panel sizes (CSS px at zoom 1; undefined fields keep theirs,
   *  both undefined restores the defaults — View ▸ Reset Layout). */
  setPanelSizes: (sizes?: { terminalHeight?: number; sidebarWidth?: number }) => void;
  chatVisible: () => boolean;
  /** Shows/hides the chat sidebar, creating its view on first use. */
  toggleChat: () => { view: WebContentsView; visible: boolean };
  /** Reloads one view's page — crash recovery for the views index.ts holds no
   *  reference to (terminal/chat are private, and tabs are keyed by id). */
  reloadView: (ref: ViewRef) => void;
  /** Content width the tab strip last measured (CSS px, zoomed units) — main
   *  forwards it to the webview menubar clearance and re-runs layout, which
   *  sizes the overlay view to it (clamped to the window). */
  setTabsWidth: (cssPx: number) => void;
  /** Current interface scale (applied to every view + the chrome bounds). */
  zoom: () => number;
  /** Scales every view's content and the chrome constants; clamped to presets. */
  setZoom: (factor: number) => number;
  /** Presentation mode: only the focused viewer is shown. */
  presentation: () => boolean;
  setPresentation: (on: boolean) => boolean;
}

export function createMainWindow(
  outDir: string,
  initialZoom = DEFAULT_ZOOM,
  hooks: MainWindowHooks = {},
  initialBounds?: { x: number; y: number; width: number; height: number; maximized?: boolean },
  initialPanelSizes?: { terminalHeight?: number; sidebarWidth?: number }
): MainWindow {
  const win = new BaseWindow({
    ...(initialBounds ? { x: initialBounds.x, y: initialBounds.y, width: initialBounds.width, height: initialBounds.height } : { width: 1360, height: 860 }),
    minWidth: 720,
    minHeight: 480,
    title: DEFAULT_WINDOW_TITLE,
    backgroundColor: "#1e1e1e",
    // Window/taskbar icon (Linux; Windows/macOS use the packaged icon).
    icon: path.join(outDir, "icon.png"),
  });
  if (initialBounds?.maximized) win.maximize();

  const shell = new WebContentsView({
    webPreferences: {
      preload: path.join(outDir, "preload", "shellPreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const makeView = (mode: Mode) =>
    new WebContentsView({
      webPreferences: {
        preload: path.join(outDir, "preload", "viewPreload.js"),
        additionalArguments: [`--kkss-channel=${mode}`],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

  const registry = createTabRegistryState<Tab, Mode>(["cad", "mesh"]);
  // Side-by-side pairs per mode (`[leftId, rightId]`), roadmap tab-split:
  // both panes visible/bounded while the pair holds the mode's active tab;
  // activating a tab outside the pair, or closing a member, clears it.
  const splitPairs: Record<Mode, readonly [string, string] | undefined> = { cad: undefined, mesh: undefined };
  const splitPairOf = (mode: Mode): readonly [string, string] | undefined => {
    const pair = splitPairs[mode];
    if (!pair) return undefined;
    const active = registry.active[mode];
    if (!active || !pair.includes(active)) return undefined;
    if (!findTab(mode, pair[0]) || !findTab(mode, pair[1])) return undefined;
    return pair;
  };

  const findTab = (mode: Mode, id: string): Tab | undefined => findTabIn(registry, mode, id);

  // A CAD tab beside the mesh exported from it (services/linkedViews.ts): both
  // show, CAD on the left, while either mode is on screen with its half focused.
  let linked: { cad: string; mesh: string } | undefined;
  let unlink: (() => void) | undefined;
  const linkedViews = (): [WebContentsView, WebContentsView] | undefined => {
    if (!linked || (currentScreen !== "cad" && currentScreen !== "mesh")) return undefined;
    if (registry.active[currentScreen] !== linked[currentScreen]) return undefined;
    const cad = findTab("cad", linked.cad)?.view, mesh = findTab("mesh", linked.mesh)?.view;
    return cad && mesh ? [cad, mesh] : undefined;
  };

  const home = new WebContentsView({
    webPreferences: {
      preload: path.join(outDir, "preload", "homePreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const editor = new WebContentsView({
    webPreferences: {
      preload: path.join(outDir, "preload", "editorPreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // The tab strip: its own overlay view floating over the active mode view's
  // menu-bar row (same level as the File bar), sized to its measured content.
  // Opaque and exactly content-wide, so no transparency tricks and no clicks
  // leaking through to the webview beneath; the menubar clears the same width
  // through --kkss-tabs-width instead.
  const tabStrip = new WebContentsView({
    webPreferences: {
      preload: path.join(outDir, "preload", "tabsPreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.contentView.addChildView(shell);
  win.contentView.addChildView(editor);
  win.contentView.addChildView(home); // topmost so far: covers shell + editor
  win.contentView.addChildView(tabStrip); // above the mode views (added later), below home

  let currentMode: Mode = "cad";
  let currentScreen: Screen = "home";
  let terminal: WebContentsView | null = null;
  let terminalShown = false;
  let chat: WebContentsView | null = null;
  let chatShown = false;
  let jobs: WebContentsView | null = null;
  let jobsShown = false;
  let study: WebContentsView | null = null;
  let studyShown = false;
  let project: WebContentsView | null = null;
  let projectShown = false;
  let hubExpanded = false;
  // Right-hand panels (roadmap item 13): at most two open at once, stacked
  // top-first when the window is tall enough; the open order decides stack
  // position and which panel a third opening evicts (the oldest). The four
  // flags above remain the persisted open state; this order is session-only.
  type RightPanel = "chat" | "jobs" | "study" | "project";
  let panelOpenOrder: RightPanel[] = [];
  const rightPanelFlag = (k: RightPanel): boolean =>
    k === "chat" ? chatShown : k === "jobs" ? jobsShown : k === "study" ? studyShown : projectShown;
  const setRightPanelFlag = (k: RightPanel, v: boolean): void => {
    if (k === "chat") chatShown = v;
    else if (k === "jobs") jobsShown = v;
    else if (k === "study") studyShown = v;
    else projectShown = v;
  };
  const rightPanelView = (k: RightPanel): WebContentsView | null =>
    k === "chat" ? chat : k === "jobs" ? jobs : k === "study" ? study : project;
  /** Panels actually on screen: the open ones (oldest first), capped at two
   *  stacked when tall, else just the first. Presentation shows none. */
  const displayedRightPanels = (heightDip: number, chromeH: number): RightPanel[] => {
    if (presentation) return [];
    if (hubExpanded && projectShown && currentScreen !== "home") return ["project"];
    const open = panelOpenOrder.filter(k => rightPanelFlag(k));
    if (open.length === 0) return [];
    return open.length > 1 && sidebarCanStack(heightDip, chromeH, currentZoom) ? open.slice(0, 2) : open.slice(0, 1);
  };
  /** Toggle one right panel's open flag under the stacking rules; returns its
   *  new flag. Opening a second panel stacks it below the first when the
   *  window is tall, replaces it when short, and evicts the oldest of a
   *  full stack. */
  const closeGallery = () => {
    if (!hubExpanded) return;
    hubExpanded = false;
    project?.webContents.send("project:collapse");
  };
  const toggleRightPanelFlag = (k: RightPanel): boolean => {
    closeGallery();
    if (rightPanelFlag(k)) {
      setRightPanelFlag(k, false);
      panelOpenOrder = panelOpenOrder.filter(o => o !== k);
      return false;
    }
    const { height } = win.getContentBounds();
    const chromeH = Math.round(SHELL_HEIGHT * currentZoom);
    const others = panelOpenOrder.filter(o => rightPanelFlag(o));
    if (others.length === 1 && !sidebarCanStack(height, chromeH, currentZoom)) {
      setRightPanelFlag(others[0], false);
      panelOpenOrder = panelOpenOrder.filter(o => o !== others[0]);
    } else if (others.length >= 2) {
      const evict = others[0];
      setRightPanelFlag(evict, false);
      panelOpenOrder = panelOpenOrder.filter(o => o !== evict);
    }
    setRightPanelFlag(k, true);
    panelOpenOrder = [...panelOpenOrder.filter(o => o !== k), k];
    return true;
  };
  // Presentation mode hides the shell bar, tab strip and every panel (they keep
  // their state — only visibility and bounds change). Never persisted.
  let presentation = false;
  // setZoomFactor scales each view's *content* but not its bounds, so the fixed
  // chrome (shell bar, tab strip, terminal, chat) must scale in lockstep or it
  // would clip.
  let currentZoom = clampZoom(initialZoom);
  // Dragged panel sizes (roadmap item 13), CSS px at zoom 1; layoutMetrics
  // clamps them against the live window on every layout.
  let terminalHeightCss = initialPanelSizes?.terminalHeight ?? TERMINAL_HEIGHT;
  let sidebarWidthCss = initialPanelSizes?.sidebarWidth ?? CHAT_WIDTH;
  // Last measured tab-strip content width (CSS px, i.e. zoomed units — the
  // same units the webview menubar clearance uses). Bounds are DIP, so layout
  // divides by the zoom; the strip never takes more than half the window.
  let tabsWidthCss = 0;
  const tabsVisible = (): boolean =>
    !presentation && (currentScreen === "cad" || currentScreen === "mesh");

  // Panel splitters (roadmap item 13): thin overlay views on the terminal's
  // top edge and the sidebar's left edge — own views because the neighbours
  // are separate views, so no element inside either could sit on the seam.
  // Stateless (drag state lives below), hence no wireView; the one behaviour
  // they borrow from it is the zoom re-assertion on did-finish-load.
  const makeSplitter = (which: "terminal" | "sidebar") => {
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(outDir, "preload", "splitterPreload.js"),
        additionalArguments: [`--kkss-splitter=${which}`],
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    view.webContents.on("did-finish-load", () => view.webContents.setZoomFactor(currentZoom));
    view.webContents.setZoomFactor(currentZoom);
    void view.webContents.loadURL("kkss://app/renderer/splitter/index.html");
    return view;
  };
  const terminalSplitter = makeSplitter("terminal");
  const sidebarSplitter = makeSplitter("sidebar");
  win.contentView.addChildView(terminalSplitter);
  win.contentView.addChildView(sidebarSplitter);

  const layout = () => {
    const { width, height } = win.getContentBounds();
    // The tab strip is its own overlay view now (it used to be a second shell
    // row), so no height is reserved for it — the mode view starts right under
    // the 40px toolbar and the strip floats over its menu-bar row.
    const m = layoutMetrics({
      width, height, zoom: currentZoom,
      shellHeight: SHELL_HEIGHT,
      terminalHeight: terminalHeightCss, sidebarWidth: sidebarWidthCss,
      terminalShown, sidebarShown: chatShown || jobsShown || studyShown || projectShown,
      presentation,
    });
    shell.setBounds(m.shell);
    const tabsW = tabsVisible()
      ? Math.min(Math.max(0, Math.round(tabsWidthCss / currentZoom)), Math.floor(width / 2))
      : 0;
    tabStrip.setBounds({ x: 0, y: m.shell.height, width: tabsW, height: Math.round(TAB_STRIP_HEIGHT * currentZoom) });
    tabStrip.setVisible(tabsVisible());
    // Only the focused tab of each mode ever needs real bounds — every other
    // tab (same mode or the other one) is hidden via setVisible(false). While
    // split, the pair shares the body in halves instead.
    const [splitLeft, splitRight] = splitBodyRects(m.body);
    for (const mode of ["cad", "mesh"] as const) {
      const pair = splitPairOf(mode);
      if (pair) {
        findTab(mode, pair[0])?.view.setBounds(splitLeft);
        findTab(mode, pair[1])?.view.setBounds(splitRight);
      } else {
        const activeTab = registry.active[mode] ? findTab(mode, registry.active[mode]!) : undefined;
        activeTab?.view.setBounds(m.body);
      }
    }
    const beside = linkedViews();
    beside?.forEach((view, i) => view.setBounds(i === 0 ? splitLeft : splitRight));
    editor.setBounds(m.body);
    terminal?.setBounds(m.terminal);
    // Right panels: stacked when tall enough (layoutMetrics' split), else
    // only the first open panel on screen; hidden ones keep full-rect bounds.
    const displayed = displayedRightPanels(height, m.chromeH);
    const stackedRects = stackedPanelRects(m.sidebarRect, displayed.length);
    for (const kind of ["chat", "jobs", "study", "project"] as RightPanel[]) {
      const view = rightPanelView(kind);
      if (!view) continue;
      const idx = displayed.indexOf(kind);
      view.setBounds(idx >= 0 ? stackedRects[idx] : m.sidebarRect);
      if (kind === "project" && view.getVisible() !== (idx >= 0))
        view.webContents.send("project:visible", idx >= 0);
      view.setVisible(idx >= 0);
    }
    home.setBounds(m.home);
    if (currentScreen === "home" && hubExpanded) win.contentView.addChildView(home);
    // Splitters ride the seams and must stay above the views on both sides,
    // so they are re-raised here (views created lazily after them would
    // otherwise cover their 6px hit area).
    const gallery = hubExpanded && displayed.includes("project") && project && currentScreen !== "home";
    if (gallery && project) {
      project.setBounds({ x: 0, y: m.chromeH, width, height: Math.max(0, height - m.chromeH) });
      win.contentView.addChildView(project);
    }
    const showTerminalSplitter = terminalShown && !presentation && !gallery;
    terminalSplitter.setVisible(showTerminalSplitter);
    if (showTerminalSplitter) {
      terminalSplitter.setBounds({ x: 0, y: Math.max(m.chromeH, m.terminal.y - 3), width: m.bodyWidth, height: 6 });
      win.contentView.addChildView(terminalSplitter);
    }
    const showSidebarSplitter = m.sidebar > 0 && !gallery;
    sidebarSplitter.setVisible(showSidebarSplitter);
    if (showSidebarSplitter) {
      sidebarSplitter.setBounds({ x: Math.max(0, m.bodyWidth - 3), y: m.chromeH, width: 6, height: Math.max(0, height - m.chromeH) });
      win.contentView.addChildView(sidebarSplitter);
    }
  };
  win.on("resize", layout);
  const expandGallery = (event: Electron.IpcMainEvent, expanded: unknown) => {
    if (!project || event.sender !== project.webContents || typeof expanded !== "boolean") return;
    hubExpanded = expanded;
    layout();
  };
  ipcMain.on("project:gallery", expandGallery);
  win.once("closed", () => ipcMain.removeListener("project:gallery", expandGallery));

  // Splitter drags/steps (sender-guarded per view; numbers clamped here, the
  // sizes themselves clamped by layoutMetrics' helpers against the window).
  const applyPanelSize = (which: "terminal" | "sidebar", nextCss: number): void => {
    const { width, height } = win.getContentBounds();
    if (which === "terminal") {
      terminalHeightCss = clampTerminalHeight(nextCss, currentZoom, height, Math.round(SHELL_HEIGHT * currentZoom));
    } else {
      sidebarWidthCss = clampSidebarWidth(nextCss, currentZoom, width);
    }
    layout();
    hooks.onPanelSizesChanged?.({ terminalHeight: terminalHeightCss, sidebarWidth: sidebarWidthCss });
  };
  ipcMain.on("splitter:toHost", (event, raw) => {
    const msg = (raw ?? {}) as { which?: unknown; kind?: unknown; dx?: unknown; dy?: unknown; delta?: unknown };
    const which = msg.which === "terminal" || msg.which === "sidebar" ? msg.which : undefined;
    const view = which === "terminal" ? terminalSplitter : which === "sidebar" ? sidebarSplitter : undefined;
    if (!which || !view || event.sender !== view.webContents) return;
    const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(-2000, Math.min(2000, v)) : 0);
    if (msg.kind === "drag") {
      if (which === "terminal") applyPanelSize("terminal", terminalHeightCss - num(msg.dy));
      else applyPanelSize("sidebar", sidebarWidthCss - num(msg.dx));
    } else if (msg.kind === "step") {
      applyPanelSize(which, (which === "terminal" ? terminalHeightCss : sidebarWidthCss) + num(msg.delta));
    } else if (msg.kind === "end") {
      hooks.onPanelSizesChanged?.({ terminalHeight: terminalHeightCss, sidebarWidth: sidebarWidthCss });
    }
  });

  // Views we are tearing down ourselves (closeTab) still emit a gone/failed
  // event — not a crash, and nothing to recover.
  const closing = new WeakSet<WebContentsView>();

  /**
   * The one place every view in this window is wired up. Two jobs:
   *
   * - Electron resets a view's zoom to 1 on every navigation, so reassert it
   *   once each page commits (mode-tab views reload on file open).
   * - Notice a dead renderer. Without this a crashed view is a blank pane with
   *   no message and no way back but quitting the app — and that is not
   *   hypothetical: the mesh vtk.js renderer dies under software GL, which is
   *   exactly the stack the Docker image ships (tools/smoke.e2e.mjs retries
   *   whole app launches over it).
   *
   * Applied to shell/home/editor below, to each tab view in openTab(), and to
   * the lazily created terminal/chat views in their factories.
   */
  let intendedFocus: WebContentsView | undefined;
  const origins = new Map<WebContentsView, WebContentsView>();
  const regions = (): WebContentsView[] => {
    if (currentScreen === "home") return [home];
    if (hubExpanded && projectShown && project && !presentation) return [shell, project];
    const activeView = registry.tabs[currentMode].find(t => t.id === registry.active[currentMode])?.view;
    const pair = currentScreen === "editor" ? undefined : splitPairOf(currentMode);
    const contents = linkedViews() ?? (pair
      ? pair.map(id => findTab(currentMode, id)?.view)
      : [currentScreen === "editor" ? editor : activeView]);
    if (presentation) return contents.filter((v): v is WebContentsView => !!v && !v.webContents.isDestroyed());
    // The tab strip is an overlay view of its own now: it joins the F6 order
    // right after the shell, floating over the content's menu-bar row.
    return [shell, ...(tabsVisible() ? [tabStrip] : []), ...contents, terminalShown ? terminal : null, ...displayedRightPanels(win.getContentBounds().height, Math.round(SHELL_HEIGHT * currentZoom)).map(k => rightPanelView(k))]
      .filter((v): v is WebContentsView => !!v && !v.webContents.isDestroyed());
  };
  const focused = () => regions().find(v => v.webContents.isFocused());
  const focus = (view: WebContentsView | undefined) => {
    if (!view || !regions().includes(view)) return;
    intendedFocus = view;
    view.webContents.focus();
    view.webContents.send("kkss:focus");
  };
  const panelFocus = (view: WebContentsView, visible: boolean, origin: WebContentsView | undefined) => {
    if (visible) {
      if (origin && origin !== view) origins.set(view, origin);
      focus(view);
    } else if (view.webContents.isFocused() || origin === view) {
      const previous = origins.get(view);
      focus(previous && regions().includes(previous) ? previous : regions()[0]);
    }
  };
  const wireView = (view: WebContentsView, ref: ViewRef) => {
    const wc = view.webContents;
    wc.on("focus", () => {
      intendedFocus = view;
      hooks.onFocusChanged?.(ref);
    });
    wc.on("did-finish-load", () => {
      wc.setZoomFactor(currentZoom);
      if (intendedFocus === view || wc.isFocused()) focus(view);
    });
    wc.on("before-input-event", (event, input) => {
      if (input.type === "keyDown" && input.key === "F6" && !input.control && !input.alt && !input.meta) {
        event.preventDefault();
        focus(nextRegion(regions(), view, input.shift));
        return;
      }
      // Tab cycling (roadmap item 14): Ctrl+Tab everywhere (Cmd+Tab is the
      // OS switcher on macOS); Ctrl/Cmd+1…9 jumps by position. Reported,
      // never acted on here — index.ts owns the tab registry.
      if (input.type === "keyDown" && input.control && !input.alt && !input.meta && input.key === "Tab") {
        event.preventDefault();
        hooks.onCycleTab?.(input.shift ? -1 : 1);
        return;
      }
      const digitMod = process.platform === "darwin" ? input.meta : input.control;
      if (input.type === "keyDown" && digitMod && !input.alt && /^[1-9]$/.test(input.key)) {
        event.preventDefault();
        hooks.onGoToTab?.(Number(input.key) - 1);
        return;
      }
      // Ctrl+K opens the command palette except in a focused viewer tab,
      // whose own command search owns the chord there (roadmap item 12).
      if (input.type === "keyDown" && input.control && !input.alt && !input.meta && input.key.toLowerCase() === "k") {
        if (hooks.onPaletteKey?.(view)) event.preventDefault();
      }
    });
    const report = (reason: string) => {
      if (closing.has(view) || wc.isDestroyed()) return;
      hooks.onViewCrash?.({ ...ref, reason });
    };
    wc.on("render-process-gone", (_event, details) => {
      // "clean-exit" is an orderly shutdown, not a crash.
      if (details.reason === "clean-exit") return;
      report(details.reason);
    });
    wc.on("did-fail-load", (_event, errorCode, errorDescription, url, isMainFrame) => {
      // Subresource failures and aborted loads (-3, ERR_ABORTED — routine when
      // a navigation supersedes another) leave a working page behind. Only a
      // failed main-frame navigation to one of our own pages kills the pane.
      if (!isMainFrame || errorCode === -3 || !url.startsWith("kkss://app/")) return;
      report(errorDescription || `load failed (${errorCode})`);
    });
    // `unresponsive` is deliberately NOT wired to recovery. It fires on any long
    // synchronous parse, which is precisely what both viewers do on a large
    // mesh, so reloading on it would destroy a working session mid-load. It is
    // only reported: index.ts offers the user a Wait / Reload choice after a
    // generous delay (unresponsiveGuard.ts) and never reloads without the click.
    wc.on("unresponsive", () => {
      console.warn(`[kkss] ${ref.kind} renderer is busy (not reloading)`);
      if (closing.has(view) || wc.isDestroyed()) return;
      hooks.onViewUnresponsive?.(ref);
    });
    wc.on("responsive", () => hooks.onViewResponsive?.(ref));
    // A reload ends the episode (closing a tab is handled by index.ts's closeTab).
    wc.on("did-start-navigation", (_event, _url, _inPlace, isMainFrame) => {
      if (isMainFrame) hooks.onViewResponsive?.(ref);
    });
  };

  wireView(shell, { kind: "shell" });
  wireView(tabStrip, { kind: "tabs" });
  wireView(home, { kind: "home" });
  wireView(editor, { kind: "editor" });

  const applyTabVisibility = () => {
    for (const mode of ["cad", "mesh"] as const) {
      const active = registry.active[mode];
      const pair = splitPairOf(mode);
      for (const t of registry.tabs[mode]) {
        t.view.setVisible(isTabVisible(currentScreen, mode, t.id, active)
          || (currentScreen === mode && !!pair && pair.includes(t.id))
          || !!linkedViews()?.includes(t.view));
      }
    }
  };

  const openTab = (mode: Mode): Tab => {
    const view = makeView(mode);
    const tab = mintTab(registry, mode, (id) => ({ id, view }));
    win.contentView.addChildView(view);
    // Keep the overlay tab strip above the mode views (child order is
    // back-to-front) and the home screen above everything.
    win.contentView.addChildView(tabStrip);
    win.contentView.addChildView(home); // keep the home screen topmost
    wireView(view, { kind: "tab", mode, tabId: tab.id });
    view.setVisible(false); // shown only once focused, via setActiveTab
    void view.webContents.loadURL(`kkss://app/renderer/${mode}/index.html`);
    return tab;
  };

  const closeTab = (mode: Mode, tabId: string): void => {
    const closed = closeTabFromRegistry(registry, mode, tabId);
    if (!closed) return;
    const { tab, wasActive } = closed;
    const pair = splitPairs[mode];
    if (pair?.includes(tabId)) splitPairs[mode] = undefined;
    if (linked?.[mode] === tabId) setLinkedPair(undefined);
    const hadFocus = tab.view.webContents.isFocused();
    closing.add(tab.view);
    win.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
    if (wasActive || pair?.includes(tabId)) {
      applyTabVisibility();
      layout();
    }
    if (hadFocus) focus(shell);
  };

  const setActiveTab = (mode: Mode, tabId: string): void => {
    if (!activateTab(registry, mode, tabId)) return;
    const pair = splitPairs[mode];
    if (pair && !pair.includes(tabId)) splitPairs[mode] = undefined;
    applyTabVisibility();
    layout();
  };

  const reorderTab = (mode: Mode, tabId: string, toIndex: number): void => {
    moveTabInRegistry(registry, mode, tabId, toIndex);
  };

  const setLinkedPair = (next: { cad: string; mesh: string } | undefined, onClear?: () => void): void => {
    unlink?.();
    unlink = onClear;
    linked = next;
    if (next) {
      activateTab(registry, "cad", next.cad);
      splitPairs.cad = splitPairs.mesh = undefined;
    }
    applyTabVisibility();
    layout();
  };

  const setSplitTab = (mode: Mode, leftId: string, rightId: string): void => {
    if (leftId === rightId || !findTab(mode, leftId) || !findTab(mode, rightId)) return;
    splitPairs[mode] = [leftId, rightId];
    applyTabVisibility();
    layout();
  };

  const clearSplitTab = (mode: Mode): void => {
    if (!splitPairs[mode]) return;
    splitPairs[mode] = undefined;
    applyTabVisibility();
    layout();
  };

  // No tabs are seeded here — index.ts creates the initial cad/mesh tab (and
  // constructs their CadHost/MeshHost in the same step) right after this
  // constructor returns, so a tab's view and its host are never split across
  // two owners mid-construction.
  layout();

  /** Presentation mode keeps every panel's state; only visibility and bounds
   *  change, so leaving puts back exactly what was open. */
  const setPresentation = (on: boolean): boolean => {
    if (presentation === on) return presentation;
    presentation = on;
    shell.setVisible(!on);
    terminal?.setVisible(terminalShown && !on);
    // Right panels: layout() below hides/shows them from the stack state.
    layout();
    focus(currentScreen === "home" ? home : currentScreen === "editor" ? editor : findTab(currentMode, registry.active[currentMode] ?? "")?.view ?? shell);
    return presentation;
  };

  const toggleTerminal = () => {
    setPresentation(false); // opening a panel while presenting ends the presentation
    const origin = focused();
    if (!terminal) {
      terminal = new WebContentsView({
        webPreferences: {
          preload: path.join(outDir, "preload", "terminalPreload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      win.contentView.addChildView(terminal);
      win.contentView.addChildView(home); // keep the home screen topmost
      wireView(terminal, { kind: "terminal" });
      void terminal.webContents.loadURL("kkss://app/renderer/terminal/index.html");
    }
    terminalShown = !terminalShown;
    terminal.setVisible(terminalShown);
    layout();
    panelFocus(terminal, terminalShown, origin);
    return { view: terminal, visible: terminalShown };
  };

  const toggleChat = () => {
    setPresentation(false); // opening a panel while presenting ends the presentation
    const origin = focused();
    if (!chat) {
      chat = new WebContentsView({
        webPreferences: {
          preload: path.join(outDir, "preload", "chatPreload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      win.contentView.addChildView(chat);
      win.contentView.addChildView(home); // keep the home screen topmost
      wireView(chat, { kind: "chat" });
      void chat.webContents.loadURL("kkss://app/renderer/chat/index.html");
    }
    const shownNow = toggleRightPanelFlag("chat");
    layout();
    panelFocus(chat, shownNow && displayedRightPanels(win.getContentBounds().height, Math.round(SHELL_HEIGHT * currentZoom)).includes("chat"), origin);
    return { view: chat, visible: shownNow };
  };

  const toggleJobs = () => {
    setPresentation(false); // opening a panel while presenting ends the presentation
    const origin = focused();
    if (!jobs) {
      jobs = new WebContentsView({ webPreferences: {
        preload: path.join(outDir, "preload", "jobsPreload.js"),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      } });
      win.contentView.addChildView(jobs);
      wireView(jobs, { kind: "jobs" });
      void jobs.webContents.loadURL("kkss://app/renderer/jobs/index.html");
    }
    const shownNow = toggleRightPanelFlag("jobs");
    layout();
    panelFocus(jobs, shownNow && displayedRightPanels(win.getContentBounds().height, Math.round(SHELL_HEIGHT * currentZoom)).includes("jobs"), origin);
    return { view: jobs, visible: shownNow };
  };

  const toggleStudy = () => {
    setPresentation(false); // opening a panel while presenting ends the presentation
    const origin = focused();
    if (!study) {
      study = new WebContentsView({ webPreferences: {
        preload: path.join(outDir, "preload", "studyPreload.js"),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      } });
      win.contentView.addChildView(study);
      win.contentView.addChildView(home); // keep the home screen topmost
      wireView(study, { kind: "study" });
      void study.webContents.loadURL("kkss://app/renderer/study/index.html");
    }
    const shownNow = toggleRightPanelFlag("study");
    layout();
    panelFocus(study, shownNow && displayedRightPanels(win.getContentBounds().height, Math.round(SHELL_HEIGHT * currentZoom)).includes("study"), origin);
    return { view: study, visible: shownNow };
  };

  const toggleProject = () => {
    setPresentation(false); // opening a panel while presenting ends the presentation
    const origin = focused();
    if (!project) {
      project = new WebContentsView({ webPreferences: {
        preload: path.join(outDir, "preload", "projectPreload.js"),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      } });
      win.contentView.addChildView(project);
      win.contentView.addChildView(home); // keep the home screen topmost
      wireView(project, { kind: "project" });
      void project.webContents.loadURL("kkss://app/renderer/project/index.html");
    }
    const shownNow = toggleRightPanelFlag("project");
    layout();
    panelFocus(project, shownNow && displayedRightPanels(win.getContentBounds().height, Math.round(SHELL_HEIGHT * currentZoom)).includes("project"), origin);
    return { view: project, visible: shownNow };
  };

  const setScreen = (screen: Screen) => {
    const changed = currentScreen !== screen;
    if (changed) closeGallery();
    currentScreen = screen;
    if (screen === "cad" || screen === "mesh") currentMode = screen;
    home.setVisible(screen === "home");
    editor.setVisible(screen === "editor");
    applyTabVisibility();
    // The overlay tab strip is only visible on cad/mesh screens (see
    // layout()), so switching to/from them must re-run it.
    layout();
    if (changed || !focused()) focus(screen === "home" ? home : screen === "editor" ? editor : findTab(currentMode, registry.active[currentMode] ?? "")?.view ?? shell);
  };
  setScreen("home");

  const reloadView = ({ kind, mode, tabId }: ViewRef): void => {
    const view =
      kind === "tab"
        ? mode && tabId
          ? findTab(mode, tabId)?.view
          : undefined
        : kind === "tabs"
          ? tabStrip
          : { shell, home, editor, terminal, chat, jobs, study, project }[kind];
    if (view && !view.webContents.isDestroyed()) view.webContents.reload();
  };

  const setZoom = (factor: number): number => {
    currentZoom = clampZoom(factor);
    const live: (WebContentsView | null)[] = [
      shell,
      tabStrip,
      home,
      editor,
      ...registry.tabs.cad.map((t) => t.view),
      ...registry.tabs.mesh.map((t) => t.view),
      terminal,
      chat,
      jobs,
      study,
      project,
      terminalSplitter,
      sidebarSplitter,
    ];
    for (const v of live) if (v) v.webContents.setZoomFactor(currentZoom);
    layout();
    return currentZoom;
  };

  /** Records the strip's measured content width and re-runs layout, which
   *  sizes the overlay view to it. Called from index.ts's tabsWidth handler. */
  const setTabsWidth = (cssPx: number): void => {
    const next = Number.isFinite(cssPx) ? Math.max(0, cssPx) : 0;
    if (next === tabsWidthCss) return;
    tabsWidthCss = next;
    layout();
  };

  installCommandFinder(shell.webContents, () => {
    if (currentScreen === "editor") return editor.webContents;
    if (currentScreen === "home") return undefined;
    return findTab(currentMode, registry.active[currentMode] ?? "")?.view.webContents;
  });
  void shell.webContents.loadURL("kkss://app/renderer/shell/index.html");
  void tabStrip.webContents.loadURL("kkss://app/renderer/tabs/index.html");
  void home.webContents.loadURL("kkss://app/renderer/home/index.html");
  void editor.webContents.loadURL("kkss://app/renderer/editor/index.html");

  return {
    win,
    shell,
    tabStrip,
    home,
    editor,
    tabs: (mode) => registry.tabs[mode],
    activeTabId: (mode) => registry.active[mode],
    openTab,
    closeTab,
    setActiveTab,
    reorderTab,
    setSplitTab,
    clearSplitTab,
    splitPair: (mode) => splitPairOf(mode),
    linkedPair: () => linked,
    setLinkedPair,
    mode: () => currentMode,
    screen: () => currentScreen,
    setScreen,
    terminalVisible: () => terminalShown,
    toggleTerminal,
    jobsVisible: () => jobsShown,
    toggleJobs,
    studyVisible: () => studyShown,
    toggleStudy,
    projectVisible: () => projectShown,
    toggleProject,
    panelSizes: () => ({ terminalHeight: terminalHeightCss, sidebarWidth: sidebarWidthCss }),
    setPanelSizes: (sizes) => {
      if (sizes?.terminalHeight === undefined && sizes?.sidebarWidth === undefined) {
        terminalHeightCss = TERMINAL_HEIGHT;
        sidebarWidthCss = CHAT_WIDTH;
      } else {
        if (sizes.terminalHeight !== undefined) terminalHeightCss = sizes.terminalHeight;
        if (sizes.sidebarWidth !== undefined) sidebarWidthCss = sizes.sidebarWidth;
      }
      layout();
      hooks.onPanelSizesChanged?.({ terminalHeight: terminalHeightCss, sidebarWidth: sidebarWidthCss });
    },
    chatVisible: () => chatShown,
    toggleChat,
    reloadView,
    setTabsWidth,
    zoom: () => currentZoom,
    setZoom,
    presentation: () => presentation,
    setPresentation,
  };
}
