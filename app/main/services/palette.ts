/**
 * Command palette service (roadmap item *App-wide command palette*): opens
 * the modal quick-pick in filterable mode over everything the app can do —
 * native menu items (invoked through their real click handlers), settings
 * rows (jump + focus), open tabs, recent files, examples and manual pages —
 * and dispatches the pick. Viewer commands are deliberately not listed yet:
 * the palette searches existing commands, it adds none of its own.
 */
import { Menu, type BaseWindow, type MenuItem } from "electron";
import { t } from "../../shared/i18n";
import type { Mode } from "../ipc";
import { showQuickPick } from "./quickPick";
import {
  buildPaletteItems,
  walkMenu,
  type PaletteAction,
} from "./paletteCore";
import { logMessage } from "./outputBus";

export interface PaletteDeps {
  mainWindow: () => BaseWindow | undefined;
  settings: () => readonly { id: string; label: string; category: string }[];
  openSettingsAt: (entryId: string) => void;
  tabs: () => readonly { mode: Mode; tabId: string; label: string; active: boolean }[];
  activateTab: (mode: Mode, tabId: string) => void;
  recents: () => readonly { fsPath: string; label: string }[];
  openFile: (fsPath: string) => void;
  examples: () => readonly { id: string; label: string }[];
  openExample: (id: string) => void;
  openManual: (path: string) => void;
}

/**
 * Dispatches one palette action. `menuClick` resolves a menu path to its
 * built MenuItem (and invokes it); split out so tests can pass a fake.
 */
export function dispatchPaletteAction(
  action: PaletteAction,
  deps: PaletteDeps,
  menuClick: (path: string[]) => void
): void {
  try {
    switch (action.kind) {
      case "menu": menuClick(action.path); break;
      case "settings": deps.openSettingsAt(action.entryId); break;
      case "tab": deps.activateTab(action.mode, action.tabId); break;
      case "recent": deps.openFile(action.fsPath); break;
      case "example": deps.openExample(action.id); break;
      case "manual": deps.openManual(action.path); break;
    }
  } catch (e) {
    logMessage("error", "app", e instanceof Error ? e.message : String(e));
  }
}

/**
 * Resolves a palette menu path to the built MenuItem's click handler. The
 * zip with paletteCore.walkMenu is safe: both walks are depth-first and skip
 * exactly the same nodes (separators, label-less leaves; submenu parents are
 * paths, not entries).
 */
function menuClickResolver(mainWindow: () => BaseWindow | undefined): (path: string[]) => void {
  const byPath = new Map<string, MenuItem>();
  const menu = Menu.getApplicationMenu();
  if (menu) {
    const flat: MenuItem[] = [];
    const collect = (items: readonly MenuItem[]): void => {
      for (const item of items) {
        if (item.type === "separator") continue;
        if (item.submenu) { collect(item.submenu.items); continue; }
        if (!item.label.replace(/&/g, "").trim()) continue;
        flat.push(item);
      }
    };
    collect(menu.items);
    walkMenu(menu.items).forEach((entry, i) => {
      const item = flat[i];
      if (item) byPath.set(entry.path.join("\0"), item);
    });
  }
  return (path) => {
    const item = byPath.get(path.join("\0"));
    if (!item) throw new Error(`Palette: menu item not found: ${path.join(" › ")}`);
    (item.click as ((m: MenuItem, w: unknown, e: unknown) => void) | undefined)
      ?.call(item, item, mainWindow(), {});
  };
}

export async function showPalette(deps: PaletteDeps): Promise<void> {
  const menu = Menu.getApplicationMenu();
  const items = buildPaletteItems({
    menu: menu ? walkMenu(menu.items) : [],
    settings: deps.settings(),
    tabs: deps.tabs(),
    recents: deps.recents(),
    examples: deps.examples(),
  });
  const picked = await showQuickPick(
    items.map((item) => ({
      label: item.label,
      ...(item.detail ? { description: item.detail } : {}),
      ...(item.disabled ? { disabled: true } : {}),
      action: item.action,
    })),
    {
      title: t("Command Palette"),
      filterable: true,
      filterPlaceholder: t("Type to search commands, settings, files, examples, manual pages…"),
    }
  );
  if (!picked || Array.isArray(picked)) return;
  dispatchPaletteAction(picked.action, deps, menuClickResolver(deps.mainWindow));
}
