// The native Edit, Window and (macOS) application menus — pure template
// builders, so the structure can be asserted without Electron.
//
// Before these existed the menu had File/View/Settings/Help and one role
// (`quit`): on macOS the standard Cut/Copy/Paste/Select All/Undo shortcuts reach
// a text field only through a menu role, so they did nothing in the chat
// composer, Settings, the Home forms or the editor, and the packaged app had no
// Window or application menu at all. Undo is the one entry that is not a plain
// role: a viewer canvas ignores the native command, so it is routed by focus
// (`historyRoute`) between the native handler and the two viewers' histories —
// and the focused Post-Processing tab's own history report (`historyState`,
// relayed by MeshHost) turns the items into "Undo <operation>" and disables
// them when there is nothing to undo.
import { t } from "../../shared/i18n";
import { historyAvailability, withReason } from "./menuAvailability";

/** Structural subset of Electron.MenuItemConstructorOptions this file emits. */
export interface MenuTemplateItem {
  label?: string;
  role?: string;
  type?: "separator";
  accelerator?: string;
  enabled?: boolean;
  visible?: boolean;
  click?: () => void;
  submenu?: MenuTemplateItem[];
}

export type HistoryRoute = "native" | "mesh" | "cad";

/**
 * Where an Edit ▸ Undo/Redo goes.
 *  - a focused text field (or the text editor screen) always gets the native
 *    command, so typing history behaves as in any other application;
 *  - otherwise a Post-Processing tab drives the mesh operation history and a
 *    Pre-Processing tab the CAD viewer's edit history.
 */
export function historyRoute(ctx: { screen: string; editableFocused: boolean }): HistoryRoute {
  if (ctx.editableFocused || ctx.screen === "editor") return "native";
  if (ctx.screen === "mesh" || ctx.screen === "cad") return ctx.screen;
  return "native";
}

/**
 * What the *focused* surface reports about its history, resolved by the caller
 * (it needs Electron) at menu-build time. The mesh half is mesh 5.43.0's
 * `historyState` embedder event, relayed by MeshHost; a CAD tab reports nothing
 * and keeps the items enabled; every native-text surface is always enabled.
 * `undoLabel`/`redoLabel` are the viewer's own op labels — upstream content,
 * passed through untranslated.
 */
export interface EditMenuHistoryState {
  route: HistoryRoute;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
}

export interface EditMenuDeps {
  /** Runs the routed undo/redo; the caller resolves focus (it needs Electron). */
  history(kind: "undo" | "redo"): void;
  /** The focused surface's history state, resolved fresh per build. */
  state(): EditMenuHistoryState;
}

/** The two Undo/Redo items for one resolved state. Mesh tabs carry the op
 *  label and the nothing-to-undo/redo reasons; every other route stays plain
 *  and enabled (a CAD tab has no history report — dispatchHistory no-ops on
 *  nothing, and a text field's undo state is unknowable at build time). */
export function historyMenuItems(
  state: EditMenuHistoryState,
  history: EditMenuDeps["history"]
): [MenuTemplateItem, MenuTemplateItem] {
  const mesh = state.route === "mesh";
  const reasons = historyAvailability(state);
  const label = (kind: "undo" | "redo"): string => {
    const opLabel = kind === "undo" ? state.undoLabel : state.redoLabel;
    const available = kind === "undo" ? state.canUndo : state.canRedo;
    // The op label only ever names an available operation — upstream's own
    // report omits the label when the direction is exhausted, and a disabled
    // item naming an op that is not there would read as a bug.
    const base = mesh && available && opLabel
      ? t(kind === "undo" ? "Undo {0}" : "Redo {0}", { 0: opLabel })
      : t(kind === "undo" ? "Undo" : "Redo");
    return withReason(base, reasons[kind]);
  };
  const undo: MenuTemplateItem = {
    label: label("undo"),
    accelerator: "CmdOrCtrl+Z",
    ...(mesh ? { enabled: state.canUndo } : {}),
    click: () => history("undo"),
  };
  const redo: MenuTemplateItem = {
    label: label("redo"),
    accelerator: "CmdOrCtrl+Shift+Z",
    ...(mesh ? { enabled: state.canRedo } : {}),
    click: () => history("redo"),
  };
  return [undo, redo];
}

export function editMenu(deps: EditMenuDeps): MenuTemplateItem {
  const [undo, redo] = historyMenuItems(deps.state(), deps.history);
  return {
    label: t("&Edit"),
    submenu: [
      undo,
      redo,
      { type: "separator" },
      { role: "cut", label: t("Cut") },
      { role: "copy", label: t("Copy") },
      { role: "paste", label: t("Paste") },
      { role: "selectAll", label: t("Select All") },
    ],
  };
}

export function windowMenu(platform: string): MenuTemplateItem {
  return {
    label: t("&Window"),
    submenu: [
      { role: "minimize", label: t("Minimize") },
      { role: "zoom", label: t("Zoom") },
      { role: "close", label: t("Close Window") },
      ...(platform === "darwin" ? [{ type: "separator" as const }, { role: "front", label: t("Bring All to Front") }] : []),
    ],
  };
}

/** macOS only: the first menu is the application's own. Elsewhere there is none. */
export function appMenu(platform: string, appName: string, onAbout: () => void): MenuTemplateItem | undefined {
  if (platform !== "darwin") return undefined;
  return {
    label: appName,
    submenu: [
      { label: t("About KKSS…"), click: onAbout },
      { type: "separator" },
      { role: "services", label: t("Services") },
      { type: "separator" },
      { role: "hide", label: t("Hide {0}", { 0: appName }) },
      { role: "hideOthers", label: t("Hide Others") },
      { role: "unhide", label: t("Show All") },
      { type: "separator" },
      { role: "quit", label: t("Quit") },
    ],
  };
}
