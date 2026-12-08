// The native Edit, Window and (macOS) application menus — pure template
// builders, so the structure can be asserted without Electron.
//
// Before these existed the menu had File/View/Settings/Help and one role
// (`quit`): on macOS the standard Cut/Copy/Paste/Select All/Undo shortcuts reach
// a text field only through a menu role, so they did nothing in the chat
// composer, Settings, the Home forms or the editor, and the packaged app had no
// Window or application menu at all. Undo is the one entry that is not a plain
// role: a viewer canvas ignores the native command, so it is routed by focus
// (`historyRoute`) between the native handler and the two viewers' histories.
import { t } from "../../shared/i18n";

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

export interface EditMenuDeps {
  /** Runs the routed undo/redo; the caller resolves focus (it needs Electron). */
  history(kind: "undo" | "redo"): void;
}

export function editMenu(deps: EditMenuDeps): MenuTemplateItem {
  return {
    label: t("&Edit"),
    submenu: [
      { label: t("Undo"), accelerator: "CmdOrCtrl+Z", click: () => deps.history("undo") },
      { label: t("Redo"), accelerator: "CmdOrCtrl+Shift+Z", click: () => deps.history("redo") },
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
