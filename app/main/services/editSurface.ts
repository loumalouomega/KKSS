// Which surface the Edit menu's Undo/Redo describes. The Electron menu is
// static once built, so it is rebuilt on every webContents focus report — and
// that report is the only thing that distinguishes a viewer tab from a text
// surface (a mesh page's own field reports through `kkss-focus` instead).
//
// A report is only ever *from* a view, though. A headless launch (Xvfb with no
// window manager) can deliver none at all, or leave the shell's launch-time one
// in place while a document is what the user sees, and a screen switch can
// leave a hidden view's report behind. So the resolver takes the report plus
// what is actually on screen and prefers the screen whenever the report cannot
// name a visible surface.

export type SurfaceKind = "shell" | "tabs" | "home" | "editor" | "terminal" | "chat" | "jobs" | "study" | "project" | "tab";

export interface SurfaceRef {
  kind: SurfaceKind;
  mode?: "cad" | "mesh";
  tabId?: string;
}

export interface ScreenState {
  screen: string;
  activeTabId(mode: "cad" | "mesh"): string | undefined;
  visible: { terminal: boolean; chat: boolean; study: boolean; jobs: boolean; project?: boolean };
}

/** A reported view the user can actually be looking at right now. */
export function surfaceOnScreen(ref: SurfaceRef, state: ScreenState): boolean {
  switch (ref.kind) {
    case "tab":
      return !!ref.mode && state.screen === ref.mode && !!ref.tabId && ref.tabId === state.activeTabId(ref.mode);
    case "tabs":
      // The strip overlays the active mode view's menu-bar row.
      return state.screen === "cad" || state.screen === "mesh";
    case "home":
      return state.screen === "home";
    case "editor":
      return state.screen === "editor";
    case "terminal":
      return state.visible.terminal;
    case "chat":
      return state.visible.chat;
    case "study":
      return state.visible.study;
    case "jobs":
      return state.visible.jobs;
    case "project":
      return state.visible.project === true;
    case "shell":
      return true;
  }
}

/** What is on screen when no usable report names the surface. */
export function screenSurface(state: ScreenState): SurfaceRef {
  if (state.screen === "cad" || state.screen === "mesh") {
    const tabId = state.activeTabId(state.screen);
    return tabId ? { kind: "tab", mode: state.screen, tabId } : { kind: "shell" };
  }
  if (state.screen === "editor") return { kind: "editor" };
  return { kind: "home" };
}

/**
 * The surface the menu describes. A shell or tabs report never wins: neither
 * carries text history, so honoring one would pin Undo to the native command
 * while a document screen is plainly the surface — exactly what a headless run
 * exposes.
 */
export function editSurface(focused: SurfaceRef | undefined, state: ScreenState): SurfaceRef {
  return focused && focused.kind !== "shell" && focused.kind !== "tabs" && surfaceOnScreen(focused, state) ? focused : screenSurface(state);
}

/** The mesh history facts the Edit menu reads (MeshHost.historyState, structurally). */
export interface MeshHistoryLike {
  editable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
}

/**
 * What the Edit menu's Undo/Redo should say (extracted from index.ts's
 * editMenuState): a focused mesh tab that is not text-editable drives its
 * viewer's reported history; a CAD tab stays enabled (no report exists);
 * every other surface — including a mesh tab being text-edited — is native.
 */
export function editMenuStateOf(
  focused: SurfaceRef | undefined,
  state: ScreenState,
  meshHistoryOf: (tabId: string) => MeshHistoryLike | undefined,
): import("./editMenu").EditMenuHistoryState {
  const ref = editSurface(focused, state);
  if (ref?.kind === "tab" && ref.mode === "mesh" && ref.tabId) {
    const h = meshHistoryOf(ref.tabId);
    if (h && !h.editable) {
      return {
        route: "mesh",
        canUndo: h.canUndo,
        canRedo: h.canRedo,
        ...(h.undoLabel ? { undoLabel: h.undoLabel } : {}),
        ...(h.redoLabel ? { redoLabel: h.redoLabel } : {}),
      };
    }
  }
  if (ref?.kind === "tab" && ref.mode === "cad") return { route: "cad", canUndo: true, canRedo: true };
  return { route: "native", canUndo: true, canRedo: true };
}

/** The rebuild fingerprint for a menu state (JSON of the state, as index.ts gated it). */
export function historyFingerprintOf(state: import("./editMenu").EditMenuHistoryState): string {
  return JSON.stringify(state);
}
